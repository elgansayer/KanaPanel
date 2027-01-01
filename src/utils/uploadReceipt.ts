import { createHash, timingSafeEqual } from 'node:crypto';
import { readFile, readdir, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { gzip, gunzip } from 'node:zlib';

export type UploadReceiptKind = 'processed' | 'ai';
const PENDING = 'import-operation.private';
const RESULT = 'import-result.private';
const MARKER_PART = PENDING + '.part';
const gzipResult = promisify(gzip);
const gunzipResult = promisify(gunzip);

export function uploadOperationKey(value: unknown, kind: UploadReceiptKind): string {
  return typeof value === 'string' && /^[a-f0-9]{32}$/.test(value)
    ? createHash('sha256').update(kind).update(':').update(value).digest('hex')
    : '';
}

/** Called only after atomically claiming this account's upload directory. */
export async function beginUploadReceipt(directory: string, key: string) {
  if (!key) return;
  const temporary = path.join(directory, MARKER_PART);
  await writeFile(temporary, key, { flag: 'wx', mode: 0o600 });
  await rename(temporary, path.join(directory, PENDING));
}

async function readMarker(directory: string): Promise<Buffer | undefined> {
  try {
    return await readFile(path.join(directory, PENDING));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    return undefined;
  }
}

/** A directory with only an incomplete claim can be claimed again. */
export async function canResetUploadClaim(directory: string): Promise<boolean> {
  let entries: string[];
  try {
    entries = await readdir(directory);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return true;
    throw error;
  }
  if (!entries.length) return true;
  if (entries.length !== 1 || (entries[0] !== PENDING && entries[0] !== MARKER_PART)) return false;
  if (entries[0] === MARKER_PART) return true;
  const marker = await readMarker(directory);
  return !marker || !/^[a-f0-9]{64}$/.test(marker.toString('utf8'));
}

export async function finishUploadReceipt(directory: string, key: string, result: unknown, failedPages?: string[]) {
  if (!key) return;
  const temporary = path.join(directory, RESULT + '.part');
  const data = await gzipResult(JSON.stringify(failedPages ? { receiptVersion: 1, result, failedPages } : result));
  await writeFile(temporary, data, { flag: 'wx', mode: 0o600 });
  await rename(temporary, path.join(directory, RESULT));
}

export async function readUploadReceipt(directory: string, key: string): Promise<
  { status: 'missing' } | { status: 'pending' } | { status: 'done'; result: unknown; failedPages?: string[] }
> {
  if (!key) return { status: 'missing' };
  const expected = await readMarker(directory);
  const supplied = Buffer.from(key);
  if (!expected || expected.length !== supplied.length || !timingSafeEqual(expected, supplied)) return { status: 'missing' };
  let compressed: Buffer;
  try {
    compressed = await readFile(path.join(directory, RESULT));
  } catch (error) {
    if ((error as NodeJS.ErrnoException)?.code === 'ENOENT') return { status: 'pending' };
    throw error;
  }
  const json = await gunzipResult(compressed, { maxOutputLength: 96 * 1024 * 1024 });
  const decoded = JSON.parse(json.toString('utf-8'));
  if (decoded?.receiptVersion === 1 && Array.isArray(decoded.failedPages)) {
    return { status: 'done', result: decoded.result, failedPages: decoded.failedPages };
  }
  return { status: 'done', result: decoded };
}
