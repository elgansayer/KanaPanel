export interface PageScrollMetrics {
  scrollLeft: number;
  clientWidth: number;
  scrollWidth: number;
  /** The writing direction of the scroll container (`dir`), which decides the sign of `scrollLeft`. */
  direction: 'ltr' | 'rtl';
}

/**
 * How far `PageDown` (`forward`) or `PageUp` should pan the current page sideways before the
 * document moves on. Returns null when the page has no room left in that direction, or no
 * horizontal overflow at all, so the browser's own vertical scrolling takes over.
 */
export function pagePanStep(metrics: PageScrollMetrics, forward: boolean): number | null {
  const { scrollLeft, clientWidth, scrollWidth, direction } = metrics;
  if (!(clientWidth > 0)) return null;
  const overflow = scrollWidth - clientWidth;
  if (!(overflow > 1)) return null;
  const sign = direction === 'rtl' ? -1 : 1;
  // Distance from the reading start of the page: 0 at the start, `overflow` at the far edge.
  const offset = sign * scrollLeft;
  const step = Math.max(1, Math.round(clientWidth * 0.9));
  if (forward) {
    if (offset >= overflow - 1) return null;
    const from = Math.max(0, Math.min(overflow, offset));
    return sign * (Math.min(overflow, from + step) - from);
  }
  if (offset <= 1) return null;
  const from = Math.min(overflow, offset);
  return sign * (Math.max(0, from - step) - from);
}
