import assert from 'node:assert/strict';
import test from 'node:test';
import { strToU8, zipSync } from 'fflate';
import { repairPanels } from './chapterShape';
import { normalizeChapterData } from './ordering';
import { studyImageUrls } from './offlineStudy';
import { wholePageAt } from './wholePage';
import { readProcessedComic, unzipComic } from './processedComic';

const line = { speaker_id: 'A', spaced_kana: 'ねこ', original_jp: '猫' };
const chapter = (panels: object[]) => ({
  chapter_id: 'chapter_0001',
  chapter_number: 1,
  title: '第1話',
  panels,
});
const files = (panels: object[]) => ({
  'my-manga/manifest.json': strToU8(
    JSON.stringify({ series_slug: 'my-manga', series_title: '猫', original_author: 'Ann', source_url: 'https://example.com/a', chapters: [] })
  ),
  'my-manga/chapter_0001/data.json': strToU8(JSON.stringify(chapter(panels))),
  'my-manga/chapter_0001/panel_001.webp': new Uint8Array([1]),
  'my-manga/chapter_0001/page_001.webp': new Uint8Array([2]),
});
const read = async (panels: object[]) =>
  readProcessedComic(await unzipComic(new Blob([zipSync(files(panels)) as Uint8Array<ArrayBuffer>])));

test('whole-page geometry round-trips through import and repair without changing bbox', async () => {
  const panel = {
    panel_id: 'p1',
    image_url: 'panel_001.webp',
    page_image_url: '/data/processed/my-manga/chapter_0001/page_001.webp',
    dialogues: [{ ...line, bbox: [10, 20, 30, 40], page_bbox: [100, 200, 300, 400] }],
  };
  const comic = await read([panel]);
  const imported = comic.chapters[0].panels[0];
  assert.equal(imported.page_image_url, 'my-manga/chapter_0001/page_001.webp');
  assert.deepEqual(comic.images.get(imported.page_image_url!), new Uint8Array([2]));
  assert.deepEqual(imported.dialogues[0].bbox, [10, 20, 30, 40]);
  assert.deepEqual(imported.dialogues[0].page_bbox, [100, 200, 300, 400]);
  const repaired = repairPanels(comic.chapters[0].panels, comic.chapters[0].chapter_id);
  assert.deepEqual(repaired, comic.chapters[0].panels);
});

test('only archived originals become available for local and offline reading', async () => {
  const comic = await read([
    { panel_id: 'p1', page_number: 1, is_panel_cut: true, image_url: 'panel_001.webp',
      source_page_url: '/old/path/page_001.webp', dialogues: [line] },
    { panel_id: 'p2', page_number: 2, is_panel_cut: true, image_url: 'panel_001.webp',
      page_image_url: 'https://example.com/missing.webp', dialogues: [line] },
  ]);
  const chapter = comic.chapters[0];
  const original = 'my-manga/chapter_0001/page_001.webp';
  assert.equal(wholePageAt(chapter.panels, 0, 'ltr')?.imageUrl, original);
  assert.equal(wholePageAt(chapter.panels, 1, 'ltr'), null);
  assert.deepEqual(studyImageUrls(chapter), ['my-manga/chapter_0001/panel_001.webp', original]);
});

test('offline image collection ignores malformed optional original addresses', () => {
  const bad = { panel_id: 'p1', image_url: '/crop.webp', source_page_url: 8, uncut_image_url: ' ', dialogues: [] };
  const opened = normalizeChapterData(chapter([bad]) as never);
  assert.deepEqual(studyImageUrls(opened), ['/crop.webp']);
});

test('a stored chapter drops only the malformed page geometry fields', () => {
  const stored = chapter([
    {
      panel_id: 'p1',
      image_url: '/a.webp',
      page_image_url: 7,
      dialogues: [{ ...line, bbox: [10, 20, 30, 40], page_bbox: [0, 0] }],
    },
  ]);
  const opened = normalizeChapterData(stored as never);
  assert.equal(opened.panels.length, 1);
  const panel = opened.panels[0];
  assert.equal(panel.panel_id, 'p1');
  assert.equal(panel.image_url, '/a.webp');
  assert.equal(panel.page_image_url, undefined);
  assert.equal(panel.dialogues.length, 1);
  assert.deepEqual(panel.dialogues[0].bbox, [10, 20, 30, 40]);
  assert.equal(panel.dialogues[0].page_bbox, undefined);
  assert.equal(panel.dialogues[0].original_jp, '猫');
});

test('wrong types for the new whole-page fields are refused', async () => {
  await assert.rejects(
    read([{ panel_id: 'p1', image_url: 'panel_001.webp', page_image_url: 7, dialogues: [line] }]),
    /is damaged/
  );
  await assert.rejects(
    read([{ panel_id: 'p1', image_url: 'panel_001.webp', dialogues: [{ ...line, page_bbox: [1, 2, 3] }] }]),
    /damaged text/
  );
});
