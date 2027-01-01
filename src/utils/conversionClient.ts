import { assertFirebaseAccount, getFirebaseAuthHeaders } from '../firebase';
import { watchConversion, type ConversionKind } from './improve';
import { ownKeyHeaders } from './ownKeys';
import { resolveApiUrl } from './profileStorage';

export interface ConversionProgress {
  done: number;
  total: number;
}

interface ConversionState extends ConversionProgress {
  /** The server has no such conversion, for example because it was restarted. */
  unknown?: boolean;
  /** What the server would have answered if the request had not been cut off. */
  answer?: { status: number; body: unknown };
}

const POLL_MS = 1000;
/** Counted in tries, because a sleeping phone does not try. */
const LOST_AFTER_TRIES = 120;
const WAITING_KEY = 'kanapanel_waiting_conversion';

interface ConversionAccount {
  uid: string;
  signal?: AbortSignal;
}

function assertConversionAccount(account?: ConversionAccount) {
  if (account) assertFirebaseAccount(account.uid, account.signal);
}

async function conversionState(jobId: string, account?: ConversionAccount): Promise<ConversionState> {
  const headers = await getFirebaseAuthHeaders(account?.uid, account?.signal);
  assertConversionAccount(account);
  const res = await fetch(resolveApiUrl(`/api/conversion-progress/${jobId}`), { headers, signal: account?.signal });
  assertConversionAccount(account);
  if (!res.ok) throw new Error(`No progress (${res.status})`);
  return (await res.json()) as ConversionState;
}

/** Waits for a conversion whose request ended before it did. Null when the server no longer knows it. */
export async function waitForConversion(
  jobId: string,
  onProgress: (progress: ConversionProgress) => void,
  account?: ConversionAccount,
): Promise<Response | null> {
  for (let failures = 0; failures < LOST_AFTER_TRIES; ) {
    try {
      const { done, total, unknown, answer } = await conversionState(jobId, account);
      assertConversionAccount(account);
      failures = 0;
      if (answer) return new Response(JSON.stringify(answer.body), { status: answer.status });
      if (unknown) return null;
      onProgress({ done, total });
    } catch {
      assertConversionAccount(account);
      failures += 1; // Without a connection for a moment. The server works on.
    }
    await new Promise((resolve) => window.setTimeout(resolve, POLL_MS));
  }
  return null;
}

/** Remembers the running conversion of one chapter, so the reader can close the page and come back. */
export function rememberConversion(chapterKey: string, jobId: string): void {
  try {
    window.localStorage.setItem(WAITING_KEY, JSON.stringify({ chapterKey, jobId }));
  } catch {
    // Private mode: the chapter is then found on the server the next time it opens
  }
}

export function forgetConversion(chapterKey: string, jobId: string): void {
  if (rememberedConversion(chapterKey) === jobId) window.localStorage.removeItem(WAITING_KEY);
}

export function rememberedConversion(chapterKey: string): string | null {
  try {
    const waiting = JSON.parse(window.localStorage.getItem(WAITING_KEY) ?? 'null') as { chapterKey?: string; jobId?: string } | null;
    return waiting?.chapterKey === chapterKey ? (waiting.jobId ?? null) : null;
  } catch {
    return null;
  }
}

/** Asks whether to show notifications. Browsers only allow the question right after a click. */
export function askToNotify(): void {
  if (typeof Notification === 'undefined' || Notification.permission !== 'default') return;
  void Promise.resolve(Notification.requestPermission()).catch(() => {});
}

const KINDS: Record<string, ConversionKind> = {
  '/api/upload/cloud-ocr': 'upload',
  '/api/upload/cloud-ocr/selected-pages': 'upload',
  '/api/series/convert-chapter': 'link',
  '/api/panels/split-chapter': 'panels',
};

/**
 * Sends a conversion request and reports how many pages are read while it runs.
 * Must be called from a click so the browser may ask whether to show notifications.
 */
export async function runConversion(
  path: string,
  init: { headers?: Record<string, string>; body: BodyInit; signal?: AbortSignal },
  onProgress: (progress: ConversionProgress) => void,
  /** False for the cut that starts by itself. It uses no AI, so it gets no key, and it asks for nothing. */
  startedByReader = true,
  jobId: string = crypto.randomUUID(),
  account?: ConversionAccount,
): Promise<Response> {
  assertConversionAccount(account);
  if (startedByReader) askToNotify();
  const keyHeaders = startedByReader ? ownKeyHeaders() : {};
  const ownKey = Object.keys(keyHeaders).length > 0;
  return watchConversion(KINDS[path] ?? 'panels', { ownKey, startedByReader }, () =>
    sendConversion(path, init, onProgress, keyHeaders, jobId, account)
  );
}

async function sendConversion(
  path: string,
  init: { headers?: Record<string, string>; body: BodyInit; signal?: AbortSignal },
  onProgress: (progress: ConversionProgress) => void,
  keyHeaders: Record<string, string>,
  jobId: string,
  account?: ConversionAccount,
): Promise<Response> {
  const auth = await getFirebaseAuthHeaders(account?.uid, account?.signal);
  assertConversionAccount(account);
  onProgress({ done: 0, total: 0 });
  let polling = false;
  let finished = false;
  let started = false;
  const timer = window.setInterval(async () => {
    if (polling) return;
    polling = true;
    try {
      const { done, total, unknown } = await conversionState(jobId, account);
      assertConversionAccount(account);
      if (!unknown) started = true;
      if (!finished && total > 0) onProgress({ done, total });
    } catch {
      // The conversion itself reports a lost connection
    } finally {
      polling = false;
    }
  }, POLL_MS);
  let cutOff: unknown;
  try {
    const res = await fetch(resolveApiUrl(path), {
      method: 'POST',
      headers: { ...init.headers, ...auth, ...keyHeaders, 'X-Job-Id': jobId },
      body: init.body,
      signal: account?.signal ?? init.signal,
    });
    assertConversionAccount(account);
    // The server always answers with JSON. Anything else comes from what is in between, such as Cloudflare.
    if (res.headers.get('content-type')?.includes('json')) return res;
    cutOff = new Error('The connection to KanaPanel was lost. Please try again.');
  } catch (err) {
    assertConversionAccount(account);
    if (!started) throw err; // It never reached the server
    cutOff = err;
  } finally {
    finished = true;
    window.clearInterval(timer);
  }
  const late = await waitForConversion(jobId, onProgress, account);
  if (!late) throw cutOff;
  return late;
}

/** Shows a system notification when KanaPanel is in the background. Returns false if it could not. */
export async function notifyInBackground(title: string, body: string): Promise<boolean> {
  if (!document.hidden || typeof Notification === 'undefined' || Notification.permission !== 'granted') return false;
  const options = { body, icon: '/pwa-192x192.png', tag: 'kanapanel-conversion' };
  try {
    // Android only allows notifications from the service worker.
    const worker = await navigator.serviceWorker?.getRegistration();
    if (worker) await worker.showNotification(title, options);
    else new Notification(title, options);
    return true;
  } catch {
    return false;
  }
}
