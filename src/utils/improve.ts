/**
 * Error reports, usage counts and problem reports, which help us to make KanaPanel better.
 *
 * Error reports and usage counts are two choices that are both off until the reader says yes, as the law in the EU
 * and the UK asks. Until then nothing is sent, and the code that sends is not even loaded. `improveRules.ts` decides
 * what may be in them. A problem report is written and sent by the reader.
 *
 * A copy of KanaPanel without `VITE_POSTHOG_KEY` asks nothing and sends nothing.
 */
import { useSyncExternalStore } from 'react';
import { version } from '../../package.json';
import { menuLanguage } from '../i18n/messages';
import { STORE_BUILD } from '../native/storeBuild';
import type { ReaderSettings } from '../types/reader';
import { loadOptional } from './appUpdate';
import { viewFromPath } from './appView';
import { collectionsOf, errorCode, isNoise, onlyAllowed, type Place } from './improveRules';
import { loadMakers } from './makers';

export type { Place } from './improveRules';

/** Can only write. PostHog calls it a project key, and it is meant to be public. */
const KEY = (import.meta.env?.VITE_POSTHOG_KEY as string | undefined) ?? '';
const HOST = (import.meta.env?.VITE_POSTHOG_HOST as string | undefined) || 'https://eu.i.posthog.com';

export const CAN_REPORT = KEY !== '';
export const APP_VERSION = version;

export interface Consent {
  errors: boolean;
  usage: boolean;
}

const CONSENT_KEY = 'kanapanel.improve.v1';
const SETTINGS_SENT_KEY = 'kanapanel.improve.settings-sent';
const CHANGED = 'kanapanel:improve';
const NOTHING: Consent = { errors: false, usage: false };

const read = (key: string): string | null => {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null; // Storage is blocked
  }
};

let lastRaw: string | null = null;
let lastConsent: Consent | null = null;
/** An answer that this device could not store. It holds until KanaPanel is closed. */
let unstored: Consent | null = null;

/** What the reader chose on this device, or null if they were not asked yet. */
export function loadConsent(): Consent | null {
  if (unstored) return unstored;
  const raw = read(CONSENT_KEY);
  if (raw !== lastRaw) {
    lastRaw = raw;
    try {
      const saved = JSON.parse(raw ?? 'null') as Partial<Consent> | null;
      lastConsent = saved && { errors: saved.errors === true, usage: saved.usage === true };
    } catch {
      lastConsent = null;
    }
  }
  return lastConsent;
}

export function saveConsent(consent: Consent): void {
  unstored = null;
  try {
    // First, so that an old yes is gone even if there is no room for the no
    window.localStorage.removeItem(CONSENT_KEY);
    if (!consent.usage) window.localStorage.removeItem(SETTINGS_SENT_KEY);
    window.localStorage.setItem(CONSENT_KEY, JSON.stringify({ ...consent, at: new Date().toISOString() }));
  } catch {
    unstored = { errors: consent.errors, usage: consent.usage };
  }
  window.dispatchEvent(new Event(CHANGED));
}

function onConsentChange(listener: () => void): () => void {
  window.addEventListener(CHANGED, listener);
  window.addEventListener('storage', listener);
  return () => {
    window.removeEventListener(CHANGED, listener);
    window.removeEventListener('storage', listener);
  };
}

export const useConsent = (): Consent | null => useSyncExternalStore(onConsentChange, loadConsent);

