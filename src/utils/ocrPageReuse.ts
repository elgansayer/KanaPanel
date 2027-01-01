import { createHash } from 'node:crypto';

/** Reuse an exact copy of a page within one job, leaving every page in its original position. */
export async function readIdenticalOcrPage<T>(
  reads: Map<string, Promise<T>>,
  image: Buffer,
  attempt: number,
  read: () => Promise<T>,
  onReuse: () => void,
): Promise<T> {
  const key = `${attempt}:${createHash('sha256').update(image).digest('hex')}`;
  const existing = reads.get(key);
  if (existing) {
    const result = structuredClone(await existing);
    onReuse();
    return result;
  }
  const pending = read();
  reads.set(key, pending);
  return pending;
}
