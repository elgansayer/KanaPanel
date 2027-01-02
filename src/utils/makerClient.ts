import { hasPhoneAi, PhoneAi } from '../native/phoneAi';
import { isNativeApp } from '../native/platform';
import type { VoiceId } from '../types/reader';
import type { CachedWordTranslation } from './cacheKeys';
import { geminiSpeechRequest } from './geminiSpeech';
import { cleanLanguage, ENGLISH, isReadersLanguage, JAPANESE, languageName, speechLocale } from './languages';
import { cleanServerUrl, loadMakers, modelPickId, voicePickId, type Maker } from './makers';
import { loadOwnKey } from './ownKeys';
import { CHAT_SERVICES, SERVICES, textModels, type KeyId, type Pick, type TranslationService, type VoiceService } from './services';
import { parseStudyGuide, studyGuidePrompt, type StudyGuide, type StudyGuideRequest } from './studyGuide';
import {
  buildTranslationPrompt,
  jsonInstruction,
  parseTranslationReply,
  translationSchema,
  type TranslationRequest,
} from './wordTranslation';
import { menuLanguageName } from '../i18n/languageNames';
import { t } from '../i18n/messages';

/**
 * Voices and translations that this device gets without KanaPanel's server: from a company with the
 * reader's own key, from the reader's own computer, or from the device itself. If one fails, the reader
 * is told. The text is never sent to another maker instead.
 */

/** What the reader reads when a maker fails. */
export class MakerError extends Error {}

export const DEFAULT_VOICE_URL = isNativeApp ? '' : 'http://127.0.0.1:50021';
export const DEFAULT_AI_URL = isNativeApp ? '' : 'http://127.0.0.1:11434';

export type BrowserTranslationStatus = 'available' | 'downloadable' | 'downloading' | 'unavailable';
type BrowserLanguagePair = { sourceLanguage: string; targetLanguage: string };

interface TranslatorApi {
  availability(pair: BrowserLanguagePair): Promise<BrowserTranslationStatus>;
  create(options: BrowserLanguagePair & {
    monitor?: (monitor: EventTarget) => void;
  }): Promise<{ translate(text: string): Promise<string>; destroy(): void }>;
}
const browserTranslator = (): TranslatorApi | undefined => (globalThis as { Translator?: TranslatorApi }).Translator;

/** Android phones, and browsers such as Chrome on a computer. */
export const deviceCanTranslate = (): boolean => hasPhoneAi || Boolean(browserTranslator());

function withTimeout(ms: number, signal?: AbortSignal): AbortSignal {
  const timeout = AbortSignal.timeout(ms);
  if (!signal) return timeout;
  if (AbortSignal.any) return AbortSignal.any([signal, timeout]);
  // Web views before version 116
  const either = new AbortController();
  for (const s of [signal, timeout]) {
    if (s.aborted) either.abort(s.reason);
    else s.addEventListener('abort', () => either.abort(s.reason), { once: true });
  }
  return either.signal;
}

const json = (body: unknown, headers: Record<string, string> = {}): RequestInit => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/json', ...headers },
  body: JSON.stringify(body),
});

type Service = Exclude<KeyId, 'server'>;

