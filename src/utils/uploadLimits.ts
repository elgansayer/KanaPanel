import type { Request, RequestHandler } from 'express';
import multer from 'multer';

/** Uploads are held in memory while they are checked, and the server has 768 MB in total. */
export const MAX_UPLOAD_TOTAL_BYTES = 60 * 1024 * 1024;
/** Room for the form around the files. */
const FORM_OVERHEAD_BYTES = 2 * 1024 * 1024;

export const MAX_PANELS_PER_CHAPTER = 2000;
/** A parsed file takes several times its size in memory. */
export const MAX_DATA_JSON_BYTES = 5 * 1024 * 1024;
export const MAX_DATA_JSON_TOTAL_BYTES = 20 * 1024 * 1024;

/** Refuses an upload that says it is too large before any of it is read. */
export const refuseLargeUpload: RequestHandler = (req, res, next) => {
  if (Number(req.headers['content-length']) > MAX_UPLOAD_TOTAL_BYTES + FORM_OVERHEAD_BYTES) {
    res.status(413).json({ error: 'An upload can be at most 60 MB. Upload chapters in smaller batches.' });
    return;
  }
  next();
};

/** Keeps files in memory like multer's own storage, and also limits all files of a request together. */
export function cappedMemoryStorage(maxTotalBytes = MAX_UPLOAD_TOTAL_BYTES): multer.StorageEngine {
  const totals = new WeakMap<Request, number>();
  return {
    _handleFile: (req, file, done) => {
      let chunks: Buffer[] = [];
      let refused = false;
      file.stream.on('data', (chunk: Buffer) => {
        if (refused) return;
        const total = (totals.get(req) ?? 0) + chunk.length;
        totals.set(req, total);
        if (total > maxTotalBytes) {
          refused = true;
          chunks = [];
          done(new multer.MulterError('LIMIT_FILE_SIZE', file.fieldname));
          return;
        }
        chunks.push(chunk);
      });
      file.stream.on('end', () => {
        if (refused) return;
        const buffer = Buffer.concat(chunks);
        done(null, { buffer, size: buffer.length });
      });
    },
    _removeFile: (_req, _file, done) => done(null),
  };
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);

/** Why a chapter's panels cannot be used, or null when they can. */
export function panelsError(panels: unknown[], max = MAX_PANELS_PER_CHAPTER): string | null {
  if (panels.length > max) return `A chapter can have at most ${max} panels.`;
  return panels.every(isRecord) ? null : 'Every panel must be an object.';
}

/** Longer names than any comic needs, but well below what the disk refuses. */
export function isPathTooLong(segments: string[]): boolean {
  return segments.length > 8 || segments.some((s) => s.length > 150);
}
