import type { Request, RequestHandler } from 'express';
import fs from 'fs';
import multer from 'multer';
import os from 'os';
import path from 'path';

type UploadRequest = Request & { uploadTempDir?: string };

/** Creates a per-request staging directory and removes it when the response or request ends. */
export const prepareUploadTempDir: RequestHandler = (req, res, next) => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kanapanel-upload-'));
  (req as UploadRequest).uploadTempDir = tempDir;
  const cleanup = () => {
    void fs.promises.rm(tempDir, { recursive: true, force: true }).catch(() => {});
  };
  req.once('aborted', cleanup);
  res.once('finish', cleanup);
  res.once('close', cleanup);
  next();
};

/** Stages incoming files on disk so request size does not determine process memory use. */
export function uploadTempDiskStorage(): multer.StorageEngine {
  return multer.diskStorage({
    destination: (req, _file, done) => {
      const tempDir = (req as UploadRequest).uploadTempDir;
      if (!tempDir) {
        done(new Error('Upload temporary directory was not prepared.'), '');
        return;
      }
      done(null, tempDir);
    },
  });
}

export const MAX_PANELS_PER_CHAPTER = 2000;
/** A parsed file takes several times its size in memory. */
export const MAX_DATA_JSON_BYTES = 5 * 1024 * 1024;
export const MAX_DATA_JSON_TOTAL_BYTES = 20 * 1024 * 1024;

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
