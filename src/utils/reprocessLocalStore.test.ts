import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { applyLocalReprocess } from '../server/reprocessLocalStore';

const manifest = {
  series_slug: 'cat',
  chapters: [
    { chapter_id: 'chapter_0001', title: 'One', panel_count: 1 },
    { chapter_id: 'chapter_0002', title: 'Two', panel_count: 1 },
  ],
};

test('local reprocess saves valid chapters, skips damaged ones and updates the manifest', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'kanapanel-reprocess-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  await fs.mkdir(path.join(dir, 'chapter_0001'), { recursive: true });
  await fs.mkdir(path.join(dir, 'chapter_0002'), { recursive: true });
  await fs.writeFile(path.join(dir, 'chapter_0001', 'data.json'), JSON.stringify({ chapter_id: 'chapter_0001', panel_split_mode: 'gutter', panels: [] }));
  await fs.writeFile(path.join(dir, 'chapter_0002', 'data.json'), '{"truncated":');

  const panels = [{ panel_id: 'p1', image_url: '/page.webp', dialogues: [{ original_jp: '猫' }] }];
  const result = await applyLocalReprocess(dir, manifest, [
    { chapter_id: 'chapter_0001', panels, panel_split_mode: 'none' },
    { chapter_id: 'chapter_0002', panels },
  ], { updatedAt: 42, now: '2027-01-01T00:00:00.000Z' });
  assert.deepEqual(result, { ok: true, chapters: 1 });

  const saved = JSON.parse(await fs.readFile(path.join(dir, 'chapter_0001', 'data.json'), 'utf-8'));
  assert.deepEqual(saved.panels, panels);
  assert.equal(saved.local_ocr, true);
  assert.equal(saved.cloud_converted, false);
  assert.equal(saved.updated_at, 42);
  assert.equal(saved.panel_split_mode, 'none');
  assert.equal(await fs.readFile(path.join(dir, 'chapter_0002', 'data.json'), 'utf-8'), '{"truncated":');

  const updatedManifest = JSON.parse(await fs.readFile(path.join(dir, 'manifest.json'), 'utf-8'));
  assert.equal(updatedManifest.chapters[0].panel_count, 1);
  assert.equal(updatedManifest.chapters[0].has_spaced_kana, true);
  assert.equal(updatedManifest.chapters[1].panel_count, 1);
  assert.equal(updatedManifest.generated_at, '2027-01-01T00:00:00.000Z');
});

test('local reprocess returns a validation error without touching files for an invalid batch', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'kanapanel-reprocess-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  await fs.mkdir(path.join(dir, 'chapter_0001'), { recursive: true });
  await fs.writeFile(path.join(dir, 'chapter_0001', 'data.json'), JSON.stringify({ chapter_id: 'chapter_0001', panels: [{ panel_id: 'old' }] }));
  const result = await applyLocalReprocess(dir, manifest, [
    { chapter_id: 'chapter_0001', panels: [{ panel_id: 'new' }] },
    { chapter_id: 'chapter_0001', panels: [{ panel_id: 'duplicate' }] },
  ]);
  assert.equal(result.ok, false);
  const saved = JSON.parse(await fs.readFile(path.join(dir, 'chapter_0001', 'data.json'), 'utf-8'));
  assert.deepEqual(saved.panels, [{ panel_id: 'old' }]);
  assert.equal(await fs.readFile(path.join(dir, 'manifest.json'), 'utf-8').catch(() => 'missing'), 'missing');
});
