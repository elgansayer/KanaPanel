import assert from 'node:assert/strict';
import { test } from 'node:test';
import { strToU8, zipSync } from 'fflate';
import { saveProcessedComicWith } from '../native/comicStore';
import { DEVICE_PREFIX } from '../native/devicePaths';
import type { ComicFiles } from '../native/profileComics';
import { withPreparedComicImport } from './prepareComicImport';
import { readProcessedComicImage } from './processedComic';

class ReadCounter extends File {
  sizeRequested = 0;
  override slice(start?: number, end?: number, contentType?: string) {
    const part = super.slice(start, end, contentType);
    this.sizeRequested += part.size;
    return part;
  }
}

test('a 24 MiB image archive loads its page index before reading any image payload', async () => {
  const size = 512 * 1024;
  const pictures = Object.fromEntries(Array.from({ length: 48 }, (_, index) =>
    ['p_' + (index + 1) + '.png', new Uint8Array(size).fill(index)]));
  const file = new ReadCounter([zipSync(pictures, { level: 0 })], 'pages.cbz');
  await withPreparedComicImport({ name: file.name, files: [file], kind: 'archive' }, 'Sample', {}, async (comic) => {
    assert.equal(comic.chapters[0].panels.length, 48);
    assert.ok(file.sizeRequested < size);
    assert.ok([...comic.images.values()].every((page) => typeof page === 'function'));
    const page = await readProcessedComicImage(comic, comic.chapters[0].panels[11].image_url);
    assert.equal(page?.size, size);
    assert.equal(new Uint8Array(await page!.slice(0, 1).arrayBuffer())[0], 11);
    assert.ok(file.sizeRequested < size * 2);
  });
});

test('EPUB and Mokuro read their page order while leaving image bytes unopened', async () => {
  const data = new Uint8Array(512 * 1024);
  const file = new ReadCounter([zipSync({
    'META-INF/container.xml': strToU8('<container><rootfile full-path="OPS/structure.opf"/></container>'),
    'OPS/structure.opf': strToU8('<package><manifest><item id="second" href="02.png" media-type="image/png"/>'
      + '<item id="first" href="01.png" media-type="image/png"/></manifest><spine><itemref idref="second"/><itemref idref="first"/></spine></package>'),
    'OPS/01.png': data,
    'OPS/02.png': data.map(() => 2),
  }, { level: 0 })], 'pages.epub');
  await withPreparedComicImport({ name: file.name, files: [file], kind: 'archive' }, 'Sample', {}, async (comic) => {
    assert.ok(file.sizeRequested < data.length);
    const page = await readProcessedComicImage(comic, comic.chapters[0].panels[0].image_url);
    assert.equal(new Uint8Array(await page!.slice(0, 1).arrayBuffer())[0], 2);
  });
  const sidecar = new File([JSON.stringify({ title: 'Local sample', pages: [
    { img_path: '02.png', img_width: 10, img_height: 10, blocks: [] },
    { img_path: '01.png', img_width: 10, img_height: 10, blocks: [] },
  ] })], 'pages.mokuro');
  const images = [new File([data], '01.png'), new File([data.map(() => 2)], '02.png')];
  await withPreparedComicImport({ name: 'pages', files: [...images, sidecar], kind: 'pages' }, 'Sample', {}, async (comic) => {
    assert.ok([...comic.images.values()].every((page) => typeof page === 'function'));
    const page = await readProcessedComicImage(comic, comic.chapters[0].panels[0].image_url);
    assert.equal(page, images[1]);
  });
});

test('a cancelled lazy image write releases the prepared comic without publishing its chapter', async () => {
  const file = new File([zipSync({ '01.png': Uint8Array.of(1), '02.png': Uint8Array.of(2) })], 'pages.cbz');
  const controller = new AbortController();
  const stored = new Map<string, string>();
  const disk: ComicFiles = {
    async list() { return []; },
    async exists(path) { return stored.has(path) || [...stored.keys()].some((key) => key.startsWith(path + '/')); },
    async read(path) { return stored.get(path)!; },
    async write(path, body) { stored.set(path, body); },
    async makeFolder() {},
    async move(from, into) { stored.set(into, stored.get(from)!); stored.delete(from); },
    async removeFolder(path) { for (const key of stored.keys()) if (key.startsWith(path + '/')) stored.delete(key); },
  };
  let pagesOpened = 0;
  await assert.rejects(withPreparedComicImport({ name: file.name, kind: 'archive', files: [file] }, 'Sample',
    { signal: controller.signal }, async (comic) => {
      for (const [path, original] of comic.images) {
        assert.equal(typeof original, 'function');
        if (typeof original !== 'function') throw new Error('Expected lazy image');
        comic.images.set(path, (signal) => {
          pagesOpened++;
          return original(signal);
        });
      }
      return saveProcessedComicWith(disk, async (folder, name, image) => {
        await disk.write(folder + '/' + name, await image.text());
        controller.abort();
        return DEVICE_PREFIX + folder + '/' + name;
      }, 'guest', { title: 'Sample', slug: 'sample', author: '', chapterNumber: 1 }, comic, controller.signal);
    }), { name: 'AbortError' });
  assert.equal(pagesOpened, 1);
  assert.equal(stored.size, 0);
});
