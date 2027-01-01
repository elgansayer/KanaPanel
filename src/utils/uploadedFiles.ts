import { assertFirebaseAccount, getFirebaseAuthHeaders } from '../firebase';
import { resolveApiUrl } from './profileStorage';

/** Service worker cache that holds copies of comic files on this device (see vite.config.ts). */
const COMIC_FILES_CACHE = 'manga-data-cache';

async function sendDelete(path: string, account?: { uid: string; signal?: AbortSignal }): Promise<void> {
  const headers = await getFirebaseAuthHeaders(account?.uid, account?.signal);
  if (account) assertFirebaseAccount(account.uid, account.signal);
  const res = await fetch(resolveApiUrl(path), { method: 'DELETE', headers, signal: account?.signal });
  if (account) assertFirebaseAccount(account.uid, account.signal);
  if (res.ok) return;
  const payload = (await res.json().catch(() => ({}))) as { error?: string };
  throw new Error(payload.error || 'The uploaded files could not be deleted. Please try again.');
}

async function forgetCachedFiles(urlPrefix: string): Promise<void> {
  if (typeof caches === 'undefined') return;
  try {
    const cache = await caches.open(COMIC_FILES_CACHE);
    for (const request of await cache.keys()) {
      if (new URL(request.url).pathname.startsWith(urlPrefix)) await cache.delete(request);
    }
  } catch {
    // Browser cache is unavailable; the server copy is already gone.
  }
}

/** Deletes one uploaded comic from the server. Does nothing for comics that were not uploaded. */
export async function deleteUploadedComicFiles(manifestUrl: string, account?: { uid: string; signal?: AbortSignal }): Promise<void> {
  const folder = /^\/data\/uploads\/([\w-]{32})\/([\w-]{32})\//.exec(manifestUrl);
  if (!folder) return;
  await sendDelete(`/api/uploads/${folder[1]}/${folder[2]}`, account);
  await forgetCachedFiles(folder[0]);
}

/** Deletes every comic the signed-in user has uploaded. */
export async function deleteAllUploadedComicFiles(): Promise<void> {
  await sendDelete('/api/uploads');
  await forgetCachedFiles('/data/uploads/');
}