/** Calls a company with the reader's own key. */
async function askService(
  service: Service,
  url: string,
  init: (key: string) => RequestInit,
  signal?: AbortSignal,
  ms = 45_000
): Promise<Response> {
  const { label } = SERVICES[service];
  const key = loadOwnKey(service);
  if (!key) throw new MakerError(t('Add your {company} key in the options first.', { company: label }));
  let res: Response;
  try {
    res = await fetch(url, { ...init(key), signal: withTimeout(ms, signal) });
  } catch (err) {
    if (signal?.aborted) throw err;
    // Some companies answer a wrong key in a way that the browser hides from the page
    throw new MakerError(t('{company} did not answer. Check your connection and your key.', { company: label }));
  }
  if (res.ok) return res;
  const reply = await res.text().catch(() => '');
  if (res.status === 402 || /insufficient_quota|credit balance|quota_exceeded/i.test(reply)) {
    throw new MakerError(t('Your {company} account has no credit left.', { company: label }));
  }
  if (res.status === 429) throw new MakerError(t('Your {company} key has reached its limit. Try again later.', { company: label }));
  if (res.status === 401 || res.status === 403 || /API_KEY_INVALID|(invalid|incorrect) (api|x-api)[- ]?key/i.test(reply)) {
    throw new MakerError(t('{company} refused your key. Check it in the options.', { company: label }));
  }
  if (res.status === 404) throw new MakerError(t('{company} no longer has this choice. Choose another one in the options.', { company: label }));
  throw new MakerError(
    t('{company} could not do this (error {status}). Try again, or make another choice in the options.', {
      company: label,
      status: res.status,
    })
  );
}

const bearer = (key: string) => ({ Authorization: `Bearer ${key}` });

async function askGemini(body: Record<string, unknown>, signal?: AbortSignal): Promise<{ text?: string; data?: string }[]> {
  // Google refuses browsers that send an `Api-Revision` header here
  const res = await askService(
    'gemini',
    'https://generativelanguage.googleapis.com/v1beta/interactions',
    (key) => json({ ...body, store: false }, { 'x-goog-api-key': key }),
    signal
  );
  const reply = (await res.json()) as { steps?: { type: string; content?: { text?: string; data?: string }[] }[] };
  return (reply.steps ?? []).filter((step) => step.type === 'model_output').flatMap((step) => step.content ?? []);
}

async function askLocal(address: string, path: string, init: RequestInit, ms: number, signal?: AbortSignal): Promise<Response> {
  const base = cleanServerUrl(address, !isNativeApp);
  if (!base) {
    throw new MakerError(
      isNativeApp
        ? 'Enter the https address of your server in the options.'
        : 'Enter the address of your server in the options: http for this computer, https for another one.'
    );
  }
  let res: Response;
  const ask = () => fetch(base + path, { ...init, signal: withTimeout(ms, signal) });
  try {
    res = await ask().catch(async (err: unknown) => {
      // From Android 17 the reader has to let the app reach the home network
      if (signal?.aborted || !hasPhoneAi || !(await PhoneAi.allowLocalNetwork()).changed) throw err;
      return ask();
    });
  } catch (err) {
    if (signal?.aborted) throw err;
    throw new MakerError(
      t('No answer from {server}. Check that it is running and allows {website}, and that the browser may reach your local network.', {
        server: base,
        website: window.location.origin,
      })
    );
  }
  if (!res.ok) throw new MakerError(t('{server} answered with error {status}.', { server: base, status: res.status }));
  return res;
}

export interface SpokenText {
  text: string;
  kind: 'word' | 'sentence';
  /** As in `languages.ts`. */
  language: string;
}

async function speakWithGemini({ text, kind, language }: SpokenText, voice: VoiceId, signal?: AbortSignal): Promise<Blob> {
  const parts = await askGemini(geminiSpeechRequest(text, voice, kind, language), signal);
  const data = parts.find((part) => part.data)?.data;
  if (!data) throw new MakerError('Google returned no sound. Please try again.');
  return new Blob([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], { type: 'audio/wav' });
}

const OPENAI_VOICES = ['marin', 'cedar', 'alloy', 'ash', 'ballad', 'coral', 'echo', 'fable', 'nova', 'onyx', 'sage', 'shimmer', 'verse'];

/** Languages of the model that ElevenLabs recommends for even, natural speech. Its newer model speaks more, such as Thai and Bangla. */
const ELEVEN_MULTILINGUAL = new Set(
  'en ja zh-Hans zh-Hant de hi fr ko pt it es id nl tr fil pl sv bg ro ar cs el fi hr ms sk da ta uk ru'.split(' ')
);

