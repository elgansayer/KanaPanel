import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import test from 'node:test';
import { strToU8, zipSync } from 'fflate';
import { lineTranslation } from './comicLine';
import { resolveDialogueTokens } from './japaneseLanguage';
import { normalizeChapterData } from './ordering';
import { formatVersionError, PROCESSED_FORMAT_VERSION, readCbzComic, readEpubComic, readImageZipComic, readMokuroComic, readProcessedComic, unzipComic } from './processedComic';

const chapter = (n: number, extra: object = {}) => ({
  chapter_id: `chapter_000${n}`,
  chapter_number: n,
  title: `第${n}話`,
  panels: [
    {
      panel_id: 'p1',
      image_url: `/data/processed/my-manga/chapter_000${n}/panel_001.webp`,
      dialogues: [{ speaker_id: 'A', spaced_kana: 'ねこ', original_jp: '猫' }],
    },
  ],
  ...extra,
});
const files = (extra: object = {}, manifest: object = {}) => ({
  'my-manga/manifest.json': strToU8(
    JSON.stringify({ series_slug: 'my-manga', series_title: '猫', original_author: 'Ann', source_url: 'https://example.com/a', chapters: [], ...manifest })
  ),
  'my-manga/chapter_0002/data.json': strToU8(JSON.stringify(chapter(2))),
  'my-manga/chapter_0002/panel_001.webp': new Uint8Array([2]),
  'my-manga/chapter_0001/data.json': strToU8(JSON.stringify(chapter(1, extra))),
  'my-manga/chapter_0001/panel_001.webp': new Uint8Array([1]),
});
const read = async (f: Record<string, Uint8Array>) =>
  readProcessedComic(await unzipComic(new Blob([zipSync(f) as Uint8Array<ArrayBuffer>])));

test('a zip without a version opens, in chapter order, with each chapter using its own images', async () => {
  const comic = await read(files());
  assert.deepEqual([comic.slug, comic.title, comic.author, comic.sourceUrl], ['my-manga', '猫', 'Ann', 'https://example.com/a']);
  assert.deepEqual(comic.chapters.map((c) => c.chapter_number), [1, 2]);
  assert.deepEqual(comic.chapters.map((c) => comic.images.get(c.panels[0].image_url)?.[0]), [1, 2]);
});

test('newer and invalid format versions are refused with a clear message', async () => {
  const newer = PROCESSED_FORMAT_VERSION + 1;
  await assert.rejects(read(files({}, { format_version: newer })), /Update KanaPanel/);
  await assert.rejects(read(files({ format_version: newer })), /Update KanaPanel/);
  assert.match(formatVersionError({ format_version: '1' }) ?? '', /invalid/);
  assert.equal(formatVersionError({ format_version: PROCESSED_FORMAT_VERSION }), null);
});

test('damaged comics are refused before anything is saved', async () => {
  const { 'my-manga/chapter_0001/panel_001.webp': _gone, ...missing } = files();
  await assert.rejects(read(missing), /image is missing/);
  await assert.rejects(read(files({ panels: [{ image_url: 'panel_001.webp', dialogues: [null] }] })), /damaged text/);
  await assert.rejects(read({ 'a.txt': new Uint8Array([1]) }), /No processed chapters/);
  await assert.rejects(unzipComic(new Blob(['not a zip'])), /not a readable/);
});

test('Mokuro pages pair with CBZ page images and preserve Japanese text and bounding boxes', () => {
  const comic = readMokuroComic({ title: 'ヒナまつり', pages: [{ img_path: '0001.webp', img_width: 100, img_height: 200,
    blocks: [{ box: [10, 20, 50, 80], lines: ['こんにちは'] }] }] },
  [{ path: 'ヒナまつり/0001.webp', bytes: new Uint8Array([8]) } as import('./processedComic').ComicFileEntry]);
  assert.equal(comic.chapters[0].panels[0].dialogues[0].original_jp, 'こんにちは');
  assert.deepEqual(comic.chapters[0].panels[0].dialogues[0].bbox, [100, 100, 400, 500]);
  assert.equal(comic.images.get('chapter_0001/0001.webp')?.[0], 8);
  assert.throws(() => readMokuroComic({ pages: [{ img_path: 'missing.webp' }] }, []), /page image is missing/);
});

