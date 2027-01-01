import { getFirebaseAuthHeaders } from '../firebase';
import { STORE_BUILD } from '../native/storeBuild';
import { resolveApiUrl } from './profileStorage';

export function isAccountFile(path: string): boolean {
  return /^\/data\/(uploads|processed|scraped|gallery)\/[^?#]+\.json$/.test(path);
}

/** Only send the reader's token to KanaPanel, never to an address supplied by a comic. */
export async function fetchComicFile(url: string, path: string, cache?: RequestCache, signal?: AbortSignal) {
  const internal = isAccountFile(path) || path?.startsWith('/api/gigaviewer/episode?');
  const headers = STORE_BUILD && internal && url === resolveApiUrl(path) ? await getFirebaseAuthHeaders() : undefined;
  return fetch(url, { headers, cache, signal });
}