const azureUrl = (path: string): string => {
  const { azureRegion } = loadMakers();
  if (!azureRegion) throw new MakerError('Enter the region of your Azure key in the options first.');
  return `https://${azureRegion}.tts.speech.microsoft.com/cognitiveservices/${path}`;
};

const xml = (text: string): string => text.replace(/[<>&"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** The voices of a company for a language. Gemini's are the ones KanaPanel uses, listed in `VOICE_OPTIONS`. */
export async function listServiceVoices(service: Exclude<VoiceService, 'gemini'>, language: string): Promise<Pick[]> {
  if (service === 'openai') return OPENAI_VOICES.map((id) => ({ id, label: id[0].toUpperCase() + id.slice(1) }));
  if (service === 'eleven') {
    const res = await askService('eleven', 'https://api.elevenlabs.io/v2/voices?page_size=100', (key) => ({ headers: { 'xi-api-key': key } }));
    const { voices } = (await res.json()) as { voices?: { voice_id: string; name: string }[] };
    return (voices ?? []).map((v) => ({ id: v.voice_id, label: v.name }));
  }
  const res = await askService('azure', azureUrl('voices/list'), (key) => ({ headers: { 'Ocp-Apim-Subscription-Key': key } }));
  const voices = (await res.json()) as { ShortName: string; DisplayName: string; Locale: string; Gender: string }[];
  return voices.filter((v) => cleanLanguage(v.Locale) === language).map((v) => ({ id: v.ShortName, label: `${v.DisplayName} (${v.Gender})` }));
}

/** Microsoft's first voice for each language, so that a comic in another language can be heard at once. */
const firstAzureVoice = new Map<string, Promise<Pick[]>>();

async function azureVoiceFor(language: string): Promise<string | undefined> {
  const key = `${loadMakers().azureRegion}:${language}`;
  const listed = firstAzureVoice.get(key) ?? listServiceVoices('azure', language);
  firstAzureVoice.set(key, listed);
  try {
    return (await listed)[0]?.id;
  } catch (err) {
    firstAzureVoice.delete(key);
    throw err;
  }
}

export async function speakWithOwnKey(spoken: SpokenText, geminiVoice: VoiceId, signal?: AbortSignal): Promise<Blob> {
  const { text, language } = spoken;
  const makers = loadMakers();
  const service = makers.voiceService;
  if (service === 'gemini') return speakWithGemini(spoken, geminiVoice, signal);
  const picked = makers.picks[voicePickId(makers, language)]?.id;
  const voice = picked ?? (service === 'azure' && language !== JAPANESE ? await azureVoiceFor(language) : undefined);
  if (!voice) {
    throw new MakerError(
      service === 'azure' && language !== JAPANESE
        ? t('{company} has no voice for this language: {language}. Choose another voice in the options.', { company: SERVICES.azure.label, language: menuLanguageName(language) })
        : t('Choose a {company} voice in the options first.', { company: SERVICES[service].label })
    );
  }
  const sound = await {
    openai: () =>
      askService(
        service,
        'https://api.openai.com/v1/audio/speech',
        (key) =>
          json(
            {
              model: 'gpt-4o-mini-tts',
              voice,
              input: text,
              response_format: 'mp3',
              instructions: `Speak in clear natural standard ${languageName(language)}. Read the text exactly; do not translate it.`,
            },
            bearer(key)
          ),
        signal
      ),
    eleven: () =>
      askService(
        service,
        `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voice)}?output_format=mp3_44100_128`,
        (key) => json({ text, model_id: ELEVEN_MULTILINGUAL.has(language) ? 'eleven_multilingual_v2' : 'eleven_v3' }, { 'xi-api-key': key }),
        signal
      ),
    azure: () =>
      askService(
        service,
        azureUrl('v1'),
        (key) => ({
          method: 'POST',
          headers: {
            'Ocp-Apim-Subscription-Key': key,
            'Content-Type': 'application/ssml+xml',
            'X-Microsoft-OutputFormat': 'audio-24khz-48kbitrate-mono-mp3',
          },
          body: `<speak version="1.0" xml:lang="${speechLocale(language)}"><voice name="${xml(voice)}">${xml(text)}</voice></speak>`,
        }),
        signal
      ),
  }[service]();
  return new Blob([await sound.arrayBuffer()], { type: 'audio/mpeg' });
}

export async function listLocalVoices(address: string): Promise<Pick[]> {
  const res = await askLocal(address, '/speakers', {}, 8_000);
  const speakers = (await res.json()) as { name: string; styles?: { id: number; name: string }[] }[];
  return speakers.flatMap((s) => (s.styles ?? []).map((style) => ({ id: String(style.id), label: `${s.name} (${style.name})` })));
}

export async function speakWithLocalServer(
  { text, language }: SpokenText,
  address: string,
  speaker: string,
  signal?: AbortSignal
): Promise<Blob> {
  if (language !== JAPANESE) {
    throw new MakerError(t('Your voice server speaks only Japanese. Choose another voice in the options to hear this language: {language}', { language: menuLanguageName(language) }));
  }
  const chosen = speaker || (await listLocalVoices(address))[0]?.id;
  if (!chosen) throw new MakerError('Your voice server has no voices yet. Install one there first.');
  const query = await askLocal(
    address,
    `/audio_query?speaker=${encodeURIComponent(chosen)}&text=${encodeURIComponent(text)}`,
    { method: 'POST' },
    10_000,
    signal
  );
  const sound = await askLocal(address, `/synthesis?speaker=${encodeURIComponent(chosen)}`, json(await query.json()), 45_000, signal);
  return sound.blob();
}

const serverKey = (): Record<string, string> => {
  const key = loadOwnKey('server');
  return key ? bearer(key) : {};
};

export async function listLocalModels(address: string): Promise<Pick[]> {
  const res = await askLocal(address, '/v1/models', { headers: serverKey() }, 8_000);
  const { data } = (await res.json()) as { data?: { id: string }[] };
  return (data ?? []).filter((m) => !/embed/i.test(m.id)).map((m) => ({ id: m.id, label: m.id }));
}

const claudeHeaders = (key: string) => ({
  'x-api-key': key,
  'anthropic-version': '2023-06-01',
  'anthropic-dangerous-direct-browser-access': 'true',
});

/** The models of a company that can translate, with the one to start with first. Gemini's is fixed. */
export async function listServiceModels(service: Exclude<TranslationService, 'gemini'>): Promise<Pick[]> {
  let models: Pick[];
  let prefer: RegExp;
  if (service === 'claude') {
    const res = await askService('claude', 'https://api.anthropic.com/v1/models?limit=100', (key) => ({ headers: claudeHeaders(key) }));
    const { data } = (await res.json()) as { data?: { id: string; display_name: string }[] };
    models = (data ?? []).map((m) => ({ id: m.id, label: m.display_name }));
    prefer = /haiku/;
  } else {
    const { url } = CHAT_SERVICES[service];
    const res = await askService(service, `${url}/models`, (key) => ({ headers: bearer(key) }));
    const { data } = (await res.json()) as { data?: { id: string; name?: string }[] };
    models = textModels((data ?? []).map((m) => ({ id: m.id, label: m.name || m.id })));
    prefer = CHAT_SERVICES[service].prefer;
  }
  const first = models.find((m) => prefer.test(m.id));
  return first ? [first, ...models.filter((m) => m !== first)] : models;
}

interface ChatReply {
  choices?: { message?: { content?: string } }[];
}
const chatText = async (res: Response) => ((await res.json()) as ChatReply).choices?.[0]?.message?.content ?? '';

/** The browser's own codes: it has one kind of Chinese for everybody who does not ask for the traditional one. */
const browserCode = (language: string) => (language === 'zh-Hans' ? 'zh' : language);
const browserPair = (source: string, target: string): BrowserLanguagePair =>
  ({ sourceLanguage: browserCode(source), targetLanguage: browserCode(target) });

export async function browserTranslationStatus(source: string, target: string): Promise<BrowserTranslationStatus> {
  try {
    return (await browserTranslator()?.availability(browserPair(source, target))) ?? 'unavailable';
  } catch {
    return 'unavailable';
  }
}

export async function downloadBrowserTranslation(source: string, target: string, progress: (percent: number) => void): Promise<void> {
  const translator = await browserTranslator()?.create({
    ...browserPair(source, target),
    monitor: (monitor) => monitor.addEventListener('downloadprogress', (event) => {
      progress(Math.round((event as ProgressEvent).loaded * 100));
    }),
  });
  if (!translator) throw cannotTranslateHere({ source, target });
  translator.destroy();
}


const contextualTranslationUnavailable = () => new MakerError(t('This translator cannot provide study details.'));

async function translateOnDevice(req: TranslationRequest): Promise<CachedWordTranslation> {
  const { source, target } = req;
  const needsContext = req.kind === 'word' && req.contextual === true;
  if (needsContext && !hasPhoneAi) throw contextualTranslationUnavailable();
  const text = (req.kind === 'sentence' ? req.sentenceJp : req.written) || req.text;
  const plain = (translated: string): CachedWordTranslation => {
    if (!translated.trim()) throw new MakerError('The offline translator does not know this. Try another translator in the options.');
    return { translation: translated.trim(), kanji: '' };
  };
  if (hasPhoneAi) {
    const { ai, translator } = await PhoneAi.status({ source, target });
    if (needsContext && ai !== 'ready') throw contextualTranslationUnavailable();
    // Contextual explanations need the phone's AI. The plain translator handles other requests.
    if (ai === 'ready' && (needsContext || (source === JAPANESE && target === ENGLISH) || translator === 'none')) {
      const { instruction, input } = buildTranslationPrompt(req);
      try {
        const reply = await PhoneAi.ask({ prompt: `${instruction} ${jsonInstruction(source)}\n\n${input}` });
        return parseTranslationReply(reply.text, req.kind);
      } catch (err) {
        // The phone limits how often apps use its AI. The offline translator is also on the phone.
        if (needsContext || translator !== 'ready') {
          throw new MakerError("Your phone's AI could not translate this now. Try again in a minute.", { cause: err });
        }
      }
    }
    if (translator === 'none') throw cannotTranslateHere(req);
    if (translator !== 'ready') {
      throw new MakerError(t('Download the offline translator for this language in the options first: {language}', { language: menuLanguageName(source) }));
    }
    return { ...plain((await PhoneAi.translate({ text, source, target })).text), googleTranslate: true };
  }
  if (isReadersLanguage(source, target)) throw cannotTranslateHere(req);
  const translator = browserTranslator();
  if (!translator) throw new MakerError('This browser cannot translate by itself. Choose another translator in the options.');
  try {
    const options = browserPair(source, target);
    const status = await translator.availability(options);
    if (status === 'unavailable') throw cannotTranslateHere(req);
    if (status !== 'available') {
      throw new MakerError(t('Download the offline translator for this language in the options first: {language}', { language: menuLanguageName(source) }));
    }
    const pair = await translator.create(options);
    try {
      return plain(await pair.translate(text));
    } finally {
      pair.destroy();
    }
  } catch (err) {
    if (err instanceof MakerError) throw err;
    throw new MakerError(
      t('The browser could not translate this. It may still be downloading this language, or may not have it: {language}. Try again in a minute.', { language: menuLanguageName(source) })
    );
  }
}

const cannotTranslateHere = ({ source, target }: { source: string; target: string }) =>
  new MakerError(
    isReadersLanguage(source, target)
      ? 'This translator cannot explain words of your own language. Choose another one in the options.'
      : t('The offline translator cannot translate {from} to {to}. Choose another one in the options.', { from: menuLanguageName(source), to: menuLanguageName(target) })
  );

interface TextQuestion {
  instruction: string;
  input: string;
  schema: Record<string, unknown>;
}

async function askWithOwnKey({ instruction, input, schema }: TextQuestion, makers = loadMakers()): Promise<string> {
  const service = makers.translationService;
  if (service === 'gemini') {
    const parts = await askGemini({
      model: 'gemini-3.5-flash-lite',
      system_instruction: instruction,
      input,
      generation_config: { thinking_level: 'minimal' },
      response_format: { type: 'text', mime_type: 'application/json', schema },
    });
    return parts.map((part) => part.text ?? '').join('');
  }
  const model = makers.picks[modelPickId(makers)]?.id;
  if (!model) throw new MakerError(t('Choose a {company} model in the options first.', { company: SERVICES[service].label }));
  if (service === 'claude') {
    const res = await askService(service, 'https://api.anthropic.com/v1/messages', (key) =>
      json(
        {
          model,
          max_tokens: 4096,
          system: instruction,
          messages: [{ role: 'user', content: input }],
          output_config: { format: { type: 'json_schema', schema } },
        },
        claudeHeaders(key)
      )
    );
    const { content } = (await res.json()) as { content?: { type: string; text?: string }[] };
    return (content ?? []).map((block) => (block.type === 'text' ? (block.text ?? '') : '')).join('');
  }
  return chatText(
    await askService(service, `${CHAT_SERVICES[service].url}/chat/completions`, (key) =>
      json(
        {
          model,
          messages: [
            { role: 'system', content: instruction },
            { role: 'user', content: input },
          ],
          // Not every company takes a schema
          response_format: { type: 'json_object' },
        },
        bearer(key)
      )
    )
  );
}

async function askWithLocalServer({ instruction, input, schema }: TextQuestion, { aiUrl, picks } = loadMakers()): Promise<string> {
  const address = aiUrl || DEFAULT_AI_URL;
  const model = picks['translation:local']?.id || (await listLocalModels(address))[0]?.id;
  if (!model) throw new MakerError('Your AI server has no models yet. Download one there first.');
  return chatText(
    await askLocal(
      address,
      '/v1/chat/completions',
      json(
        {
          model,
          stream: false,
          // Thinking would make a small model take minutes for one word
          reasoning_effort: 'none',
          messages: [
            { role: 'system', content: instruction },
            { role: 'user', content: input },
          ],
          response_format: { type: 'json_schema', json_schema: { name: 'language_details', strict: true, schema } },
        },
        serverKey()
      ),
      // The first answer waits until the model is loaded
      120_000
    )
  );
}

/** For every maker except KanaPanel, whose translations come from its server. */
export async function translateWith(maker: Exclude<Maker, 'kanapanel'>, req: TranslationRequest, makers = loadMakers()): Promise<CachedWordTranslation> {
  if (maker === 'device') return translateOnDevice(req);
  const { instruction, input } = buildTranslationPrompt(req);
  const question = { instruction: `${instruction} ${jsonInstruction(req.source)}`, input, schema: translationSchema(req.source, req.target) };
  const raw = maker === 'own' ? await askWithOwnKey(question, makers) : await askWithLocalServer(question, makers);
  try {
    return parseTranslationReply(raw, req.kind);
  } catch {
    throw new MakerError('The answer could not be read as a translation. Please try again.');
  }
}

/** Uses the reader's selected language service for notes, which a plain translator cannot generate. */
export async function studyGuideWith(maker: Exclude<Maker, 'kanapanel'>, req: StudyGuideRequest): Promise<StudyGuide> {
  const question = studyGuidePrompt(req);
  if (maker === 'device') {
    if (!hasPhoneAi || (await PhoneAi.status({ source: req.source, target: req.target })).ai !== 'ready') {
      throw new MakerError(t('This translator cannot provide study details.'));
    }
    const reply = await PhoneAi.ask({ prompt: `${question.instruction}\n\n${question.input}` });
    return parseStudyGuide(reply.text, req.kind);
  }
  const raw = maker === 'own' ? await askWithOwnKey(question) : await askWithLocalServer(question);
  return parseStudyGuide(raw, req.kind);
}
