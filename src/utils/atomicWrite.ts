import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

/** Write a complete sibling file and rename it over the target, keeping the old file if anything fails. */
export async function writeFileAtomic(filename: string, data: string | Uint8Array): Promise<void> {
  const directory = path.dirname(filename);
  const temporary = path.join(directory, `.${path.basename(filename)}.${process.pid}.${crypto.randomUUID()}.tmp`);
  try {
    await fs.writeFile(temporary, data, { ...(typeof data === 'string' ? { encoding: 'utf-8' as const } : {}), flag: 'wx' });
    await fs.rename(temporary, filename);
  } catch (error) {
    await fs.rm(temporary, { force: true }).catch(() => {});
    throw error;
  }
}
