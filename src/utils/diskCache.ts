import fs from 'node:fs';
import path from 'node:path';

export interface CacheFolder {
  dir: string;
  /** Files older than this are deleted even when there is room. */
  maxAgeMs?: number;
}

/** Keeps folders of files that can be made or fetched again below one size, deleting the oldest first. */
export class DiskCache {
  private writtenBytes = 0;
  private pruning: Promise<number> | null = null;

  constructor(
    private readonly folders: CacheFolder[],
    private readonly maxBytes: number
  ) {}

  /** Call after saving a file. Checks the size again after every twentieth of the limit. */
  written(bytes: number): void {
    this.writtenBytes += bytes;
    if (this.writtenBytes < this.maxBytes / 20) return;
    this.writtenBytes = 0;
    this.prune().catch((err) => console.warn('Cache cleanup failed:', err));
  }

  /** Returns how many files were deleted. */
  prune(now = Date.now()): Promise<number> {
    this.pruning ??= this.run(now).finally(() => {
      this.pruning = null;
    });
    return this.pruning;
  }

  private async run(now: number): Promise<number> {
    let removed = 0;
    const remove = async (file: string) => {
      await fs.promises.rm(file, { force: true });
      removed += 1;
    };
    const kept: Array<{ file: string; size: number; mtimeMs: number }> = [];
    for (const { dir, maxAgeMs = Infinity } of this.folders) {
      for (const name of await fs.promises.readdir(dir).catch(() => [] as string[])) {
        const file = path.join(dir, name);
        const stat = await fs.promises.stat(file).catch(() => null);
        if (!stat?.isFile()) continue;
        if (now - stat.mtimeMs > maxAgeMs) await remove(file);
        else kept.push({ file, size: stat.size, mtimeMs: stat.mtimeMs });
      }
    }
    kept.sort((a, b) => a.mtimeMs - b.mtimeMs);
    let total = kept.reduce((sum, f) => sum + f.size, 0);
    for (const { file, size } of kept) {
      if (total <= this.maxBytes) break;
      await remove(file);
      total -= size;
    }
    return removed;
  }
}
