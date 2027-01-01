import assert from 'node:assert/strict';
import test from 'node:test';
import { buildLocalOcrChapter } from './localOcrChapter';
import { readProcessedComic } from './processedComic';

test('local OCR serialization round trips as a processed comic with safe page names', () => {
  const files = [{ name: '../page?.png' }, { name: 'two.jpg' }] as File[];
  const built = buildLocalOcrChapter(files, [
    { text: 'hello', boxes: [{ text: 'left', x: 0.1, y: 0.2, width: 0.2, height: 0.1 }] },
    { text: 'world', boxes: [{ text: 'right', x: 0.8, y: 0.1, width: 0.15, height: 0.08 }] },
  ], { language: 'en', direction: 'horizontal', number: 3, volume: 2, title: 'Chapter 3' });
  assert.equal(built.chapter.local_ocr, true);
  assert.deepEqual(built.imagePaths, ['chapter_0003_v0002/page_0001.png', 'chapter_0003_v0002/page_0002.jpg']);

  const entries = [
    { path: 'chapter_0003_v0002/data.json', bytes: new TextEncoder().encode(JSON.stringify(built.chapter)) as Uint8Array<ArrayBuffer> },
    ...built.imagePaths.map((path) => ({ path, bytes: new Uint8Array([1, 2, 3]) as Uint8Array<ArrayBuffer> })),
  ];
  const imported = readProcessedComic(entries);
  assert.equal(imported.chapters[0].chapter_number, 3);
  assert.equal(imported.chapters[0].chapter_id, 'chapter_0003_v0002');
  assert.equal(imported.chapters[0].local_ocr, true);
  assert.deepEqual(imported.chapters[0].panels.map((panel) => panel.image_url), built.imagePaths);
  assert.equal(imported.chapters[0].panels[1].dialogues[0].original_jp, 'right');
  assert.deepEqual(imported.chapters[0].panels[1].dialogues[0].page_bbox, [100, 800, 180, 950]);
});

test('local OCR follows explicit right-to-left and vertical region order', () => {
  const files = [{ name: 'page.jpg' }] as File[];
  const boxes = [
    { text: 'left', x: 0.1, y: 0.1, width: 0.1, height: 0.1 },
    { text: 'right', x: 0.8, y: 0.1, width: 0.1, height: 0.1 },
  ];
  const rtl = buildLocalOcrChapter(files, [{ text: '', boxes }], { language: 'ar', direction: 'rtl', number: 1, title: 'A' });
  const vertical = buildLocalOcrChapter(files, [{ text: '', boxes }], { language: 'zh', direction: 'vertical', number: 1, title: 'A' });
  assert.deepEqual(rtl.chapter.panels[0].dialogues.map((line) => line.original_jp), ['right', 'left']);
  assert.deepEqual(vertical.chapter.panels[0].dialogues.map((line) => line.original_jp), ['right', 'left']);
  assert.equal(vertical.chapter.panels[0].dialogues[0].vertical, true);
});
