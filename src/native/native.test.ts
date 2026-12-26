import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import type { ChapterData } from '../types/reader';
import { resolveApiUrl } from '../utils/profileStorage';
import { validateChapterJson } from '../utils/readerState';
import {
  buildPlainChapter,
  buildSeriesEntry,
  comicFolder,
  mergeChapterIntoManifest,
  rewritePanelImages,
  sortPages,
} from './comicImport';
import { resolveMediaUrl, setDeviceBase, setImageServer } from './devicePaths';
import capacitorConfig from '../../capacitor.config';
import { buildAiReportMailto } from './storeBuild';

const meta = { slug: 'my-comic', title: 'My Comic', author: '', chapterNumber: 2 };
const API = 'https://api.example.com';

test('app files never go to the backend; device files follow the current folder', () => {
  setDeviceBase('https://localhost/_capacitor_file_/files/comics/');
  assert.equal(
    resolveApiUrl('/device/guest/a/manifest.json', API),
    'https://localhost/_capacitor_file_/files/comics/guest/a/manifest.json'
  );
  assert.equal(resolveMediaUrl('/device/guest/a/p.png'), 'https://localhost/_capacitor_file_/files/comics/guest/a/p.png');
  assert.equal(resolveMediaUrl('/device/../../secret'), '');
  assert.equal(resolveApiUrl('/api/tts/speak', API), `${API}/api/tts/speak`);
  assert.equal(resolveMediaUrl('/data/uploads/x.webp'), '/data/uploads/x.webp');
});

test('images in the account carry the token, and only to our server', () => {
  setImageServer({ base: API, token: 'a.1.b' });
  assert.equal(resolveMediaUrl('/data/x/p.webp'), `${API}/data/x/p.webp?session=a.1.b`);
  assert.equal(resolveMediaUrl('/api/gigaviewer/page?src=y'), `${API}/api/gigaviewer/page?src=y&session=a.1.b`);
  assert.equal(resolveMediaUrl('https://example.com/p.webp'), 'https://example.com/p.webp');
  assert.equal(resolveMediaUrl('/device/guest/p.png').includes('session'), false);
  setImageServer(null);
  assert.equal(resolveMediaUrl('/data/x/p.webp'), '/data/x/p.webp');
});

test('comic folders cannot leave the profile folder', () => {
  assert.equal(comicFolder('../x', 'a/b'), '___x/a_b');
});

test('pages sort naturally and make a readable chapter', () => {
  const names = sortPages([{ name: 'p10.png' }, { name: 'p2.png' }]).map((f) => f.name);
  assert.deepEqual(names, ['p2.png', 'p10.png']);
  const chapter = buildPlainChapter(meta, ['/device/a', '/device/b']);
  assert.equal(chapter.chapter_id, 'chapter_0002');
  assert.deepEqual(chapter.panels.map((p) => p.page_number), [1, 2]);
});

test('adding chapters keeps earlier ones, in order, and replaces a repeat', () => {
  const second = mergeChapterIntoManifest(null, meta, buildPlainChapter(meta, ['/device/2']), '/device/2.json');
  const firstMeta = { ...meta, chapterNumber: 1 };
  const both = mergeChapterIntoManifest(second, firstMeta, buildPlainChapter(firstMeta, ['/device/1']), '/device/1.json');
  assert.deepEqual(both.chapters.map((c) => c.chapter_number), [1, 2]);
  assert.equal(both.cover_image_url, '/device/2');
  const again = mergeChapterIntoManifest(both, meta, buildPlainChapter(meta, ['/device/x', '/device/y']), '/device/2.json');
  assert.deepEqual(again.chapters.map((c) => c.panel_count), [1, 2]);
  const entry = buildSeriesEntry('guest', meta, again);
  assert.equal(entry.manifest_url, '/device/guest/my-comic/manifest.json');
});

test('a converted chapter is rejected unless every image was saved', () => {
  const chapter = buildPlainChapter(meta, ['/data/1', '/data/2']);
  assert.throws(() => rewritePanelImages(chapter, new Map([['/data/1', '/device/1']])));
  const ok = rewritePanelImages(chapter, new Map([['/data/1', '/device/1'], ['/data/2', '/device/2']]));
  assert.deepEqual(ok.panels.map((p) => p.image_url), ['/device/1', '/device/2']);
});

test('AI reports carry the reported text', () => {
  const url = new URL(buildAiReportMailto({ kana: 'ねこ & いぬ', original: '猫', translation: 'cat' }));
  assert.equal(url.protocol, 'mailto:');
  assert.match(url.searchParams.get('body') ?? '', /ねこ & いぬ/);
});

test('no comics ship with the website or the app', () => {
  const library = JSON.parse(fs.readFileSync(path.resolve('public/data/processed/library.json'), 'utf8'));
  assert.deepEqual(library, { default_series: '', series: [] });
  assert.deepEqual(fs.readdirSync(path.resolve('public/data/processed')), ['library.json']);
  assert.equal(fs.existsSync(path.resolve('mobile/public')), false);
});

test('phones with an old web view get a page that says what to update', () => {
  const page = fs.readFileSync(path.resolve('src/native', capacitorConfig.server?.errorPath ?? ''), 'utf8');
  assert.match(page, /https:\/\/play\.google\.com\/store\/apps\/details\?id=com\.google\.android\.webview/);
  assert.doesNotMatch(page, /<script|var\(--|@layer/);
});