/** The browser already says no to being counted, so KanaPanel does not ask. The options still offer it. */
export const saysNoToAll = (): boolean =>
  (navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl === true;

const allowed = (): Consent => (CAN_REPORT ? loadConsent() : null) ?? NOTHING;

async function connect() {
  const { Connection } = await loadOptional(() => import('./improveClient'));
  const posthog = new Connection(KEY, HOST);
  let before = allowed();
  // What still waits to be sent must not go out after the reader takes the yes back, here or in another tab
  const stopListening = onConsentChange(() => {
    const now = allowed();
    const takenBack = (before.errors && !now.errors) || (before.usage && !now.usage);
    before = now;
    if (!takenBack) return;
    posthog.stop();
    connection = null;
    stopListening();
  });
  return posthog;
}

let connection: ReturnType<typeof connect> | null = null;

const connected = () =>
  (connection ??= connect().catch((err: unknown) => {
    connection = null; // Offline: tried again next time
    throw err;
  }));

const aboutThisApp = () => ({
  version: APP_VERSION,
  edition: STORE_BUILD ? 'app' : 'website',
  screen: STORE_BUILD ? 'app' : viewFromPath(window.location.pathname),
  menu_language: menuLanguage(),
});

interface Problem {
  place: Place;
  name: string;
  code: string;
  at: number;
}

/** What went wrong since KanaPanel was opened. Stays in memory, and is offered when the reader reports a problem. */
const problems: Problem[] = [];
export const recentProblems = (): readonly Problem[] => problems;

const MOST_ERRORS = 20;
const reported = new Set<string>();
const seen = new WeakSet<object>();

/** Marks an error that was already told, or that says nothing new, so it is not reported again further up. */
export function alreadyReported<T extends object>(error: T): T {
  seen.add(error);
  return error;
}

/** Tells us about an error, if the reader allowed that. The same error is told once after each start. */
export function reportError(
  place: Place,
  error: unknown,
  about: { action?: string; path?: string | null; code?: string; handled?: boolean } = {}
): void {
  if (typeof error === 'object' && error !== null) {
    if (seen.has(error)) return;
    seen.add(error);
  }
  if (isNoise(error, navigator.onLine)) return;
  const code = about.code || errorCode(error);
  const name = error instanceof Error ? error.name : typeof error;
  problems.push({ place, name, code, at: Date.now() });
  problems.splice(0, problems.length - 5);

  if (!allowed().errors || reported.size >= MOST_ERRORS) return;
  const action = [about.action, collectionsOf(about.path ?? null)].filter(Boolean).join(' ');
  const same = [place, action, name, code, error instanceof Error ? error.stack?.split('\n')[1] : ''].join('|');
  if (reported.has(same)) return;
  reported.add(same);
  void connected()
    .then((posthog) => {
      if (!allowed().errors) return;
      posthog.captureException(error, { ...aboutThisApp(), place, action, code, handled: about.handled ?? true });
    })
    .catch(() => {});
}

/** An answer of our server that is not the wanted one. */
class ServerAnswer extends Error {
  override name = 'ServerAnswer';
  constructor(readonly code: string) {
    super(code);
  }
}

interface Events {
  'comic opened': { kind: 'free' | 'own' | 'shared' | 'link'; comic_language: string };
  /** `seconds` is rounded, and `code` says why it did not work. */
  'conversion ended': { what: ConversionKind; result: 'ok' | 'failed'; code?: string; seconds: number; own_key: boolean };
  'sign-in ended': { result: 'ok' | 'failed' | 'stopped'; code?: string };
  'feature used': { feature: 'listen' | 'word' | 'save-word' | 'quiz' | 'export' | 'panel-lab' | 'letters' };
}

const usedFeatures = new Set<string>();

/** Counts something that happened, if the reader allowed that. */
export function count<Name extends keyof Events>(name: Name, about: Events[Name]): void {
  if (!allowed().usage) return;
  if (name === 'feature used') {
    // Once after each start says whether it is used. More would show how somebody reads.
    const { feature } = about as Events['feature used'];
    if (usedFeatures.has(feature)) return;
    usedFeatures.add(feature);
  }
  void connected()
    .then((posthog) => {
      if (allowed().usage) posthog.capture(name, onlyAllowed({ ...aboutThisApp(), ...about }));
    })
    .catch(() => {});
}

export type ConversionKind = 'upload' | 'link' | 'panels';

/** Counts how a conversion ended, and reports it when our server or the way to it failed. */
export async function watchConversion(
  what: ConversionKind,
  { ownKey, startedByReader = true }: { ownKey: boolean; startedByReader?: boolean },
  work: () => Promise<Response>
): Promise<Response> {
  const start = Date.now();
  const place = what === 'panels' ? 'panels' : 'conversion';
  const ended = (result: 'ok' | 'failed', code?: string) => {
    const seconds = Math.round((Date.now() - start) / 10_000) * 10;
    if (startedByReader) count('conversion ended', { what, result, code, seconds, own_key: ownKey });
  };
  try {
    const res = await work();
    const code = res.ok ? '' : errorCode(await res.clone().json().catch(() => null)) || `HTTP ${res.status}`;
    ended(res.ok ? 'ok' : 'failed', code);
    if (res.status >= 500) reportError(place, new ServerAnswer(code), { action: what, code });
    return res;
  } catch (err) {
    ended('failed', 'no answer');
    reportError(place, err, { action: what });
    throw err;
  }
}

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

/** Tells once a week which languages and settings are used. A device has no number, so this is how it counts once. */
export function countSettings(settings: ReaderSettings, signedIn: boolean): void {
  if (!allowed().usage || Date.now() - Date.parse(read(SETTINGS_SENT_KEY) ?? '') < WEEK_MS) return;
  try {
    window.localStorage.setItem(SETTINGS_SENT_KEY, new Date().toISOString().slice(0, 10));
  } catch {
    return; // Without the date they would be counted after every start
  }
  void connected()
    .then((posthog) => {
      if (!allowed().usage) return;
      const makers = loadMakers();
      posthog.capture('settings', {
        ...aboutThisApp(),
        menus_in_english: settings.menusInEnglish,
        reader_language: settings.readerLanguage,
        letters: settings.letters,
        theme: settings.theme,
        font: settings.fontFamily,
        text_size: Math.round(settings.fontSize / 4) * 4,
        translation_size: Math.round(settings.translationScale * 5) / 5,
        line_height: settings.lineHeight,
        letter_spacing: settings.letterSpacing,
        shows_translation: settings.showTranslation,
        shows_pronunciation: settings.showRomaji,
        voice_speed: Math.round(settings.ttsRate * 5) / 5,
        // Never the address of the reader's own server or the name of a model
        voice_maker: makers.voice === 'own' ? makers.voiceService : makers.voice,
        translation_maker: makers.translation === 'own' ? makers.translationService : makers.translation,
        signed_in: signedIn,
        installed: STORE_BUILD || window.matchMedia('(display-mode: standalone)').matches,
      });
    })
    .catch(() => window.localStorage.removeItem(SETTINGS_SENT_KEY)); // Tried again after the next start
}

/**
 * Sends what the reader wrote, and the details they saw. Nothing that they did not see is added. Fails if it did not
 * arrive. It needs no other file, because it must also work after a release or when much of KanaPanel is broken.
 */
export async function sendProblemReport(report: string, details: string[]): Promise<void> {
  const res = await fetch(`${HOST}/i/v0/e/`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      api_key: KEY,
      event: 'problem reported',
      distinct_id: crypto.randomUUID(), // PostHog wants one. It is new for every report.
      properties: { report: report.slice(0, 4000), details, $process_person_profile: false, $geoip_disable: true },
    }),
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
}

/** Errors that nothing in KanaPanel caught. */
export function watchForErrors(): void {
  if (!CAN_REPORT) return;
  window.addEventListener('error', (e) => {
    if (e.error) reportError('unexpected', e.error, { handled: false });
  });
  window.addEventListener('unhandledrejection', (e) => reportError('unexpected', e.reason, { handled: false }));
}
