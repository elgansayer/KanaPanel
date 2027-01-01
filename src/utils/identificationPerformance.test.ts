import assert from 'node:assert/strict';
import { test } from 'node:test';
import { strToU8, zipSync } from 'fflate';
import { findComicDuplicates } from './identificationLibrary';
import { ImportDuplicateTracker } from './identificationDuplicates';
import { importCoverPage } from './prepareComicImport';

test('maintains indexed duplicate warnings across large queues and progress-only changes', () => {
  let unrelatedReads = 0;
  const catalog = Array.from({ length: 3000 }, (_, index) => ({
    id: 'book:' + index,
    metadata: {
      get title() { unrelatedReads++; return 'Library work ' + index; },
      author: 'Library writer ' + index,
    },
  }));
  const tracker = new ImportDuplicateTracker(catalog);
  const rows = Array.from({ length: 900 }, (_, index) => ({
    id: index,
    details: { metadata: { title: 'New comic ' + index, author: 'New writer ' + index }, fingerprint: 'new:' + index },
    state: 'ready',
    selected: true,
  }));
  const targetRow = { id: rows.length, state: 'ready', selected: true,
    details: { metadata: { title: 'Different name', author: 'New writer 50' }, fingerprint: 'new:50' } };
  const items = [...rows, targetRow];
  const indexedReads = unrelatedReads;
  const warnings = tracker.update(items);
  assert.deepEqual([...warnings], [900]);
  assert.deepEqual(tracker.matches(targetRow).map(({ exact, entry }) => [exact, entry.id]), [[true, 'queue:50']]);
  assert.equal(unrelatedReads, indexedReads);
  // Several progress-only snapshots reuse the same warnings and active match data.
  for (let done = 1; done <= 20; done++) {
    const progress = { done, total: 20 };
    assert.equal(tracker.update(items.map((item) => ({ ...item, progress }))), warnings);
  }
  const match = tracker.matches(targetRow);
  assert.equal(tracker.matches(targetRow), match);
  const unrelatedEdit = items.map((item) => item.id === 83
    ? { ...item, details: { ...item.details, metadata: { title: 'New name', author: item.details.metadata.author } } }
    : item);
  assert.deepEqual([...tracker.update(unrelatedEdit)], [900]);
  assert.equal(tracker.matches(targetRow), match);
  const removed = items.map((item) => item.id === 50 ? { ...item, selected: false } : item);
  assert.deepEqual([...tracker.update(removed)], []);
  assert.deepEqual(tracker.matches(targetRow), []);
});

test('indexed results agree with the full scorer on IDs, fuzzy names, aliases, and volumes', () => {
  const library = [
    { id: 'id', metadata: { title: 'Identifier edition', isbn: '9780306406157' } },
    { id: 'alias', metadata: { title: 'جزر', alternativeTitles: ['Lost Isles'], volume: '2' } },
    { id: 'different-volume', metadata: { series: 'Isles', title: 'Lost Isles', volume: '3' } },
    { id: 'fuzzy', metadata: { title: 'Lost Isless!', author: 'Author Name' } },
    { id: 'fingerprint', metadata: { title: 'Unrelated title' }, fingerprints: ['history'] },
    { id: 'series', metadata: { series: 'Isles', title: 'Captain Mountain', volume: '2' } },
  ];
  const item = {
    id: 1, state: 'ready', selected: true,
    details: { fingerprint: 'history', metadata: { title: 'Lost Isles', series: 'Isles', author: 'Author Name', volume: '02', isbn: '0306406152' } },
  };
  const tracker = new ImportDuplicateTracker(library);
  tracker.update([item]);
  assert.deepEqual(tracker.matches(item), findComicDuplicates(item.details, library));
});

function zipped(files: Record<string, string>) {
  return zipSync(Object.fromEntries(Object.entries(files).map(([key, value]) => [key, strToU8(value)])), { level: 0 });
}

test('chooses a numbered page from a large archive without reading unrelated image bytes', async () => {
  const items = Object.fromEntries(Array.from({ length: 600 }, (_, index) =>
    ['pages/' + (index + 1) + '.png', 'PAGE-' + (index + 1) + '-'.repeat(500)]));
  class MeasuredFile extends File {
    bytesRead = 0;
    override slice(start?: number, end?: number, contentType?: string) {
      const blob = super.slice(start, end, contentType);
      this.bytesRead += blob.size;
      return blob;
    }
  }
  const file = new MeasuredFile([zipped(items)], 'large.cbz');
  const page = await importCoverPage({ name: file.name, kind: 'archive', files: [file] }, 512);
  assert.equal(await page?.text(), items['pages/512.png']);
  assert.ok(file.bytesRead < file.size / 2, 'reads only the directory, ZIP header and one payload');
});

test('uses EPUB spine order and prefers full original processed pages', async () => {
  const epub = new File([zipped({
    'META-INF/container.xml': '<container><rootfile full-path="OPS/book.opf"/></container>',
    'OPS/book.opf': '<package><manifest><item id="second" href="2.xhtml" media-type="application/xhtml+xml"/>'
      + '<item id="first" href="1.png" media-type="image/png"/></manifest><spine>'
      + '<itemref idref="second"/><itemref idref="first"/></spine></package>',
    'OPS/2.xhtml': '<html><img src="./2.png"/></html>',
    'OPS/1.png': 'first file',
    'OPS/2.png': 'first page',
  })], 'book.epub');
  const source = { name: epub.name, kind: 'archive' as const, files: [epub] };
  assert.equal(await (await importCoverPage(source, 1))?.text(), 'first page');
  assert.equal(await (await importCoverPage(source, 2))?.text(), 'first file');
  const processed = new File([zipped({
    'chapter_10/data.json': JSON.stringify({ chapter_number: 10, panels: [{ page_number: 1, image_url: 'one.png' }] }),
    'chapter_10/one.png': 'chapter 10 page 1',
    'chapter_2/data.json': JSON.stringify({ chapter_number: 2, panels: [
      { page_number: 1, image_url: 'crop.png', page_image_url: 'full.png' },
      { page_number: 1, image_url: 'crop.png' },
    ] }),
    'chapter_2/crop.png': 'partial page',
    'chapter_2/full.png': 'full page',
  })], 'processed.kanapanel.zip');
  const book = { name: processed.name, kind: 'archive' as const, files: [processed] };
  assert.equal(await (await importCoverPage(book, 1))?.text(), 'full page');
  assert.equal(await (await importCoverPage(book, 2))?.text(), 'chapter 10 page 1');
});
