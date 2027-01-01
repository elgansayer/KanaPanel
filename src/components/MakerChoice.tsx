import React, { useCallback, useEffect, useId, useState } from 'react';
import { hasPhoneAi, PhoneAi, TRANSLATOR_READY, type LanguagePair, type PhoneAiStatus } from '../native/phoneAi';
import { isNativeApp } from '../native/platform';
import { hasNativeOfflineVoice } from '../native/deviceSpeech';
import {
  browserTranslationStatus,
  downloadBrowserTranslation,
  type BrowserTranslationStatus,
  DEFAULT_AI_URL,
  DEFAULT_VOICE_URL,
  deviceCanTranslate,
  listLocalModels,
  listLocalVoices,
  listServiceModels,
  listServiceVoices,
  MakerError,
} from '../utils/makerClient';
import { cleanLanguage, ENGLISH, isReadersLanguage, JAPANESE } from '../utils/languages';
import { menuLanguageName } from '../i18n/languageNames';
import { modelPickId, saveMakers, savePick, useMakers, voicePickId, type Maker, type MakerSettings } from '../utils/makers';
import { saveOwnKey, useOwnKey } from '../utils/ownKeys';
import {
  SERVICES,
  TRANSLATION_SERVICES,
  VOICE_SERVICES,
  type Pick,
  type TranslationService,
  type VoiceService,
} from '../utils/services';
import { OwnKey } from './OwnKey';
import { msg, t } from '../i18n/messages';
import { rich } from '../i18n/rich';
import { Button, Select, TextField } from '../ui/components';

type Kind = 'voice' | 'translation';

interface Option {
  id: Maker;
  label: string;
  description: string;
}

const VOICE_MAKERS: Option[] = [
  { id: 'kanapanel', label: 'KanaPanel', description: msg('Free, up to 100 new lines a day. Natural voices.') },
  {
    id: 'device',
    label: isNativeApp ? msg('This phone') : msg('This device'),
    description: msg('Free, no limit. Works offline if a voice for the language is installed.'),
  },
  { id: 'own', label: msg('My own key'), description: msg('You pay the company: Gemini, OpenAI, ElevenLabs or Azure.') },
  { id: 'local', label: msg('My computer'), description: msg('Free. VOICEVOX or AivisSpeech, for Japanese only.') },
];

const TRANSLATION_MAKERS: Option[] = [
  { id: 'kanapanel', label: 'KanaPanel', description: msg('Free, up to 150 new words a day.') },
  {
    id: 'device',
    label: hasPhoneAi ? msg('This phone') : msg('This browser'),
    description: hasPhoneAi
      ? msg('Free, no limit. Works offline. Uses the AI in your phone if it has one.')
      : msg('Free, no limit. Less exact for single words.'),
  },
  { id: 'own', label: msg('My own key'), description: msg('You pay the company: Gemini, OpenAI, Claude and others.') },
  { id: 'local', label: msg('My own AI'), description: msg('Free. Ollama or LM Studio on your computer, or another AI server.') },
];

/** The maker's name for buttons and the options menu. */
export function makerLabel(kind: Kind, makers: MakerSettings): string {
  if (makers[kind] === 'own') return SERVICES[kind === 'voice' ? makers.voiceService : makers.translationService].label;
  return t((kind === 'voice' ? VOICE_MAKERS : TRANSLATION_MAKERS).find((o) => o.id === makers[kind])!.label);
}

/** Only KanaPanel and Gemini use the voices in `VOICE_OPTIONS`. */
export const usesKanaPanelVoices = (makers: MakerSettings): boolean =>
  makers.voice === 'kanapanel' || (makers.voice === 'own' && makers.voiceService === 'gemini');

const field = {
  backgroundColor: 'var(--reader-bg)',
  borderColor: 'var(--reader-text-muted)',
  color: 'var(--reader-text)',
};
const accent = { backgroundColor: 'var(--reader-accent)', color: 'var(--reader-accent-fg)' };

