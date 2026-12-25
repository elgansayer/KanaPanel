import { isNativeApp } from '../native/platform';
import type { VoiceId } from '../types/reader';
import type { CachedWordTranslation } from './cacheKeys';
import { cleanServerUrl, loadMakers, type Maker } from './makers';
import { loadOwnGeminiKey } from './ownGeminiKey';
import {
  buildTranslationPrompt,
  parseTranslationReply,
  TRANSLATION_SCHEMA,
  type TranslationRequest,
} from './wordTranslation';

/**
 * Voices and translations that this browser gets without KanaPanel's server: from Google with the
 * reader's own key, from the reader's own computer, or from the browser itself. If one fails, the
 * reader is told. The text is never sent to another maker instead.
 */
const GEMINI_URL = 'https://generativelanguage.googleapis.com/v1beta/interactions';

/** What the reader reads when a maker fails. */
export class MakerError extends Error {}

export const DEFAULT_VOICE_URL = isNativeApp ? '' : 'http://127.0.0.1:50021';
export const DEFAULT_AI_URL = isNativeApp ? '' : 'http://127.0.0.1:11434';

interface TranslatorApi {
  create(options: { sourceLanguage: string; targetLanguage: string }): Promise<{ translate(text: string): Promise<string> }>;
}
const browserTranslator = (): TranslatorApi | undefined => (globalThis as { Translator?: TranslatorApi }).Translator;

/** Chrome and Edge can translate on the device. Phone apps and other browsers cannot yet. */
export const deviceCanTranslate = (): boolean => Boolean(browserTranslator());

async function askGemini(body: Record<string, unknown>, signal?: AbortSignal): Promise<{ text?: string; data?: string }[]> {
  const key = loadOwnGeminiKey();
  if (!key) throw new MakerError('Add your Gemini key in the display options first.');
  let res: Response;
  try {
    res = await fetch(GEMINI_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({ ...body, store: false }),
      signal: withTimeout(45_000, signal),
    });
  } catch (err) {
    if (signal?.aborted) throw err;
    throw new MakerError('Google did not answer. Check your connection and try again.');
  }
  if (!res.ok) {
    const reply = await res.text().catch(() => '');
    if (res.status === 429) throw new MakerError('Your Gemini key has reached its limit at Google. Try again later.');
    if (res.status === 401 || res.status === 403 || reply.includes('API_KEY_INVALID')) {
      throw new MakerError('Google refused your Gemini key. Check it in the display options.');
    }
    throw new MakerError('Google could not do this right now. Please try again.');
  }
  const reply = (await res.json()) as { steps?: { type: string; content?: { text?: string; data?: string }[] }[] };
  return (reply.steps ?? []).filter((step) => step.type === 'model_output').flatMap((step) => step.content ?? []);
}

function withTimeout(ms: number, signal?: AbortSignal): AbortSignal {
  return signal ? AbortSignal.any([signal, AbortSignal.timeout(ms)]) : AbortSignal.timeout(ms);
}

async function askLocal(address: string, path: string, init: RequestInit, ms: number, signal?: AbortSignal): Promise<Response> {
  const base = cleanServerUrl(address, !isNativeApp);
  if (!base) {
    throw new MakerError(
      isNativeApp
        ? 'Enter the https address of your server in the display options.'
        : 'Enter the address of your server in the display options: http for this computer, https for another one.'
    );
  }
  let res: Response;
  try {
    res = await fetch(base + path, { ...init, signal: withTimeout(ms, signal) });
  } catch (err) {
    if (signal?.aborted) throw err;
    throw new MakerError(
      `No answer from ${base}. Check that it is running and allows ${window.location.origin}, and that the browser may reach your local network.`
    );
  }
  if (!res.ok) throw new MakerError(`${base} answered with error ${res.status}.`);
  return res;
}

const json = (body: unknown): RequestInit => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

