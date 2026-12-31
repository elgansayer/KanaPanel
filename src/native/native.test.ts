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
  comicSlug,
  imagesBeside,
  mergeChapterIntoManifest,
  nextChapterNumber,
  rewritePanelImages,
  sortPages,
} from './comicImport';
import { resolveMediaUrl, setDeviceBase, setImageServer } from './devicePaths';
import capacitorConfig from '../../capacitor.config';
import { findProfileComics, moveProfileComics, withFoundComics, writeManifest, type ComicFiles } from './profileComics';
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
  assert.equal(resolveApiUrl('/gallery/a/manifest.json'), '/gallery/a/manifest.json', 'free comics are in the app itself');
  assert.equal(resolveMediaUrl('/device/guest/p.png').includes('session'), false);
  setImageServer(null);
  assert.equal(resolveMediaUrl('/data/x/p.webp'), '/data/x/p.webp');
});

test('comic folders cannot leave the profile folder', () => {
  assert.equal(comicFolder('../x', 'a/b'), '___x/a_b');
});

test('different Japanese titles never share a folder, and the same title always has the same one', () => {
  const titles = ['鬼滅の刃 10', '進撃の巨人 10', '鬼滅の刃', '進撃の巨人', '10', 'Pokémon', 'C', 'C++'];
  const slugs = titles.map(comicSlug);
  assert.equal(new Set(slugs).size, titles.length, slugs.join(' '));
  for (const slug of slugs) assert.match(slug, /^[a-z0-9][a-z0-9-]{0,47}$/);
  assert.deepEqual(titles.map(comicSlug), slugs);
  assert.equal(comicSlug(' 鬼滅の刃　１０ '), comicSlug('鬼滅の刃 10'));
  // Comics that are already on phones keep their folder
  assert.equal(comicSlug('My Comic!'), 'my-comic');
  assert.equal(comicSlug(slugs[0]), slugs[0]);
});

