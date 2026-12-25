import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import test from 'node:test';
import { strToU8, zipSync } from 'fflate';
import { formatVersionError, PROCESSED_FORMAT_VERSION, readProcessedComic, unzipComic } from './processedComic';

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

test('process.py writes the version this reader supports', () => {
  const source = fs.readFileSync('pipeline/process.py', 'utf8');
  assert.equal(Number(/^FORMAT_VERSION = (\d+)$/m.exec(source)?.[1]), PROCESSED_FORMAT_VERSION);
  execFileSync('python3', ['-c', 'import ast,sys; ast.parse(open(sys.argv[1]).read())', 'pipeline/process.py']);
});
