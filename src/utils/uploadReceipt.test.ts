import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { beginUploadReceipt, finishUploadReceipt, readUploadReceipt, uploadOperationKey } from './uploadReceipt';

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
    assert.deepEqual(await readUploadReceipt(owner, key), { status: 'pending' });
    assert.deepEqual(await readUploadReceipt(owner, uploadOperationKey(token, 'processed')), { status: 'missing' });
    const result = { chapters: [{ title: 'رحلة المطر' }], quota: { totalRemaining: 0 } };
    await finishUploadReceipt(owner, key, result);
    assert.deepEqual(await readUploadReceipt(owner, key), { status: 'done', result });
    assert.deepEqual(await readUploadReceipt(other, key), { status: 'missing' });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
