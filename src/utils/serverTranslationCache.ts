import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { getLruMapEntry, serializeBoundedWordCache, setLruMapEntry, type CachedWordTranslation } from './cacheKeys.ts';

export const MAX_SAVED_WORD_TRANSLATIONS = 20_000;

/** Only identical requests can share a translation in progress. Nearby lines affect meaning. */
export function lineTranslationBatchKey(lines: readonly string[], source: string, target: string): string {
  return createHash('sha256').update(JSON.stringify([source, target, lines])).digest('hex');
}

/** Translations the server has paid for, kept in a file so that no reader has them made again. */
export class SavedTranslations {
  private readonly entries = new Map<string, CachedWordTranslation>();
  private writing: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly file: string,
    private readonly maxEntries: number,
    private readonly maxLength: number
  ) {}

  load(): void {
    try {
      const saved = JSON.parse(fs.readFileSync(this.file, 'utf-8')) as Record<string, CachedWordTranslation>;
      const clean = serializeBoundedWordCache(Object.entries(saved ?? {}), this.maxEntries, this.maxLength);
      for (const [key, entry] of Object.entries(clean)) this.entries.set(key, entry);
    } catch {
      // No file yet, or a damaged one: start empty
    }
  }

  get(key: string): CachedWordTranslation | undefined {
    return getLruMapEntry(this.entries, key);
  }

  set(key: string, entry: CachedWordTranslation): void {
    setLruMapEntry(this.entries, key, entry, this.maxEntries);
    this.writing ??= setTimeout(() => void this.write(), 400);
  }

  private async write(): Promise<void> {
    this.writing = null;
    try {
      await fs.promises.mkdir(path.dirname(this.file), { recursive: true });
      const temporary = `${this.file}.tmp`;
      const content = JSON.stringify(serializeBoundedWordCache(this.entries, this.maxEntries, this.maxLength));
      await fs.promises.writeFile(temporary, content, 'utf-8');
      await fs.promises.rename(temporary, this.file);
    } catch {
      // The disk is full or cannot be written: the translations stay in memory
    }
  }
}
