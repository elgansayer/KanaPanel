import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { pruneReplacedPanels, pruneUnownedCuts, REPLACED_PANEL_MAX_AGE_MS } from './panelCleanup.ts';

const later = Date.now() + REPLACED_PANEL_MAX_AGE_MS + 60_000;

function tempDir(t: { after: (fn: () => void) => void }): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kanapanel-clean-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('only old panel images that the chapter no longer uses are deleted', async (t) => {
  const base = tempDir(t);
  const dir = path.join(base, 'series', 'chapter_0001');
  fs.mkdirSync(dir, { recursive: true });
  for (const name of ['page_001_old1_p01.webp', 'page_001_new1_p01.webp', 'page_001.webp', 'cover.webp']) {
    fs.writeFileSync(path.join(dir, name), 'x');
  }
  assert.equal(await pruneReplacedPanels(base, later), 0, 'a chapter without data.json is left alone');
  fs.writeFileSync(path.join(dir, 'data.json'), JSON.stringify({ image_url: '/data/page_001_new1_p01.webp' }));
  assert.equal(await pruneReplacedPanels(base), 0, 'recent files are kept');
  assert.equal(await pruneReplacedPanels(base, later), 1);
  assert.deepEqual(fs.readdirSync(dir).sort(), ['cover.webp', 'data.json', 'page_001.webp', 'page_001_new1_p01.webp']);
});

test('only cuts without an account are deleted', async (t) => {
  const base = tempDir(t);
  const splits = path.join(base, 'splits');
  const panels = path.join(base, 'panels');
  fs.mkdirSync(splits);
  const add = (id: string, json: unknown) => {
    fs.mkdirSync(path.join(panels, id), { recursive: true });
    if (json) fs.writeFileSync(path.join(splits, `${id}.json`), JSON.stringify(json));
  };
  const [visitor, account, ai, partial] = ['a', 'b', 'c', 'd'].map((c) => c.repeat(32));
  add(visitor, { panelSplitMode: 'gutter' });
  add(account, { panelSplitMode: 'gutter', owned: true });
  add(ai, { panelSplitMode: 'ai' });
  add(partial, null);
  assert.equal(await pruneUnownedCuts(splits, panels), 0);
  assert.equal(await pruneUnownedCuts(splits, panels, later), 1);
  assert.deepEqual(fs.readdirSync(panels).sort(), [account, ai, partial]);
});
