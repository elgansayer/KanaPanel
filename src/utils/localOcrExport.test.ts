import assert from 'node:assert/strict';
import test from 'node:test';
import { buildLocalOcrChapter } from './localOcrChapter';
import { buildLocalOcrExport } from './localOcrExport';
import { readProcessedComic, unzipComic } from './processedComic';

test('offline OCR export reopens as a processed comic with its page image and text', async () => {
  const image = new File([new Uint8Array([4, 7, 9])], 'page.png', { type: 'image/png' });
  const built = buildLocalOcrChapter([image], [{ text: 'cat', boxes: [{ text: 'cat', x: 0.2, y: 0.3, width: 0.2, height: 0.1 }] }], {
    language: 'en', direction: 'horizontal', number: 2, title: 'Chapter 2',
  });
  const archive = await buildLocalOcrExport({ slug: 'offline-cat', title: 'Cat', seriesTitle: 'Cat', author: 'KanaPanel', sourceUrl: '' }, built.chapter, built.imagePaths, [image]);
  const comic = readProcessedComic(await unzipComic(new Blob([archive])));
  assert.deepEqual([comic.slug, comic.title, comic.author, comic.chapters[0].chapter_number], ['offline-cat', 'Cat', 'KanaPanel', 2]);
  const line = comic.chapters[0].panels[0].dialogues[0];
  assert.equal(line.original_jp, 'cat');
  assert.ok(line.page_bbox);
  assert.deepEqual([...comic.images.get(comic.chapters[0].panels[0].image_url)!], [4, 7, 9]);
});

test('offline OCR export refuses unsafe comic names and incomplete pages', async () => {
  const image = new File([new Uint8Array([1])], 'page.png', { type: 'image/png' });
  const built = buildLocalOcrChapter([image], [{ text: '', boxes: [] }], { language: 'en', direction: 'horizontal', number: 1, title: 'Chapter 1' });
  await assert.rejects(buildLocalOcrExport({ slug: '../private', title: 'Cat', seriesTitle: 'Cat', author: '', sourceUrl: '' }, built.chapter, built.imagePaths, [image]), /name is invalid/);
  await assert.rejects(buildLocalOcrExport({ slug: 'cat', title: 'Cat', seriesTitle: 'Cat', author: '', sourceUrl: '' }, built.chapter, [], [image]), /missing a page/);
});