interface MakerChoiceProps {
  kind: Kind;
  /** Language of the open comic. */
  language: string;
  /** Every language in the open comic, if it is known. */
  languages?: string[];
  /** Language of the reader. */
  reader: string;
}

/** Who makes the voice, or who makes the translation. */
export const MakerChoice: React.FC<MakerChoiceProps> = ({ kind, language, languages = [language], reader }) => {
  const makers = useMakers();
  const chosen = makers[kind];
  const options =
    kind === 'voice' ? VOICE_MAKERS : TRANSLATION_MAKERS.filter((o) => o.id !== 'device' || deviceCanTranslate());

  return (
    <div className="space-y-3">
      <div
        role="group"
        aria-label={kind === 'voice' ? t('Who reads aloud') : t('Who translates')}
        className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,17ch),1fr))] gap-2"
      >
        {options.map((option) => {
          const active = chosen === option.id;
          return (
            <Button variant="unstyled"
              key={option.id}
              type="button"
              aria-pressed={active}
              data-testid={`${kind}-maker-${option.id}`}
              onClick={() => saveMakers({ [kind]: option.id })}
              className="min-h-[52px] px-3 py-2 rounded-xl border text-start flex flex-col justify-center"
              style={{
                borderColor: active ? 'var(--reader-accent)' : 'var(--reader-border)',
                backgroundColor: active ? 'var(--reader-accent)' : 'var(--reader-surface-elevated)',
                color: active ? 'var(--reader-accent-fg)' : 'var(--reader-text)',
              }}
            >
              <span className="text-sm font-bold leading-tight">{t(option.label)}</span>
              <span className="text-xs leading-tight mt-0.5">{t(option.description)}</span>
            </Button>
          );
        })}
      </div>
      {chosen === 'own' && <ServiceChoice kind={kind} language={language} />}
      {chosen === 'device' && kind === 'voice' &&
        <OfflineVoiceStatus languages={[...new Set(languages)]} />}
      {chosen === 'device' && kind === 'translation' &&
        languages
          .filter((source) => !isReadersLanguage(source, reader))
          .map((source) => hasPhoneAi
            ? <PhoneTranslation key={`${source}>${reader}`} source={source} target={reader} />
            : <BrowserTranslation key={`${source}>${reader}`} source={source} target={reader} />)}
      {chosen === 'local' && <LocalServer key={kind} kind={kind} />}
    </div>
  );
};

/** The company, the reader's key for it, and its voice or model. */
const ServiceChoice: React.FC<{ kind: Kind; language: string }> = ({ kind, language }) => {
  const makers = useMakers();
  const service = kind === 'voice' ? makers.voiceService : makers.translationService;
  const key = useOwnKey(service);
  const id = useId();
  const services: readonly (VoiceService | TranslationService)[] = kind === 'voice' ? VOICE_SERVICES : TRANSLATION_SERVICES;
  const list = useCallback(
    () =>
      kind === 'voice'
        ? listServiceVoices(service as Exclude<VoiceService, 'gemini'>, language)
        : listServiceModels(service as Exclude<TranslationService, 'gemini'>),
    [kind, service, language]
  );

  return (
    <div className="space-y-3">
      <label htmlFor={`${id}-service`} className="block text-sm font-bold">
        {t('Company')}
      </label>
      <Select
        id={`${id}-service`}
        data-testid={`${kind}-service`}
        value={service}
        onChange={(e) => saveMakers({ [kind === 'voice' ? 'voiceService' : 'translationService']: e.target.value })}
        className="w-full min-h-[48px] px-3 rounded-xl border text-base"
        style={field}
      >
        {services.map((s) => (
          <option key={s} value={s}>
            {SERVICES[s].label}
          </option>
        ))}
      </Select>
      {service === 'azure' && (
        <>
          <label htmlFor={`${id}-region`} className="block text-sm font-bold">
            {t('Azure region')}
          </label>
          <TextField
            id={`${id}-region`}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            placeholder="japaneast"
            defaultValue={makers.azureRegion}
            onBlur={(e) => saveMakers({ azureRegion: e.target.value.trim().toLowerCase() })}
            className="w-full min-h-[48px] px-3 rounded-xl border text-base"
            style={field}
          />
        </>
      )}
      {key && service !== 'gemini' && (service !== 'azure' || makers.azureRegion) && (
        <PickFrom key={`${service}|${makers.azureRegion}|${language}`} kind={kind} language={language} list={list} loadAtOnce />
      )}
      <OwnKey key={service} id={service} />
    </div>
  );
};

