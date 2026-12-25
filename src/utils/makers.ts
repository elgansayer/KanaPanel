import { useSyncExternalStore } from 'react';

/**
 * Who makes the voice and who makes the translation. Kept on this device only, because a local
 * server or an installed voice exists on one device and not on the reader's others.
 */
export type Maker = 'kanapanel' | 'own' | 'device' | 'local';

export interface MakerSettings {
  voice: Maker;
  translation: Maker;
  /** VOICEVOX or AivisSpeech, which share one interface. */
  voiceUrl: string;
  voiceSpeaker: string;
  /** Ollama, LM Studio or any other server with the OpenAI chat interface. */
  aiUrl: string;
  aiModel: string;
}

const STORAGE_KEY = 'kanapanel.makers.v1';
const CHANGED = 'kanapanel:makers';
const MAKERS: Maker[] = ['kanapanel', 'own', 'device', 'local'];

export function sanitizeMakers(raw: unknown): MakerSettings {
  const from = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const maker = (value: unknown) => (MAKERS.includes(value as Maker) ? (value as Maker) : 'kanapanel');
  const text = (value: unknown) => (typeof value === 'string' ? value.trim().slice(0, 300) : '');
  return {
    voice: maker(from.voice),
    translation: maker(from.translation),
    voiceUrl: text(from.voiceUrl),
    voiceSpeaker: text(from.voiceSpeaker),
    aiUrl: text(from.aiUrl),
    aiModel: text(from.aiModel),
  };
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