export async function speakWithOwnKey(text: string, voice: VoiceId, kind: 'word' | 'sentence', signal?: AbortSignal): Promise<Blob> {
  const style =
    kind === 'word'
      ? 'Clear, articulate native Japanese dictionary pronunciation at a steady pace'
      : 'Natural, expressive native Japanese manga dialogue reading with clear diction';
  const parts = await askGemini(
    {
      model: 'gemini-3.8-flash-lite-tts',
      input: [{ type: 'text', text, annotations: [{ type: 'speech_metadata', style }] }],
      response_format: { type: 'audio' },
      generation_config: { speech_config: [{ language: 'ja-JP', voice }] },
    },
    signal
  );
  const data = parts.find((part) => part.data)?.data;
  if (!data) throw new MakerError('Google returned no sound. Please try again.');
  return new Blob([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], { type: 'audio/wav' });
}

export async function listLocalVoices(address: string): Promise<{ id: string; label: string }[]> {
  const res = await askLocal(address, '/speakers', {}, 8_000);
  const speakers = (await res.json()) as { name: string; styles?: { id: number; name: string }[] }[];
  return speakers.flatMap((s) => (s.styles ?? []).map((style) => ({ id: String(style.id), label: `${s.name} (${style.name})` })));
}

export async function speakWithLocalServer(text: string, address: string, speaker: string, signal?: AbortSignal): Promise<Blob> {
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

export async function listLocalModels(address: string): Promise<{ id: string; label: string }[]> {
  const res = await askLocal(address, '/v1/models', {}, 8_000);
  const { data } = (await res.json()) as { data?: { id: string }[] };
  return (data ?? []).filter((m) => !/embed/i.test(m.id)).map((m) => ({ id: m.id, label: m.id }));
}

/** For every maker except KanaPanel, whose translations come from its server. */
export async function translateWith(maker: Exclude<Maker, 'kanapanel'>, req: TranslationRequest): Promise<CachedWordTranslation> {
  const { instruction, input } = buildTranslationPrompt(req);
  if (maker === 'device') {
    const translator = browserTranslator();
    if (!translator) throw new MakerError('This browser cannot translate by itself. Choose another translator in the display options.');
    try {
      const ja = await translator.create({ sourceLanguage: 'ja', targetLanguage: 'en' });
      return { translation: (await ja.translate(req.kind === 'sentence' ? req.sentenceJp || req.text : req.text)).trim(), kanji: '' };
    } catch {
      throw new MakerError('The browser could not translate this. It may still be downloading Japanese. Try again in a minute.');
    }
  }
  let raw: string;
  if (maker === 'own') {
    const parts = await askGemini({
      model: 'gemini-3.5-flash-lite',
      system_instruction: instruction,
      input,
      generation_config: { thinking_level: 'minimal' },
      response_format: { type: 'text', mime_type: 'application/json', schema: TRANSLATION_SCHEMA },
    });
    raw = parts.map((part) => part.text ?? '').join('');
  } else {
    const { aiUrl, aiModel } = loadMakers();
    const address = aiUrl || DEFAULT_AI_URL;
    const model = aiModel || (await listLocalModels(address))[0]?.id;
    if (!model) throw new MakerError('Your AI server has no models yet. Download one there first.');
    const res = await askLocal(
      address,
      '/v1/chat/completions',
      json({
        model,
        stream: false,
        // Thinking would make a small model take minutes for one word
        reasoning_effort: 'none',
        messages: [
          { role: 'system', content: instruction },
          { role: 'user', content: input },
        ],
        response_format: { type: 'json_schema', json_schema: { name: 'translation', strict: true, schema: TRANSLATION_SCHEMA } },
      }),
      // The first answer waits until the model is loaded
      120_000
    );
    const reply = (await res.json()) as { choices?: { message?: { content?: string } }[] };
    raw = reply.choices?.[0]?.message?.content ?? '';
  }
  try {
    return parseTranslationReply(raw, req.kind);
  } catch {
    throw new MakerError('The answer could not be read as a translation. Please try again.');
  }
}