test('CBZ alone opens pages in natural order and gives duplicate basenames separate paths', () => {
  const comic = readCbzComic([
    { path: 'a/page_10.jpg', bytes: new Uint8Array([10]) },
    { path: 'b/page_2.jpg', bytes: new Uint8Array([2]) },
    { path: 'c/page_2.jpg', bytes: new Uint8Array([3]) },
  ]);
  assert.deepEqual(comic.chapters[0].panels.map((panel) => panel.page_number), [1, 2, 3]);
  assert.deepEqual([...comic.images.values()].map((bytes) => bytes[0]), [10, 2, 3]);
  assert.equal(new Set(comic.chapters[0].panels.map((panel) => panel.image_url)).size, 3);
});

test('CBZ sorts full nested paths and ignores macOS archive metadata', () => {
  const comic = readCbzComic([
    { path: 'pages/10.jpg', bytes: new Uint8Array([10]) },
    { path: '__MACOSX/pages/1.jpg', bytes: new Uint8Array([99]) },
    { path: 'pages/2.jpg', bytes: new Uint8Array([2]) },
    { path: 'pages/sub/1.jpg', bytes: new Uint8Array([1]) },
  ] as import('./processedComic').ComicFileEntry[]);
  assert.deepEqual([...comic.images.values()].map((bytes) => bytes[0]), [2, 10, 1]);
});

test('image ZIP imports pages and ZIP plus Mokuro preserves annotations', () => {
  const entries = [
    { path: 'pages/10.jpg', bytes: new Uint8Array([10]) },
    { path: 'pages/2.jpg', bytes: new Uint8Array([2]) },
  ] as import('./processedComic').ComicFileEntry[];
  assert.deepEqual([...readImageZipComic(entries).images.values()].map((bytes) => bytes[0]), [2, 10]);
  const annotation = { path: 'book.mokuro', bytes: new TextEncoder().encode(JSON.stringify({ pages: [
    { img_path: 'pages/2.jpg', img_width: 100, img_height: 100, blocks: [{ box: [1, 2, 20, 40], lines: ['猫'] }] },
  ] })) } as import('./processedComic').ComicFileEntry;
  const paired = readImageZipComic([...entries, annotation]);
  assert.equal(paired.chapters[0].panels[0].dialogues[0].original_jp, '猫');
});

test('EPUB image pages follow OPF spine order and resolve encoded relative image URLs', () => {
  const entries = [
    { path: 'META-INF/container.xml', bytes: new TextEncoder().encode('<container><rootfiles><rootfile full-path="OEBPS/content.opf"/></rootfiles></container>') },
    { path: 'OEBPS/content.opf', bytes: new TextEncoder().encode('<package><manifest><item id="p1" href="text/one.xhtml" media-type="application/xhtml+xml"/><item id="p2" href="text/two.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="p2"/><itemref idref="p1"/></spine></package>') },
    { path: 'OEBPS/text/one.xhtml', bytes: new TextEncoder().encode('<html><body><img src="../images/page%201.jpg"/></body></html>') },
    { path: 'OEBPS/text/two.xhtml', bytes: new TextEncoder().encode('<svg><image xlink:href="../images/page2.svg"/></svg>') },
    { path: 'OEBPS/images/page 1.jpg', bytes: new Uint8Array([1]) },
    { path: 'OEBPS/images/page2.svg', bytes: new TextEncoder().encode('<svg/>') },
  ] as import('./processedComic').ComicFileEntry[];
  const comic = readEpubComic(entries);
  assert.deepEqual([...comic.images.values()].map((bytes) => bytes[0]), [1]);
});

