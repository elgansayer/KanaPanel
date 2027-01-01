export interface PagePreloadConfig {
  /** Number of panels on each side of the open panel to preload. */
  depth: number;
  /** Clear pending preloads when the reader moves on. */
  cancel: boolean;
}

/**
 * Measurement flag for the page-turn preload research. Off unless the address carries
 * `pagePreloadDepth=N`; `pagePreloadCancel=1` also clears preloads that the next move replaces.
 */
export function pagePreloadConfig(search = typeof window === 'undefined' ? '' : window.location.search): PagePreloadConfig | null {
  const params = new URLSearchParams(search);
  const raw = params.get('pagePreloadDepth');
  if (!raw) return null;
  const depth = Number.parseInt(raw, 10);
  if (!Number.isInteger(depth) || depth < 1 || depth > 8) return null;
  return { depth, cancel: params.get('pagePreloadCancel') === '1' };
}
