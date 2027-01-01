import { createHash, timingSafeEqual } from 'node:crypto';
import { readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { gzip, gunzip } from 'node:zlib';

export type UploadReceiptKind = 'processed' | 'ai';
const PENDING = 'import-operation.private';
const RESULT = 'import-result.private';
const gzipResult = promisify(gzip);
const gunzipResult = promisify(gunzip);

export function uploadOperationKey(value: unknown, kind: UploadReceiptKind): string {
  return typeof value === 'string' && /^[a-f0-9]{32}$/.test(value)
    ? createHash('sha256').update(kind).update(':').update(value).digest('hex')
    : '';
}

/** Called only after atomically claiming this account's upload directory. */
export async function beginUploadReceipt(directory: string, key: string) {
  if (key) await writeFile(path.join(directory, PENDING), key, { flag: 'wx', mode: 0o600 });
}

export async function finishUploadReceipt(directory: string, key: string, result: unknown) {
  if (!key) return;
  const temporary = path.join(directory, RESULT + '.part');
  const data = await gzipResult(JSON.stringify(result));
  await writeFile(temporary, data, { flag: 'wx', mode: 0o600 });
  await rename(temporary, path.join(directory, RESULT));
}

export async function readUploadReceipt(directory: string, key: string): Promise<
  { status: 'missing' } | { status: 'pending' } | { status: 'done'; result: unknown }
> {
  if (!key) return { status: 'missing' };
  const expected = await readFile(path.join(directory, PENDING)).catch(() => undefined);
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
  return { status: 'done', result: JSON.parse(json.toString('utf-8')) };
}
