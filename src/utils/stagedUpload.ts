import fs from 'node:fs';
import path from 'node:path';

export class UploadRollbackError extends Error {
  constructor(readonly stagingDirectory: string, options: ErrorOptions) {
    super('The previous upload could not be restored.', options);
  }
}

export function resolveUploadFile(base: string, relative: string): string {
  const resolved = path.resolve(base, relative);
  if (!resolved.startsWith(path.resolve(base) + path.sep)) throw new Error('Invalid upload file path.');
  return resolved;
}

export function readPriorUploadManifest(filename: string): {
  chapters: Record<string, unknown>[];
  cover_image_url?: string;
  metadata?: Record<string, unknown>;
} {
  let text: string;
  try {
    text = fs.readFileSync(filename, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { chapters: [] };
    throw error;
  }
  const parsed = JSON.parse(text) as Record<string, unknown> | null;
  if (!parsed || !Array.isArray(parsed.chapters) || parsed.chapters.some((chapter) =>
    !chapter || typeof chapter !== 'object' || typeof chapter.chapter_id !== 'string'
  )) throw new Error('Upload failed.', { cause: new TypeError('Invalid manifest') });
  const { chapters, ...metadata } = parsed;
  return { chapters, cover_image_url: typeof parsed.cover_image_url === 'string' ? parsed.cover_image_url : undefined, metadata };
}

/** Publish prepared assets first and the manifest last, restoring prior files if any rename fails. */
export function publishStagedUpload(stagingDirectory: string, destination: string, paths: readonly string[]): void {
  const unique = [...new Set(paths)];
  const moves = unique.map((relative) => ({
    prepared: resolveUploadFile(path.join(stagingDirectory, 'pending'), relative),
    original: resolveUploadFile(destination, relative),
    backup: resolveUploadFile(path.join(stagingDirectory, 'backup'), relative),
    backedUp: false,
    published: false,
  }));
  try {
    for (const move of moves) {
      fs.mkdirSync(path.dirname(move.original), { recursive: true });
      if (fs.existsSync(move.original)) {
        fs.mkdirSync(path.dirname(move.backup), { recursive: true });
        fs.renameSync(move.original, move.backup);
        move.backedUp = true;
      }
      fs.renameSync(move.prepared, move.original);
      move.published = true;
    }
  } catch (error) {
    const failures: unknown[] = [];
    for (const move of moves.reverse()) {
      try {
        if (move.published) fs.renameSync(move.original, move.prepared);
        if (move.backedUp) fs.renameSync(move.backup, move.original);
      } catch (failure) {
        failures.push(failure);
      }
    }
    if (failures.length) {
      throw new UploadRollbackError(stagingDirectory, { cause: new AggregateError([error, ...failures]) });
    }
    throw error;
  }
}