test('root-level OPF and HTML pages work, preserve repeated spine references, and skip SVG assets', () => {
  const entries = [
    { path: 'META-INF/container.xml', bytes: new TextEncoder().encode('<container><rootfile full-path="book.opf"/></container>') },
    { path: 'book.opf', bytes: new TextEncoder().encode('<package><manifest><item id="one" href="one.html" media-type="text/html"/><item id="two" href="two.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="one"/><itemref idref="two"/><itemref idref="one"/></spine></package>') },
    { path: 'one.html', bytes: new TextEncoder().encode('<img src="page.jpg"/>') },
    { path: 'two.xhtml', bytes: new TextEncoder().encode('<svg:image xlink:href="vector.svg"/><img src="page.jpg"/>') },
    { path: 'page.jpg', bytes: new Uint8Array([7]) },
    { path: 'vector.svg', bytes: new TextEncoder().encode('<svg/>') },
  ] as import('./processedComic').ComicFileEntry[];
  const comic = readEpubComic(entries);
  assert.deepEqual([...comic.images.values()].map((bytes) => bytes[0]), [7, 7, 7]);
});

test('text-only EPUB explains that it has no supported comic images', () => {
  const entries = [
    { path: 'META-INF/container.xml', bytes: new TextEncoder().encode('<rootfile full-path="book.opf"/>') },
    { path: 'book.opf', bytes: new TextEncoder().encode('<manifest><item id="p" href="page.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="p"/></spine>') },
    { path: 'page.xhtml', bytes: new TextEncoder().encode('<html><p>Text only</p></html>') },
  ] as import('./processedComic').ComicFileEntry[];
  assert.throws(() => readEpubComic(entries), /text pages but no supported page images/);
});

test('process.py writes the version this reader supports', () => {
  const source = fs.readFileSync('pipeline/process.py', 'utf8');
  assert.equal(Number(/^FORMAT_VERSION = (\d+)$/m.exec(source)?.[1]), PROCESSED_FORMAT_VERSION);
  execFileSync('python3', ['-c', 'import ast,sys; ast.parse(open(sys.argv[1]).read())', 'pipeline/process.py']);
});

const line = { speaker_id: 'A', spaced_kana: 'ねこ だ', original_jp: '猫だ' };
const BAD_LINES = [
  { ...line, tokens: [null] },
  { ...line, tokens: [{}] },
  { ...line, tokens: 'ねこ' },
  { ...line, romaji: 5 },
  { ...line, translation_en: { en: 'cat' } },
  { ...line, speaker_id: ['A'] },
  { ...line, bbox: [1, 2, 3] },
  { ...line, bbox: { x: 1 } },
];

test('lines and panels with fields of the wrong type are refused, missing ones are fine', async () => {
  const withPanel = (panel: object) => read(files({ panels: [{ image_url: 'panel_001.webp', dialogues: [line], ...panel }] }));
  for (const bad of BAD_LINES) {
    await assert.rejects(withPanel({ dialogues: [line, bad] }), /damaged text/, JSON.stringify(bad));
  }
  for (const bad of [{ page_number: '1' }, { panel_bbox: [0, 0] }, { alt: {} }, { panel_id: 7 }]) {
    await assert.rejects(withPanel(bad), /is damaged/, JSON.stringify(bad));
  }
  const sound = { ...line, tokens: [{ surface: '猫', kana: 'ねこ' }, { surface: 'だ', kana: 'だ', gloss: null }], bbox: null, romaji: null };
  assert.equal((await withPanel({ dialogues: [sound], page_number: 1 })).chapters[0].panels[0].dialogues.length, 1);
});

test('a damaged chapter that is already stored opens without its damaged parts', () => {
  const stored = { ...chapter(1), title: null, panels: [null, 'x', { image_url: '/a.webp', alt: 4, dialogues: [null, ...BAD_LINES] }, { image_url: '/b.webp' }] };
  const opened = normalizeChapterData(stored as never);
  assert.deepEqual([opened.title, opened.panels.length], ['Chapter 1', 2]);
  assert.equal(opened.panels[0].dialogues.length, BAD_LINES.length);
  for (const d of opened.panels[0].dialogues) {
    assert.deepEqual(resolveDialogueTokens(d).map((t) => t.kana), ['ねこ', 'だ']);
    assert.equal(lineTranslation(d, 'en'), '');
    assert.equal(typeof d.speaker_id, 'string');
  }
});