/** One voice or model of the current maker. The list is asked for only when the reader needs it. */
const PickFrom: React.FC<{
  kind: Kind;
  language: string;
  list: () => Promise<Pick[]>;
  /** Without a button, when nothing was chosen before. */
  loadAtOnce?: boolean;
  onListed?: () => void;
  button?: string;
}> = ({ kind, language, list, loadAtOnce, onListed, button }) => {
  const makers = useMakers();
  const at = kind === 'voice' ? voicePickId(makers, language) : modelPickId(makers);
  const pick = makers.picks[at];
  const [found, setFound] = useState<Pick[]>([]);
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const id = useId();
  const name = kind === 'voice' ? t('Voice') : t('Model');

  const load = async () => {
    setBusy(true);
    setStatus(null);
    try {
      const items = await list();
      onListed?.();
      setFound(items);
      if (items.length === 0)
        setStatus(
          kind === 'voice'
            ? t('Connected, but there is no voice for this language yet: {language}. Add one there first.', { language: menuLanguageName(language) })
            : t('Connected, but there is no model yet. Add one there first.')
        );
      else {
        if (!items.some((item) => item.id === pick?.id)) savePick(at, items[0]);
        setStatus(t('Connected.'));
      }
    } catch (err) {
      setStatus(err instanceof MakerError ? err.message : t('The answer could not be read. Check the address.'));
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (loadAtOnce && !pick) void load();
    // Only when it first appears: after that the reader decides
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="space-y-3">
      {status && (
        <p role="status" data-testid={`${kind}-status`} className="text-sm font-bold break-words">
          {t(status)}
        </p>
      )}
      {(pick || found.length > 0) && (
        <>
          <label htmlFor={`${id}-pick`} className="block text-sm font-bold">
            {name}
          </label>
          <Select
            id={`${id}-pick`}
            data-testid={`${kind}-pick`}
            value={pick?.id ?? ''}
            onChange={(e) => savePick(at, found.find((item) => item.id === e.target.value) ?? null)}
            className="w-full min-h-[48px] px-3 rounded-xl border text-base"
            style={field}
          >
            {pick && !found.some((item) => item.id === pick.id) && <option value={pick.id}>{pick.label}</option>}
            {found.map((item) => (
              <option key={item.id} value={item.id}>
                {item.label}
              </option>
            ))}
          </Select>
        </>
      )}
      {(button || found.length === 0) && (
        <Button variant="unstyled"
          type="button"
          data-testid={`${kind}-connect`}
          disabled={busy}
          onClick={() => void load()}
          className="min-h-[48px] px-5 rounded-xl text-sm font-bold"
          style={accent}
        >
          {busy ? t('Connecting…') : (button ?? (kind === 'voice' ? t('Show all voices') : t('Show all models')))}
        </Button>
      )}
    </div>
  );
};

/** A program at an address the reader enters. */
const LocalServer: React.FC<{ kind: Kind }> = ({ kind }) => {
  const makers = useMakers();
  const address = kind === 'voice' ? makers.voiceUrl || DEFAULT_VOICE_URL : makers.aiUrl || DEFAULT_AI_URL;
  const serverKey = useOwnKey('server');
  const [draft, setDraft] = useState(address);
  const id = useId();

  const list = async () => {
    const items = await (kind === 'voice' ? listLocalVoices(draft) : listLocalModels(draft));
    if (draft.trim() !== address) saveMakers({ [kind === 'voice' ? 'voiceUrl' : 'aiUrl']: draft });
    return items;
  };

  return (
    <div className="space-y-3">
      <p className="text-sm leading-relaxed" style={{ color: 'var(--reader-text-muted)' }}>
        {isNativeApp
          ? t('The program runs on your computer. Your phone needs an https address for it, for example from Tailscale.')
          : t('The program must be running. The browser may ask if KanaPanel can reach your local network.')}{' '}
        {rich(
          'In its settings, allow <b>{address}</b>. The text goes only to the address you enter.',
          { b: (inner) => <span className="font-bold break-all">{inner}</span> },
          { address: window.location.origin }
        )}
      </p>
      <label htmlFor={`${id}-address`} className="block text-sm font-bold">
        {kind === 'voice' ? t('Voice server address') : t('AI server address')}
      </label>
      <TextField
        id={`${id}-address`}
        type="url"
        inputMode="url"
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        placeholder="https://"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        className="w-full min-h-[48px] px-3 rounded-xl border text-base"
        style={field}
      />
      {kind === 'translation' && (
        <>
          <label htmlFor={`${id}-key`} className="block text-sm font-bold">
            {t('Key, if the server needs one')}
          </label>
          <TextField
            id={`${id}-key`}
            type="password"
            autoComplete="off"
            spellCheck={false}
            defaultValue={serverKey}
            onBlur={(e) => saveOwnKey('server', e.target.value.trim())}
            className="w-full min-h-[48px] px-3 rounded-xl border text-base"
            style={field}
          />
        </>
      )}
      {/* These voice servers speak only Japanese */}
      <PickFrom kind={kind} language={JAPANESE} list={list} button={t('Connect')} />
    </div>
  );
};

/** What the phone can translate with, and what it must download first. */
const PhoneTranslation: React.FC<LanguagePair> = ({ source, target }) => {
  const [status, setStatus] = useState<PhoneAiStatus | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(
    () => PhoneAi.status({ source, target }).then(setStatus, () => setError(t('The phone did not say what it can do. Restart the app and try again.'))),
    [source, target]
  );
  useEffect(() => void refresh(), [refresh]);

  const download = async (what: 'ai' | 'translator') => {
    setBusy(t('Downloading…'));
    setError(null);
    const progress = await PhoneAi.addListener('progress', ({ percent }) => setBusy(t('Downloading… {percent}%', { percent })));
    try {
      await (what === 'ai' ? PhoneAi.downloadAi() : PhoneAi.downloadTranslator({ source, target }));
      window.dispatchEvent(new Event(TRANSLATOR_READY));
    } catch {
      setError(t('The download stopped. Check your connection and free space, and try again.'));
    }
    await progress.remove();
    await refresh();
    setBusy(null);
  };

  const button = (what: 'ai' | 'translator', label: string) => (
    <Button variant="unstyled"
      type="button"
      data-testid={`phone-download-${what}`}
      disabled={busy !== null}
      onClick={() => void download(what)}
      className="min-h-[48px] px-5 py-2 rounded-xl text-sm font-bold"
      style={accent}
    >
      {label}
    </Button>
  );

  // As in `translateOnDevice`
  const aiTranslates = (source === JAPANESE && target === ENGLISH) || status?.translator === 'none';
  const pair = t('{from} to {to}', { from: menuLanguageName(source), to: menuLanguageName(target) });

  return (
    <div className="space-y-3" data-testid="phone-translation">
      {status && (
        <p role="status" className="text-sm font-bold">
          {busy ??
            (aiTranslates && status.ai === 'ready'
              ? t("Ready. Your phone's own AI translates: {pair}", { pair })
              : status.translator === 'ready'
                ? t('Ready. The offline translator translates: {pair}', { pair })
                : status.translator === 'download' || (aiTranslates && status.ai === 'download')
                  ? t('Download a translator once. After that, this works offline: {pair}', { pair })
                  : t('Choose another translator. This phone cannot translate: {pair}', { pair }))}
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm font-bold">
          {t(error)}
        </p>
      )}
      {aiTranslates && status?.ai === 'download' && button('ai', t("Download your phone's AI (large, best with Wi-Fi)"))}
      {status?.translator === 'download' &&
        button('translator', aiTranslates && status.ai === 'ready' ? t('Add the offline translator for when the AI is busy (about 30 MB)') : t('Download the offline translator (about {size} MB)', { size: target === ENGLISH ? 30 : 60 }))}
    </div>
  );
};

/** Show which languages can be read aloud without a connection. */
const OfflineVoiceStatus: React.FC<{ languages: string[] }> = ({ languages }) => {
  const key = languages.join(',');
  const [availability, setAvailability] = useState<Record<string, boolean>>({});
  useEffect(() => {
    const speech = window.speechSynthesis;
    let active = true;
    const refresh = () => {
      void Promise.all(key.split(',').map(async (language) => [
        language,
        isNativeApp
          ? await hasNativeOfflineVoice(language)
          : speech?.getVoices().some((voice) => voice.localService && cleanLanguage(voice.lang) === language) ?? false,
      ] as const)).then((found) => {
        if (active) setAvailability(Object.fromEntries(found));
      });
    };
    refresh();
    speech?.addEventListener('voiceschanged', refresh);
    window.addEventListener('focus', refresh);
    return () => {
      active = false;
      speech?.removeEventListener('voiceschanged', refresh);
      window.removeEventListener('focus', refresh);
    };
  }, [key]);

  return (
    <div className="space-y-2 text-sm">
      {languages.filter((language) => language in availability).map((language) => (
        <p key={language} role="status">
          {availability[language]
            ? t('Offline voice available for {language}.', { language: menuLanguageName(language) })
            : t('To listen offline in {language}, add a voice in your device settings.', { language: menuLanguageName(language) })}
        </p>
      ))}
    </div>
  );
};

const BrowserTranslation: React.FC<LanguagePair> = ({ source, target }) => {
  const [status, setStatus] = useState<BrowserTranslationStatus>();
  const [busy, setBusy] = useState<string>();
  const [error, setError] = useState(false);

  useEffect(() => {
    let active = true;
    void browserTranslationStatus(source, target).then((value) => {
      if (active) setStatus(value);
    });
    return () => { active = false; };
  }, [source, target]);

  const install = async () => {
    setBusy(t('Downloading…'));
    setError(false);
    try {
      await downloadBrowserTranslation(source, target, (percent) => setBusy(t('Downloading… {percent}%', { percent })));
      setStatus('available');
      window.dispatchEvent(new Event(TRANSLATOR_READY));
    } catch {
      setError(true);
    } finally {
      setBusy(undefined);
    }
  };
  const pair = t('{from} to {to}', { from: menuLanguageName(source), to: menuLanguageName(target) });
  if (!status) return null;
  return (
    <div className="space-y-2">
      <p role="status" className="text-sm font-bold">
        {busy ?? (status === 'available'
          ? t('Ready. The offline translator translates: {pair}', { pair })
          : status === 'unavailable'
            ? t('Choose another translator. This browser cannot translate: {pair}', { pair })
            : t('Download a translator once. After that, this works offline: {pair}', { pair }))}
      </p>
      {(status === 'downloadable' || status === 'downloading') && (
        <Button type="button" variant="primary" disabled={Boolean(busy)} onPress={() => void install()}>
          {t('Download the offline translator')}
        </Button>
      )}
      {error && <p role="alert">{t('The download stopped. Check your connection and free space, and try again.')}</p>}
    </div>
  );
};
