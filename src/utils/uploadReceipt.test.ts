import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { beginUploadReceipt, canResetUploadClaim, finishUploadReceipt, readUploadReceipt, uploadOperationKey } from './uploadReceipt';

test('an upload receipt is readable only for its original operation and account directory', async () => {
  const scratch = path.join(homedir(), '.cache');
  await mkdir(scratch, { recursive: true });
  const root = await mkdtemp(path.join(scratch, 'kanapanel-receipts-'));
  try {
    const owner = path.join(root, 'owner');
    const other = path.join(root, 'other');
    await mkdir(owner);
    await mkdir(other);
    const token = 'a'.repeat(32);
    const key = uploadOperationKey(token, 'ai');
    assert.equal(uploadOperationKey('bad', 'ai'), '');
    assert.deepEqual(await readUploadReceipt(owner, key), { status: 'missing' });
    await beginUploadReceipt(owner, key);
    assert.equal(await canResetUploadClaim(owner), false, 'a complete marker cannot be replaced by another claim');
    assert.deepEqual(await readUploadReceipt(owner, key), { status: 'pending' });
    assert.deepEqual(await readUploadReceipt(owner, uploadOperationKey(token, 'processed')), { status: 'missing' });
    const result = { chapters: [{ title: 'رحلة المطر' }], quota: { totalRemaining: 0 } };
    await finishUploadReceipt(owner, key, result);
    assert.deepEqual(await readUploadReceipt(owner, key), { status: 'done', result });
    assert.deepEqual(await readUploadReceipt(other, key), { status: 'missing' });

    const partial = path.join(other, 'import-operation.private.part');
    await writeFile(partial, key.slice(0, 10));
    assert.equal(await canResetUploadClaim(other), true, 'a crash during the new atomic write leaves only a staging file');
    await rm(partial);
    const marker = path.join(other, 'import-operation.private');
    await writeFile(marker, key.slice(0, 10));
    assert.equal(await canResetUploadClaim(other), true, 'a truncated legacy marker can be retried');
    await writeFile(path.join(other, 'manifest.json'), '{}');
    assert.equal(await canResetUploadClaim(other), false, 'a folder containing comic data is never reclaimed from an invalid marker');
    await rm(marker);
    await mkdir(marker);
    await assert.rejects(readUploadReceipt(other, key), { code: 'EISDIR' }, 'a marker read error is not a missing receipt');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
