/** Bounded process-local OCR cache. Callers must include the account, language and model revision in the key. */
export class OcrPageCache<T> {
  private readonly entries = new Map<string, { value: T; expiresAt: number }>();

  constructor(
    private readonly maxEntries = 1_000,
    private readonly ttlMs = 24 * 60 * 60 * 1_000,
    private readonly now = Date.now
  ) {}

  get(key: string): T | undefined {
    const entry = this.entries.get(key);
    if (!entry) return undefined;
    if (entry.expiresAt <= this.now()) {
      this.entries.delete(key);
      return undefined;
    }
    this.entries.delete(key);
    this.entries.set(key, entry);
    return entry.value;
  }

  set(key: string, value: T): void {
    this.entries.delete(key);
    this.entries.set(key, { value, expiresAt: this.now() + this.ttlMs });
    while (this.entries.size > this.maxEntries) {
      const oldest = this.entries.keys().next().value;
      if (oldest === undefined) break;
      this.entries.delete(oldest);
    }
  }
}

/** True only when virtually every sampled pixel is at one of the two extremes. */
export function isNearlyBlankPage(grayPixels: Uint8Array): boolean {
  if (grayPixels.length === 0) return false;
  let nearWhite = 0;
  let nearBlack = 0;
  for (const pixel of grayPixels) {
    if (pixel >= 254) nearWhite += 1;
    else if (pixel <= 1) nearBlack += 1;
    else return false;
  }
  return nearWhite / grayPixels.length >= 0.999 || nearBlack / grayPixels.length >= 0.999;
}
