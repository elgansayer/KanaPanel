import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import type { ChapterData } from '../types/reader';
import { resolveApiUrl } from '../utils/profileStorage';
import { mokuroToProcessedComic } from '../utils/mokuro';
import { validateChapterJson } from '../utils/readerState';
import {
  buildPlainChapter,
  buildSeriesEntry,
  comicFolder,
  comicSlug,
  folderFor,
  imagesBeside,
  mergeChapterIntoManifest,
  nextChapterNumber,
  relinkTitle,
  rewritePanelImages,
  sortPages,
} from './comicImport';
import { resolveMediaUrl, setDeviceBase, setImageServer } from './devicePaths';
import capacitorConfig from '../../capacitor.config';
import { findFreeComicSlug, findProfileComics, moveProfileComics, readManifest, withFoundComics, writeManifest, type ComicFiles } from './profileComics';
import { replacementIdentification, replaceChapterWith, saveChapterWith, saveImportedChaptersWith, saveProcessedComicWith } from './comicStore';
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
  assert.equal(chapter.panels[0].panel_id, 'chapter_0002_p001');
  assert.equal(chapter.panels[1].panel_id, 'chapter_0002_p002');

  // Another device and profile folder: same chapter, same pages, different image addresses.
  const otherDevice = buildPlainChapter(
    { ...meta, slug: 'other-comic', title: 'Other Comic', author: 'Someone' },
    ['/data/other-device/reimport-a', '/data/other-device/reimport-b']
  );
  assert.equal(otherDevice.chapter_id, chapter.chapter_id);
  assert.deepEqual(
    otherDevice.panels.map((p) => p.panel_id),
    chapter.panels.map((p) => p.panel_id),
    'device and profile do not change page identities'
  );
  assert.notDeepEqual(otherDevice.panels.map((p) => p.image_url), chapter.panels.map((p) => p.image_url));

  // Unsorted page names take the same order as sorted names.
  const sortedUrls = sortPages([{ name: 'p2.png', url: '/device/p2' }, { name: 'p10.png', url: '/device/p10' }]).map((f) => f.url);
  const unsortedUrls = sortPages([{ name: 'p10.png', url: '/device/p10' }, { name: 'p2.png', url: '/device/p2' }]).map((f) => f.url);
  assert.deepEqual(sortedUrls, ['/device/p2', '/device/p10']);
  assert.deepEqual(unsortedUrls, sortedUrls);
  assert.deepEqual(
    buildPlainChapter(meta, unsortedUrls).panels.map((p) => p.panel_id),
    buildPlainChapter(meta, sortedUrls).panels.map((p) => p.panel_id),
    'page names sort to the same identity order before building'
  );
  assert.deepEqual(
    buildPlainChapter(meta, unsortedUrls).panels.map((p) => p.image_url),
    buildPlainChapter(meta, sortedUrls).panels.map((p) => p.image_url)
  );

  // A different chapter number has different chapter and panel identities.
  const nextChapter = buildPlainChapter({ ...meta, chapterNumber: 3 }, ['/device/a', '/device/b']);
  assert.notEqual(nextChapter.chapter_id, chapter.chapter_id);
  assert.notDeepEqual(
    nextChapter.panels.map((p) => p.panel_id),
    chapter.panels.map((p) => p.panel_id)
  );
  assert.equal(nextChapter.chapter_id, 'chapter_0003');
  assert.equal(nextChapter.panels[0].panel_id, 'chapter_0003_p001');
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

