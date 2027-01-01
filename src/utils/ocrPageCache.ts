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

/** True only when every decoded pixel is at the same black or white extreme. */
export function isNearlyBlankPage(grayPixels: Uint8Array): boolean {
  const first = grayPixels[0];
  if (first === undefined || (first > 1 && first < 254)) return false;
  const white = first >= 254;
  for (const pixel of grayPixels) {
    if (white ? pixel < 254 : pixel > 1) return false;
  }
  return true;
}
