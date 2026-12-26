import { getFirebaseAuthHeaders } from '../firebase';
import { ownKeyHeaders } from './ownKeys';
import { resolveApiUrl } from './profileStorage';

export interface ConversionProgress {
  done: number;
  total: number;
}

const POLL_MS = 1000;

/**
 * Sends a conversion request and reports how many pages are read while it runs.
 * Must be called from a click so the browser may ask whether to show notifications.
 */
export async function runConversion(
  path: string,
  init: { headers?: Record<string, string>; body: BodyInit },
  onProgress: (progress: ConversionProgress) => void,
  /** False for the cut that starts by itself. It uses no AI, so it gets no key, and it asks for nothing. */
  startedByReader = true
): Promise<Response> {
  if (startedByReader && typeof Notification !== 'undefined' && Notification.permission === 'default') {
    void Promise.resolve(Notification.requestPermission()).catch(() => {});
  }
  const jobId = crypto.randomUUID();
  const auth = await getFirebaseAuthHeaders();
  onProgress({ done: 0, total: 0 });
  let polling = false;
  let finished = false;
  const timer = window.setInterval(async () => {
    if (polling) return;
    polling = true;
    try {
      const res = await fetch(resolveApiUrl(`/api/conversion-progress/${jobId}`), { headers: auth });
      const next = (await res.json()) as ConversionProgress;
      if (!finished && res.ok && next.total > 0) onProgress(next);
    } catch {
      // The conversion itself reports a lost connection
    } finally {
      polling = false;
    }
  }, POLL_MS);
  try {
    return await fetch(resolveApiUrl(path), {
      method: 'POST',
      headers: { ...init.headers, ...auth, ...(startedByReader ? ownKeyHeaders() : {}), 'X-Job-Id': jobId },
      body: init.body,
    });
  } finally {
    finished = true;
    window.clearInterval(timer);
  }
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
