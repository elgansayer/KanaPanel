import { useSyncExternalStore } from 'react';
import { JAPANESE } from './languages';
import { TRANSLATION_SERVICES, VOICE_SERVICES, type Pick, type TranslationService, type VoiceService } from './services';

/**
 * Who makes the voice and who makes the translation. Kept on this device only, because a local
 * server or an installed voice exists on one device and not on the reader's others.
 */
export type Maker = 'kanapanel' | 'own' | 'device' | 'local';

export interface MakerSettings {
  voice: Maker;
  translation: Maker;
  /** Whose key is used when the maker is `own`. */
  voiceService: VoiceService;
  translationService: TranslationService;
  /** VOICEVOX or AivisSpeech, which share one interface. */
  voiceUrl: string;
  /** Ollama, LM Studio or any other server with the OpenAI chat interface. */
  aiUrl: string;
  azureRegion: string;
  /** The voice or model chosen at each maker, by `modelPickId` and `voicePickId`. */
  picks: Record<string, Pick>;
}

const STORAGE_KEY = 'kanapanel.makers.v1';
const CHANGED = 'kanapanel:makers';
const MAKERS: Maker[] = ['kanapanel', 'own', 'device', 'local'];

export function sanitizeMakers(raw: unknown): MakerSettings {
  const from = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const maker = (value: unknown) => (MAKERS.includes(value as Maker) ? (value as Maker) : 'kanapanel');
  const text = (value: unknown) => (typeof value === 'string' ? value.trim().slice(0, 300) : '');
  const picks: Record<string, Pick> = {};
  for (const [key, value] of Object.entries((from.picks ?? {}) as Record<string, Partial<Pick> | null>).slice(0, 30)) {
    const id = text(value?.id);
    if (id) picks[key] = { id, label: text(value?.label) || id };
  }
  return {
    voice: maker(from.voice),
    translation: maker(from.translation),
    voiceService: VOICE_SERVICES.find((s) => s === from.voiceService) ?? 'gemini',
    translationService: TRANSLATION_SERVICES.find((s) => s === from.translationService) ?? 'gemini',
    voiceUrl: text(from.voiceUrl),
    aiUrl: text(from.aiUrl),
    azureRegion: /^[a-z0-9-]{1,40}$/.test(text(from.azureRegion)) ? text(from.azureRegion) : '',
    picks,
  };
}

/** Where the chosen model for translations of the current maker is kept. */
export const modelPickId = (makers: MakerSettings): string =>
  `translation:${makers.translation === 'local' ? 'local' : makers.translationService}`;

/** Where the chosen voice of the current maker is kept. Microsoft's voices each speak one language. */
export function voicePickId(makers: MakerSettings, language: string): string {
  const id = `voice:${makers.voice === 'local' ? 'local' : makers.voiceService}`;
  return id === 'voice:azure' && language !== JAPANESE ? `${id}:${language}` : id;
}

let lastRaw: string | null | undefined;
let lastMakers = sanitizeMakers(null);

export function loadMakers(): MakerSettings {
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(STORAGE_KEY);
  } catch {
    // Storage is blocked: KanaPanel makes both
  }
  if (raw !== lastRaw) {
    lastRaw = raw;
    try {
      lastMakers = sanitizeMakers(raw ? JSON.parse(raw) : null);
    } catch {
      lastMakers = sanitizeMakers(null);
    }
  }
  return lastMakers;
}

export function saveMakers(change: Partial<MakerSettings>): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(sanitizeMakers({ ...loadMakers(), ...change })));
  } catch {
    // Storage is blocked: the choice cannot be kept
  }
  announceMakerChange();
}

/** Forgets every choice, with the addresses of the reader's own servers. */
export function clearMakers(): void {
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Storage is blocked: there is nothing to remove
  }
  announceMakerChange();
}

/** Tells every open settings panel that a maker or the reader's own key changed. */
export function announceMakerChange(): void {
  window.dispatchEvent(new Event(CHANGED));
}

export function subscribeToMakers(onChange: () => void): () => void {
  window.addEventListener(CHANGED, onChange);
  window.addEventListener('storage', onChange);
  return () => {
    window.removeEventListener(CHANGED, onChange);
    window.removeEventListener('storage', onChange);
  };
}

export function savePick(id: string, pick: Pick | null): void {
  const { [id]: _, ...others } = loadMakers().picks;
  saveMakers({ picks: pick ? { ...others, [id]: pick } : others });
}

export function useMakers(): MakerSettings {
  return useSyncExternalStore(subscribeToMakers, loadMakers);
}

const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]']);

/**
 * The address of a reader's own server without a trailing slash, or null if it cannot be used. Plain
 * http works only for this computer: browsers and phones block it from a secure page to anywhere else.
 */
export function cleanServerUrl(value: string, allowLoopbackHttp: boolean): string | null {
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    return null;
  }
  if (url.username || url.password) return null;
  const secure = url.protocol === 'https:';
  if (!secure && !(allowLoopbackHttp && url.protocol === 'http:' && LOOPBACK.has(url.hostname))) return null;
  return url.origin + url.pathname.replace(/\/+$/, '');
}