test('the original page follows its crop when images are saved or the comic moves', () => {
  const chapter = buildPlainChapter(meta, ['/data/crop.webp']);
  chapter.panels[0].source_page_url = '/data/full.webp';
  chapter.panels[0].is_panel_cut = true;
  const local = rewritePanelImages(chapter, new Map([
    ['/data/crop.webp', '/device/guest/comic/crop.webp'],
    ['/data/full.webp', '/device/guest/comic/full.webp'],
  ]));
  assert.equal(local.panels[0].source_page_url, '/device/guest/comic/full.webp');
  const moved = imagesBeside('/device/account/comic/data.json', local);
  assert.equal(moved.panels[0].image_url, '/device/account/comic/crop.webp');
  assert.equal(moved.panels[0].source_page_url, '/device/account/comic/full.webp');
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

test('relinking keeps the imported title after a details rename', () => {
  const oldMeta = { slug: 'old-name', title: 'Old name', author: '', chapterNumber: 1 };
  const manifest = mergeChapterIntoManifest(null, oldMeta, buildPlainChapter(oldMeta, ['/device/p.png']), '/device/p.json');
  const renamedSeries = { ...buildSeriesEntry('guest', oldMeta, manifest), english_title: 'New name' };
  assert.equal(relinkTitle(manifest, renamedSeries), 'Old name');
  assert.equal(relinkTitle(null, renamedSeries), 'New name');
  assert.equal(relinkTitle(undefined, renamedSeries), 'New name');
});

test('relinking a renamed comic lands in its existing folder', () => {
  const oldMeta = { slug: 'old-name', title: 'Old name', author: '', chapterNumber: 1 };
  const manifest = mergeChapterIntoManifest(null, oldMeta, buildPlainChapter(oldMeta, ['/device/p.png']), '/device/p.json');
  const renamedSeries = { ...buildSeriesEntry('guest', oldMeta, manifest), english_title: 'New name' };
  const manifests = new Map([[oldMeta.slug, manifest]]);
  assert.equal(folderFor(manifests, relinkTitle(manifest, renamedSeries)), oldMeta.slug);
  assert.notEqual(folderFor(manifests, renamedSeries.english_title), oldMeta.slug);
});

test('saving 200 new titles checks only the target folder for each import', async () => {
  const folders = new Set(Array.from({ length: 3000 }, (_, index) => `guest/legacy-${index}`));
  const occupied = new Set<string>();
  let checks = 0;
  const disk = { async exists(folder: string) { checks++; return folders.has(folder); } };
  for (let index = 0; index < 200; index++) {
    const titleSlug = `new-comic-${index}`;
    const slug = await findFreeComicSlug(disk, 'guest', titleSlug, occupied);
    assert.equal(slug, titleSlug);
    folders.add(`guest/${slug}`);
    occupied.add(slug);
  }
  assert.equal(checks, 200);
});

test('import folder selection preserves occupied paths and can reuse a deleted path', async () => {
  // Neither of these old folders has a currently readable manifest.
  const folders = new Set(['guest/my-comic', 'guest/my-comic-3', 'account/my-comic-4']);
  const checked: string[] = [];
  const disk = { async exists(folder: string) { checked.push(folder); return folders.has(folder); } };
  const occupied = new Set(['my-comic-2']); // Account item without an on-device folder.
  assert.equal(await findFreeComicSlug(disk, 'guest', 'my-comic', occupied), 'my-comic-4');
  assert.deepEqual(checked, ['guest/my-comic', 'guest/my-comic-3', 'guest/my-comic-4']);
  folders.delete('guest/my-comic');
  assert.equal(await findFreeComicSlug(disk, 'guest', 'my-comic', occupied), 'my-comic');
});

test('import folder selection propagates storage errors and cancellation', async () => {
  await assert.rejects(findFreeComicSlug({
    async exists() { throw new Error('Storage is unreadable'); },
  }, 'guest', 'my-comic', new Set()), /Storage is unreadable/);
  const controller = new AbortController();
  await assert.rejects(findFreeComicSlug({
    async exists() {
      controller.abort(new Error('Cancelled'));
      return false;
    },
  }, 'guest', 'my-comic', new Set(), controller.signal), /Cancelled/);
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

test('a failed processed import leaves the existing manifest and chapters intact', async () => {
  const disk = new MemoryFiles();
  await disk.addChapter('guest', 'kite', 'Kite', 1, 'old picture');
  const existing = await readManifest(disk, 'guest/kite');
  const meta = { slug: 'kite', title: 'Kite', author: 'Ann', chapterNumber: 2 };
  const chapters = [buildPlainChapter(meta, ['new.png']), buildPlainChapter({ ...meta, chapterNumber: 3 }, ['later.png'])];
  const comic = { chapters, images: new Map([['new.png', Uint8Array.of(1)], ['later.png', Uint8Array.of(2)]]) };
  let writes = 0;
  const save = async (folder: string, name: string, blob: Blob) => {
    if (++writes === 2) throw new Error('Injected image write failure');
    const path = `${folder}/${name}`;
    await disk.write(path, await blob.text());
    return '/device/' + path;
  };
  await assert.rejects(saveProcessedComicWith(disk, save, 'guest', meta, comic), /Injected image write failure/);
  assert.deepEqual(await readManifest(disk, 'guest/kite'), existing);
  assert.equal(await disk.read('guest/kite/chapter_0001/page_001.png'), 'old picture');
  assert.equal([...disk.files.keys()].some((name) => name.includes('/import-')), false);
  const successful = await saveProcessedComicWith(disk, save, 'guest', meta, comic);
  assert.equal(successful.manifest.chapters.length, 3);
  await moveProfileComics(disk, 'guest', 'owner');
  const moved = (await readManifest(disk, 'owner/kite'))!;
  assert.deepEqual(moved.chapters.map(({ chapter_number }) => chapter_number), [1, 2, 3]);
  for (const { data_url } of moved.chapters) assert.equal(await disk.exists(data_url.slice('/device/'.length)), true, data_url);
});

test('replacement preserves existing manual title, author, series and explicitly cleared values', async () => {
  const disk = new MemoryFiles();
  await disk.addChapter('guest', 'kite', 'Kite', 1, 'old picture');
  const previous = (await readManifest(disk, 'guest/kite'))!;
  previous.identification = { metadata: { title: 'Editor title', author: 'Editor author', series: 'Editor series' }, manual: ['title', 'author', 'series', 'publisher'] };
  const incoming = {
    metadata: { title: 'File title', author: 'File author', series: 'File series', publisher: 'File publisher', chapter: '1' },
    manual: ['title', 'author', 'series', 'publisher'] as const,
    fingerprint: 'sha256:' + 'a'.repeat(64),
  };
  const result = replacementIdentification(previous, { ...incoming, manual: [...incoming.manual] });
  assert.deepEqual(result?.metadata, { title: 'Editor title', author: 'Editor author', series: 'Editor series', chapter: '1' });
  assert.equal(result?.fingerprint, incoming.fingerprint);
  const legacy = replacementIdentification({ ...previous, identification: undefined }, { ...incoming, manual: [...incoming.manual] });
  assert.equal(legacy?.metadata.title, undefined);
  assert.equal(legacy?.metadata.author, undefined);
});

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


const mokuroFixture = {
  version: '0.2.0',
  title: 'テスト漫画',
  title_uuid: '34254370-89cd-4881-bce2-083f09837583',
  volume: '第1巻',
  volume_uuid: 'e210bcec-f499-4782-856a-aa6c25052e28',
  pages: [
    {
      img_path: 'z_last.jpg',
      img_width: 600,
      img_height: 849,
      blocks: [
        { box: [100, 100, 300, 200], vertical: true, lines: ['こんにちは', '世界'] },
        { box: [50, 400, 250, 500], vertical: false, lines: ['カタカナ'] },
      ],
    },
    {
      img_path: 'a_first.jpg',
      img_width: 1600,
      img_height: 1000,
      blocks: [{ box: [1000, 200, 1500, 800], vertical: true, lines: ['右のページ'] }],
    },
  ],
};

const mokuroEntries = [
  { path: 'a_first.jpg', bytes: new Uint8Array([1]) },
  { path: 'z_last.jpg', bytes: new Uint8Array([2]) },
];

test('a saved Mokuro chapter has one panel per page, positioned boxes and no conversion request', async (t) => {
  const calls: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: unknown) => {
    calls.push(String(url));
    throw new Error('No network call is expected during a local Mokuro import.');
  });
  const disk = new MemoryFiles();
  const { comic } = mokuroToProcessedComic(mokuroFixture, mokuroEntries, { chapterNumber: 1, title: 'テスト漫画' });
  const local = new Map<string, string>();
  for (const path of new Set(comic.chapters[0].panels.map((p) => p.image_url))) {
    local.set(path, `/device/guest/mokuro/chapter_0001/page_${String(local.size + 1).padStart(3, '0')}.${path.split('.').pop()}`);
  }
  const chapter = rewritePanelImages(comic.chapters[0], local);
  await saveChapterWith(disk, 'guest', { slug: 'mokuro', title: 'テスト漫画', author: '', chapterNumber: 1 }, chapter);

  const stored = JSON.parse(await disk.read('guest/mokuro/chapter_0001/data.json')) as ChapterData;
  assert.equal(stored.panels.length, 2);
  assert.deepEqual(stored.panels.map((p) => p.page_number), [1, 2]);
  assert.deepEqual(stored.panels[0].dialogues.map((d) => d.bbox), [[118, 167, 236, 500], [471, 83, 589, 417]]);
  assert.equal(stored.panels[0].dialogues[0].vertical, true);
  assert.deepEqual(stored.panels[1].dialogues[0].bbox, [200, 625, 800, 938]);
  assert.equal(calls.filter((url) => /\/api\/upload\/cloud-ocr/.test(url)).length, 0);
  const found = await findProfileComics(disk, 'guest');
  assert.deepEqual(found.series.map((s) => s.series_slug), ['mokuro']);

  // Saving a changed chapter over the old copy leaves the library readable.
  const edited = { ...stored, panels: stored.panels.map((p, i) => (i === 0 ? { ...p, dialogues: p.dialogues.slice(0, 1) } : p)) };
  await replaceChapterWith(disk, edited, '/device/guest/mokuro/chapter_0001/data.json');
  assert.deepEqual((JSON.parse(await disk.read('guest/mokuro/chapter_0001/data.json')) as ChapterData).panels[0].dialogues.length, 1);
  assert.deepEqual((await findProfileComics(disk, 'guest')).series.map((s) => s.series_slug), ['mokuro']);
});

test('a Mokuro volume with a missing page fails before writing anything', async () => {
  const disk = new MemoryFiles();
  await disk.addChapter('guest', 'kept', 'Kept', 1, 'existing');
  const before = JSON.stringify([...disk.files.entries()]);
  const beforeList = JSON.stringify((await findProfileComics(disk, 'guest')).series.map((s) => s.series_slug));
  assert.throws(
    () => mokuroToProcessedComic(mokuroFixture, [mokuroEntries[0]]),
    /cannot be imported/
  );
  assert.equal(JSON.stringify([...disk.files.entries()]), before);
  assert.equal(JSON.stringify((await findProfileComics(disk, 'guest')).series.map((s) => s.series_slug)), beforeList);
  assert.deepEqual(beforeList, '["kept"]');
});

const importFixture = (chapterNumber: number, name: string, problem?: Error) => ({
  chapterId: `chapter_${String(chapterNumber).padStart(4, '0')}`,
  async prepare(writePage: (filename: string, image: Blob) => Promise<string>) {
    const image = await writePage('page_001.jpg', new Blob([name]));
    if (problem) throw problem;
    return buildPlainChapter({ ...meta, chapterNumber }, [image]);
  },
});

test('local replacements leave the previous comic intact when preparing any chapter fails', async () => {
  const disk = new MemoryFiles();
  await disk.addChapter('guest', meta.slug, meta.title, 1, 'original');
  const original = [...disk.files].map(([file, value]) => [file, value.text]).sort();
  await assert.rejects(saveImportedChaptersWith(
    disk,
    async (folder, name, image) => disk.write(`${folder}/${name}`, await image.text()),
    'guest',
    meta,
    [importFixture(1, 'replacement'), importFixture(2, 'incomplete', new Error('Missing next page'))],
  ), /Missing next page/);
  assert.deepEqual([...disk.files].map(([file, value]) => [file, value.text]).sort(), original);
});

test('local replacements restore old files if publishing the manifest fails and can retry', async (t) => {
  const disk = new MemoryFiles();
  await disk.addChapter('guest', meta.slug, meta.title, 1, 'original');
  const oldManifest = await disk.read(`guest/${meta.slug}/manifest.json`);
  const oldChapter = await disk.read(`guest/${meta.slug}/chapter_0001/data.json`);
  const move = disk.move.bind(disk);
  let failOnce = true;
  t.mock.method(disk, 'move', async (from: string, to: string) => {
    if (failOnce && to.endsWith('/manifest.json')) {
      failOnce = false;
      await disk.write(to, 'interrupted write');
      throw new Error('Could not publish the manifest');
    }
    await move(from, to);
  });
  const save = () => saveImportedChaptersWith(
    disk,
    async (folder, name, image) => disk.write(`${folder}/${name}`, await image.text()),
    'guest',
    meta,
    [importFixture(1, 'replacement'), importFixture(2, 'added')],
  );
  await assert.rejects(save(), /Could not publish the manifest/);
  assert.equal(await disk.read(`guest/${meta.slug}/manifest.json`), oldManifest);
  assert.equal(await disk.read(`guest/${meta.slug}/chapter_0001/data.json`), oldChapter);
  assert.equal(await disk.read(`guest/${meta.slug}/chapter_0001/page_001.png`), 'original');
  assert.equal(await disk.exists(`guest/${meta.slug}/chapter_0002`), false);
  const saved = await save();
  assert.deepEqual(saved.addedChapterIds, ['chapter_0001', 'chapter_0002']);
  assert.equal(saved.manifest.cover_image_url, `/device/guest/${meta.slug}/chapter_0001/page_001.jpg`);
  assert.equal(await disk.read(`guest/${meta.slug}/chapter_0001/page_001.jpg`), 'replacement');
  assert.equal(await disk.read(`guest/${meta.slug}/chapter_0002/page_001.jpg`), 'added');
  assert.equal([...disk.files.keys()].some((file) => file.includes('/.import-')), false);
});

test('local replacement stops before staging if the previous manifest cannot be read', async (t) => {
  const disk = new MemoryFiles();
  await disk.addChapter('guest', meta.slug, meta.title, 1, 'original');
  const original = [...disk.files];
  const read = disk.read.bind(disk);
  t.mock.method(disk, 'read', async (file: string) => {
    if (file.endsWith('/manifest.json')) throw new Error('Storage is unreadable');
    return read(file);
  });
  await assert.rejects(saveImportedChaptersWith(
    disk,
    async () => assert.fail('No pages should be staged'),
    'guest',
    meta,
    [importFixture(1, 'replacement')],
  ), /Storage is unreadable/);
  assert.deepEqual([...disk.files], original);
});

test('closing the app during an import recovers a complete native comic on restart', async () => {
  let interruptedLive = 0;
  let committed = 0;
  const folder = 'guest/' + meta.slug;
  const inspect = async (disk: MemoryFiles, profile: string) => {
    const found = await findProfileComics(disk, profile);
    assert.deepEqual(found.unreadable, []);
    const manifest = found.manifests.get(meta.slug);
    assert.ok(manifest);
    const pages = [];
    for (const chapter of manifest.chapters) {
      const data = JSON.parse(await disk.read(chapter.data_url.slice('/device/'.length)));
      const { image_url } = imagesBeside(chapter.data_url, data).panels[0];
      assert.ok(await disk.exists(image_url.slice('/device/'.length)));
      pages.push(await disk.read(image_url.slice('/device/'.length)));
    }
    assert.ok(await disk.exists(manifest.cover_image_url!.slice('/device/'.length)));
    assert.ok(![...disk.files.keys()].some((file) => file.includes('/.import-')));
    return pages;
  };

  const quiet = console.error;
  console.error = () => {};
  try {
    for (let stopAfter = 0; stopAfter < 24; stopAfter += 1) {
      const disk = new MemoryFiles();
      await disk.addChapter('guest', meta.slug, meta.title, 1, 'old');
      disk.stopAfter = stopAfter;
      await saveImportedChaptersWith(
        disk, async (dir, name, image) => disk.write(dir + '/' + name, await image.text()),
        'guest', meta, [importFixture(1, 'new'), importFixture(2, 'extra')],
      ).catch(() => {});

      const hadMissingChapter = !(await disk.exists(folder + '/chapter_0001'));
      const restarted = new MemoryFiles();
      restarted.files = new Map(disk.files);
      if (hadMissingChapter) {
        interruptedLive++;
        const migrated = new MemoryFiles();
        migrated.files = new Map(disk.files);
        await moveProfileComics(migrated, 'guest', 'uid');
        assert.deepEqual(await inspect(migrated, 'uid'), ['old']);
        assert.equal(await migrated.exists('guest'), false);
        restarted.stopAfter = 1;
        await findProfileComics(restarted, 'guest');
        restarted.stopAfter = Infinity;
      }
      const pages = await inspect(restarted, 'guest');
      if (pages[0] === 'new') {
        committed++;
        assert.deepEqual(pages, ['new', 'extra'], 'stopped after ' + stopAfter);
      } else {
        assert.deepEqual(pages, ['old'], 'stopped after ' + stopAfter);
      }
    }
  } finally {
    console.error = quiet;
  }
  assert.ok(interruptedLive > 0, 'the test interrupted a swap while its original chapter was in backup');
  assert.ok(committed > 0, 'the test also reached committed imports');
});

test('a simultaneous device library read leaves a live import transaction alone', async (runner) => {
  const disk = new MemoryFiles();
  const folder = 'guest/' + meta.slug;
  await disk.addChapter('guest', meta.slug, meta.title, 1, 'original');
  const move = disk.move.bind(disk);
  let movedOriginal!: () => void;
  let finishImport!: () => void;
  const paused = new Promise<void>((resolve) => { movedOriginal = resolve; });
  const finish = new Promise<void>((resolve) => { finishImport = resolve; });
  runner.mock.method(disk, 'move', async (from: string, to: string) => {
    await move(from, to);
    if (from === folder + '/chapter_0001') {
      movedOriginal();
      await finish;
    }
  });
  const importing = saveImportedChaptersWith(
    disk, async (dir, name, image) => disk.write(dir + '/' + name, await image.text()),
    'guest', meta, [importFixture(1, 'replacement')],
  );
  try {
    await paused;
    assert.deepEqual((await findProfileComics(disk, 'guest')).unreadable, [meta.slug]);
    assert.equal(await disk.exists(folder + '/chapter_0001'), false);
  } finally {
    finishImport();
  }
  await importing;
  assert.equal(await disk.read(folder + '/chapter_0001/page_001.jpg'), 'replacement');
  assert.deepEqual((await findProfileComics(disk, 'guest')).unreadable, []);
});
