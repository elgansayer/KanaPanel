import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { DiskCache } from './diskCache.ts';

test('the oldest files of all folders go first, and expired ones always', async (t) => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'kanapanel-cache-'));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const now = Date.now();
  const add = (name: string, ageMs: number) => {
    const file = path.join(base, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, 'x'.repeat(100));
    fs.utimesSync(file, new Date(now - ageMs), new Date(now - ageMs));
  };
  add('pages/old', 5000);
  add('pages/new', 1000);
  add('pages/expired', 90_000);
  add('tts/oldest', 80_000);
  add('tts/new', 2000);
  add('tts/folder/kept', 99_000);
  const cache = new DiskCache(
    [{ dir: path.join(base, 'pages'), maxAgeMs: 60_000 }, { dir: path.join(base, 'tts') }, { dir: path.join(base, 'none') }],
    300
  );
  assert.equal(await cache.prune(now), 2);
  assert.deepEqual(fs.readdirSync(path.join(base, 'pages')).sort(), ['new', 'old']);
  assert.deepEqual(fs.readdirSync(path.join(base, 'tts')).sort(), ['folder', 'new']);
  add('tts/newest', 0);
  cache.written(100);
  await cache.prune(now);
  assert.deepEqual(fs.readdirSync(path.join(base, 'pages')), ['new']);
});
