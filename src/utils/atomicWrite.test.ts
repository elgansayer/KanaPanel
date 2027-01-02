import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { writeFileAtomic } from './atomicWrite';

test('atomic write replaces a file completely and leaves no temporary files', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'kanapanel-atomic-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const target = path.join(dir, 'comic.json');
  await fs.writeFile(target, 'old content', 'utf-8');
  await writeFileAtomic(target, '{"chapter_id":"chapter_0001"}');
  assert.equal(await fs.readFile(target, 'utf-8'), '{"chapter_id":"chapter_0001"}');
  assert.deepEqual(await fs.readdir(dir), ['comic.json']);
});

test('a failed atomic replace keeps the old file and removes its temporary file', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'kanapanel-atomic-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const target = path.join(dir, 'manifest.json');
  await fs.mkdir(target);
  await assert.rejects(writeFileAtomic(target, 'replacement'));
  assert.equal((await fs.stat(target)).isDirectory(), true);
  assert.deepEqual(await fs.readdir(dir), ['manifest.json']);
});