test('pages sort naturally and make a readable chapter', () => {
  const names = sortPages([{ name: 'p10.png' }, { name: 'p2.png' }]).map((f) => f.name);
  assert.deepEqual(names, ['p2.png', 'p10.png']);
  const chapter = buildPlainChapter(meta, ['/device/a', '/device/b']);
  assert.equal(chapter.chapter_id, 'chapter_0002');
  assert.deepEqual(chapter.panels.map((p) => p.page_number), [1, 2]);
  assert.deepEqual(
    buildPlainChapter(meta, ['/device/reimport-a', '/device/reimport-b']).panels.map((p) => p.panel_id),
    chapter.panels.map((p) => p.panel_id),
    'the same chapter number and sorted page order keep page identities across reimports and devices'
  );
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
  assert.equal(entry.language, 'und', 'nobody read the words of plain pictures');
  const plain = buildPlainChapter(meta, ['/device/x']);
  const thai = { ...plain, panels: plain.panels.map((p) => ({ ...p, dialogues: [{ speaker_id: 'A', original_jp: 'แมว', spaced_kana: 'แมว', romaji: '', translation_en: '', lang: 'th' }] })) };
  assert.equal(buildSeriesEntry('guest', meta, mergeChapterIntoManifest(again, meta, thai, '/device/x/data.json')).language, 'th');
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

test('only KanaPanel’s own comics ship with the website and the app', () => {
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

test('the next free chapter number is offered', () => {
  assert.equal(nextChapterNumber([]), 1);
  assert.equal(nextChapterNumber([{ chapter_number: 3 }, { chapter_number: 1.5 }]), 4);
});

/** Files in memory. After `stopAfter` changes every action fails, as if the app was closed. */
class MemoryFiles implements ComicFiles {
  files = new Map<string, { text: string; modified: number }>();
  clock = 0;
  stopAfter = Infinity;
  private change(): void {
    if (this.stopAfter <= 0) throw new Error('The app was closed.');
    this.stopAfter -= 1;
  }
  private under = (folder: string) => [...this.files.keys()].filter((p) => p.startsWith(`${folder}/`));
  async exists(p: string) {
    return this.files.has(p) || this.under(p).length > 0;
  }
  async list(folder: string) {
    const names = new Set(this.under(folder).map((p) => p.slice(folder.length + 1).split('/')[0]));
    return [...names].map((name) => {
      const file = this.files.get(`${folder}/${name}`);
      return { name, isFolder: !file, modified: file?.modified ?? 0 };
    });
  }
  async read(p: string) {
    return this.files.get(p)!.text;
  }
  async write(p: string, text: string) {
    this.files.set(p, { text: this.stopAfter <= 0 ? text.slice(0, 9) : text, modified: ++this.clock });
    this.change();
  }
  async makeFolder() {}
  async move(from: string, to: string) {
    this.change();
    for (const p of this.files.has(from) ? [from] : this.under(from)) {
      this.files.set(to + p.slice(from.length), this.files.get(p)!);
      this.files.delete(p);
    }
  }
  async removeFolder(folder: string) {
    this.change();
    for (const p of this.under(folder)) this.files.delete(p);
  }
  async addChapter(profile: string, slug: string, title: string, number: number, content: string) {
    const folder = `${profile}/${slug}`;
    const m = { slug, title, author: 'Ann', chapterNumber: number };
    const chapter = buildPlainChapter(m, [`/device/${folder}/chapter_000${number}/page_001.png`]);
    await this.write(`${folder}/${chapter.chapter_id}/data.json`, JSON.stringify(chapter));
    await this.write(`${folder}/${chapter.chapter_id}/page_001.png`, content);
    const old = this.files.get(`${folder}/manifest.json`);
    const manifest = mergeChapterIntoManifest(
      old ? JSON.parse(old.text) : null, m, chapter, `/device/${folder}/${chapter.chapter_id}/data.json`
    );
    await writeManifest(this, folder, manifest);
  }
}

test('signing in moves the comics into the account, even if the app is closed at any moment', async () => {
  let steps = 0;
  for (let stopAfter = 0; stopAfter < 40; stopAfter += 1) {
    const disk = new MemoryFiles();
    await disk.addChapter('uid', 'both', 'Both', 1, 'older');
    await disk.addChapter('guest', 'both', 'Both', 1, 'newer');
    await disk.addChapter('guest', 'both', 'Both', 2, 'guest 2');
    await disk.addChapter('uid', 'both', 'Both', 3, 'account 3');
    await disk.addChapter('guest', 'only', 'Only', 1, 'only');
    await disk.addChapter('guest', '10', '鬼滅の刃 10', 1, 'demon');
    await disk.addChapter('uid', '10', '進撃の巨人 10', 1, 'titan');
    await disk.write('guest/half/chapter_0001/page_001.png', 'x');

    disk.stopAfter = stopAfter;
    const quiet = console.error;
    console.error = () => {};
    await moveProfileComics(disk, 'guest', 'uid').catch(() => []);
    if (disk.stopAfter > 0) steps ||= stopAfter;
    disk.stopAfter = Infinity;
    await moveProfileComics(disk, 'guest', 'uid');
    console.error = quiet;

    assert.equal(await disk.exists('guest'), false, `stopped after ${stopAfter}`);
    const { series, manifests } = await findProfileComics(disk, 'uid');
    const pages: Record<string, string[]> = {};
    for (const entry of series) {
      pages[entry.english_title] = [];
      assert.equal(entry.original_author, 'Ann');
      const cover = entry.cover_image_url.slice('/device/'.length);
      assert.ok(disk.files.has(cover), `${stopAfter}: ${cover}`);
      for (const c of manifests.get(entry.series_slug)!.chapters) {
        const stored = JSON.parse(await disk.read(c.data_url.slice('/device/'.length)));
        const { image_url: image } = imagesBeside(c.data_url, stored).panels[0];
        pages[entry.english_title].push(await disk.read(image.slice('/device/'.length)));
      }
    }
    assert.deepEqual(
      pages,
      { Both: ['newer', 'guest 2', 'account 3'], Only: ['only'], '鬼滅の刃 10': ['demon'], '進撃の巨人 10': ['titan'] },
      `stopped after ${stopAfter}`
    );
  }
  assert.ok(steps > 10, 'the test must reach the end of the move');
});

test('the list of comics is made from the folders, and unfinished imports are removed', async () => {
  const disk = new MemoryFiles();
  await disk.addChapter('uid', 'kept', 'Kept', 1, 'a');
  await disk.addChapter('uid', 'lost', 'Lost from the list', 1, 'b');
  await disk.write('uid/half/chapter_0001/page_001.png', 'x');
  await disk.write('uid/broken/manifest.json', '{"chap');
  const entry = (slug: string, url: string) =>
    ({ ...buildSeriesEntry('uid', { ...meta, slug, title: slug, author: 'Old' }, { series_title: slug, chapters: [] }), manifest_url: url });
  const saved = [
    entry('web', '/data/web/manifest.json'),
    entry('gone', '/device/uid/gone/manifest.json'),
    entry('broken', '/device/uid/broken/manifest.json'),
    entry('kept', '/device/uid/kept/manifest.json'),
  ];
  const list = withFoundComics(saved, await findProfileComics(disk, 'uid'));
  assert.deepEqual(list.map((s) => s.series_slug), ['web', 'broken', 'kept', 'lost']);
  assert.equal(list[2].chapter_count, 1);
  assert.equal(await disk.exists('uid/half'), false);
  assert.equal(await disk.exists('uid/broken'), true);
});
