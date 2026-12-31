import assert from 'node:assert/strict';
import test from 'node:test';
import { strToU8, zipSync } from 'fflate';
import { isSoundDialogue, repairPanels } from './chapterShape';
import { UNKNOWN_LANGUAGE } from './languages';
import {
  mokuroBoxToNormalized,
  mokuroToProcessedComic,
  normalizedToMokuroBox,
  parseMokuro,
  previewMokuro,
  readMokuroJson,
  writeMokuro,
  type MokuroDocumentWrite,
} from './mokuro';
import { normalizeChapterData } from './ordering';
import { validateChapterJson } from './readerState';
import { readMokuroComic, unzipComic } from './processedComic';
import { prepareSpeechText } from './speech';

/**
 * Fixture built from the two upstream files that write .mokuro:
 * https://github.com/kha-white/mokuro/blob/9f79b1281066f953ec6e5d1e7086c401fa8da159/mokuro/mokuro_generator.py
 * https://github.com/kha-white/mokuro/blob/9f79b1281066f953ec6e5d1e7086c401fa8da159/mokuro/manga_page_ocr.py
 */
const verticalJapanese = {
  version: '0.2.0',
  title: 'テスト漫画',
  title_uuid: '34254370-89cd-4881-bce2-083f09837583',
  volume: '第1巻',
  volume_uuid: 'e210bcec-f499-4782-856a-aa6c25052e28',
  pages: [
    {
      version: '0.1.7',
      img_path: 'z_last.jpg',
      img_width: 600,
      img_height: 849,
      blocks: [
        {
          box: [100, 100, 300, 200],
          vertical: true,
          font_size: 30,
          lines_coords: [],
          lines: ['こんにちは', '世界'],
        },
        {
          box: [50, 400, 250, 500],
          vertical: false,
          font_size: 24,
          lines_coords: [],
          lines: [{ text: 'カタカナ' }],
        },
        {
          box: [300, 600, 400, 700],
          vertical: true,
          font_size: 24,
          lines_coords: [],
          lines: ['漢字'],
        },
      ],
    },
    {
      version: '0.1.7',
      img_path: 'a_first.jpg',
      img_width: 1600,
      img_height: 1000,
      blocks: [
        {
          box: [1000, 200, 1500, 800],
          vertical: true,
          font_size: 32,
          lines_coords: [],
          lines: ['右のページ'],
        },
        {
          box: [100, 200, 600, 800],
          vertical: true,
          font_size: 32,
          lines_coords: [],
          lines: ['左のページ'],
        },
      ],
    },
  ],
};

const imagePaths = ['/pages/a_first.jpg', '/pages/z_last.jpg', '/pages/extra.png'];

test('Mokuro pages keep the file order, one panel per page and positioned vertical text', () => {
  const { chapter, preview, meta } = parseMokuro(verticalJapanese, imagePaths);
  assert.equal(meta.title, 'テスト漫画');
  assert.equal(meta.volume, '第1巻');
  assert.equal(chapter.panel_split_mode, 'none');
  assert.equal(chapter.panels.length, 2);
  assert.deepEqual(chapter.panels.map((p) => p.image_url), ['/pages/z_last.jpg', '/pages/a_first.jpg'], 'page order comes from the .mokuro file');
  assert.deepEqual(chapter.panels.map((p) => p.page_number), [1, 2]);
  assert.deepEqual(chapter.panels.map((p) => p.panel_index), [1, 1]);
  assert.deepEqual(chapter.panels.map((p) => p.panel_id), ['chapter_0001_p001', 'chapter_0001_p002']);
  assert.equal(preview.importable, true);
  assert.equal(preview.matched, 2);
  assert.deepEqual(preview.missing, []);
  assert.deepEqual(preview.duplicate, []);
  assert.deepEqual(preview.unmatchedImages, ['/pages/extra.png']);
  assert.ok(preview.mismatched.includes('/pages/extra.png'), 'an image with no page entry is reported');

  const [first, second] = chapter.panels;
  assert.equal(first.img_width, 600);
  assert.equal(first.img_height, 849);
  assert.deepEqual(first.dialogues.map((d) => d.original_jp), ['こんにちは\n世界', 'カタカナ', '漢字']);
  assert.deepEqual(first.dialogues.map((d) => d.spaced_kana), ['こんにちは\n世界', 'カタカナ', '漢字']);
  assert.deepEqual(first.dialogues.map((d) => d.speaker_id), ['Speaker 1', 'Speaker 2', 'Speaker 3']);
  assert.equal(first.dialogues[0].lang, undefined, 'kana text is Japanese without setting a guessing default');
  assert.equal(first.dialogues[2].lang, UNKNOWN_LANGUAGE, 'kanji-only text does not assume Japanese');
  assert.equal(first.dialogues[0].vertical, true);
  assert.equal(first.dialogues[1].vertical, false);
  assert.deepEqual(first.dialogues[0].bbox, [118, 167, 236, 500]);
  assert.deepEqual(first.dialogues[0].mokuro_box, [100, 100, 300, 200]);
  assert.equal(first.dialogues[0].romaji, undefined);
  assert.equal(first.dialogues[0].tokens, undefined);
  assert.equal(first.dialogues[0].translation_en, undefined);

  // A two-page spread: both blocks stay in the written order, not sorted by position.
  assert.deepEqual(second.dialogues.map((d) => d.original_jp), ['右のページ', '左のページ']);
  assert.deepEqual(second.dialogues[0].bbox, [200, 625, 800, 938]);
  assert.deepEqual(second.dialogues[1].bbox, [200, 63, 800, 375]);

  assert.ok(isSoundDialogue(first.dialogues[0]), 'extra Mokuro fields do not break dialogue validation');
  const repaired = repairPanels(chapter.panels, chapter.chapter_id);
  assert.equal(repaired[0].dialogues[0].vertical, true);
  assert.deepEqual(repaired[0].dialogues[0].mokuro_box, [100, 100, 300, 200]);
});

test('pixel boxes round-trip through normalized coordinates within one pixel', () => {
  for (const page of verticalJapanese.pages) {
    for (const block of page.blocks) {
      const normalized = mokuroBoxToNormalized(block.box as [number, number, number, number], page.img_width, page.img_height);
      assert.ok(normalized);
      const back = normalizedToMokuroBox(normalized, page.img_width, page.img_height);
      for (let i = 0; i < 4; i += 1) {
        assert.ok(Math.abs(back[i] - block.box[i]) <= 1, `box ${block.box.join(',')} became ${back.join(',')}`);
      }
    }
  }
});

test('the preview reports missing, duplicate and extension-mismatched pages without throwing', () => {
  const missing = parseMokuro(verticalJapanese, ['/pages/z_last.jpg']);
  assert.equal(missing.preview.importable, false);
  assert.deepEqual(missing.preview.missing, ['a_first.jpg']);
  assert.equal(missing.preview.pages[1].status, 'missing');

  const duplicateDoc = {
    ...verticalJapanese,
    pages: [verticalJapanese.pages[0], { ...verticalJapanese.pages[0] }],
  };
  const duplicate = previewMokuro(duplicateDoc, imagePaths);
  assert.equal(duplicate.importable, false);
  assert.ok(duplicate.duplicate.length > 0);
  assert.deepEqual(duplicate.pages.map((p) => p.status), ['matched', 'duplicate']);
  assert.equal(duplicate.matched, 1, 'a duplicated page is not counted as a matched page image');

  const mismatched = parseMokuro(verticalJapanese, ['/pages/z_last.webp', '/pages/a_first.webp']);
  assert.equal(mismatched.preview.importable, true);
  assert.deepEqual(mismatched.preview.pages.map((p) => p.image), ['/pages/z_last.webp', '/pages/a_first.webp']);
  assert.deepEqual(mismatched.preview.pages.map((p) => p.status), ['mismatched', 'mismatched']);
  assert.ok(mismatched.preview.mismatched.includes('z_last.jpg -> /pages/z_last.webp'));
  assert.ok(mismatched.preview.mismatched.includes('a_first.jpg -> /pages/a_first.webp'));

  const fromText = readMokuroJson(JSON.stringify(verticalJapanese), ['/pages/z_last.jpg', '/pages/a_first.jpg']);
  assert.equal(fromText.preview.importable, true);
  assert.throws(() => readMokuroJson('not json', []), /not valid JSON/);
  assert.throws(() => parseMokuro({ title: 'no pages' }, []), /no pages list/);
  assert.throws(() => parseMokuro({ pages: [{ blocks: [] }] }, []), /no image path/);
});

test('an imported chapter passes the reader normalizer, validator and speech preparation', () => {
  const { chapter } = parseMokuro(verticalJapanese, ['/pages/z_last.jpg', '/pages/a_first.jpg']);
  const normalized = normalizeChapterData(chapter);
  assert.deepEqual(normalized.panels.map((p) => p.image_url), ['/pages/z_last.jpg', '/pages/a_first.jpg']);
  assert.deepEqual(normalized.panels[0].dialogues.map((d) => d.original_jp), ['こんにちは\n世界', 'カタカナ', '漢字']);
  assert.deepEqual(normalized.panels[0].dialogues[0].bbox, [118, 167, 236, 500]);
  assert.equal(validateChapterJson(chapter).ok, true);
  for (const panel of chapter.panels) {
    for (const line of panel.dialogues) {
      const spoken = prepareSpeechText(line.spaced_kana, line.original_jp);
      assert.equal(spoken.replace(/\s+/g, ''), line.original_jp.replace(/\s+/g, ''));
    }
  }
});

test('negative controls: reversed blocks or a dropped box change the result', () => {
  const { chapter } = parseMokuro(verticalJapanese, ['/pages/z_last.jpg', '/pages/a_first.jpg']);
  const reversed = parseMokuro(
    {
      ...verticalJapanese,
      pages: verticalJapanese.pages.map((page) => ({ ...page, blocks: [...page.blocks].reverse() })),
    },
    ['/pages/z_last.jpg', '/pages/a_first.jpg']
  ).chapter;
  assert.notDeepEqual(
    reversed.panels[0].dialogues.map((d) => d.original_jp),
    chapter.panels[0].dialogues.map((d) => d.original_jp)
  );

  const dropped = parseMokuro(
    {
      ...verticalJapanese,
      pages: verticalJapanese.pages.map((page) => ({
        ...page,
        blocks: page.blocks.map(({ box: _box, ...block }) => block),
      })),
    },
    ['/pages/z_last.jpg', '/pages/a_first.jpg']
  ).chapter;
  assert.equal(dropped.panels[0].dialogues[0].bbox, undefined);
  assert.equal(dropped.panels[0].dialogues[0].mokuro_box, undefined);
});

test('writing a chapter as .mokuro round-trips pages, text, vertical flags and boxes', () => {
  const first = parseMokuro(verticalJapanese, ['/pages/z_last.jpg', '/pages/a_first.jpg']).chapter;
  const written = writeMokuro(first, { title: 'テスト漫画', volume: '第1巻' });
  const second = parseMokuro(written, ['/pages/z_last.jpg', '/pages/a_first.jpg']).chapter;

  assert.deepEqual(second.panels.map((p) => p.image_url), first.panels.map((p) => p.image_url));
  assert.deepEqual(
    second.panels.flatMap((p) => p.dialogues.map((d) => d.original_jp)),
    first.panels.flatMap((p) => p.dialogues.map((d) => d.original_jp))
  );
  assert.deepEqual(
    second.panels.flatMap((p) => p.dialogues.map((d) => d.vertical)),
    first.panels.flatMap((p) => p.dialogues.map((d) => d.vertical))
  );
  for (const [panelIndex, panel] of first.panels.entries()) {
    for (const [dialogueIndex, dialogue] of panel.dialogues.entries()) {
      const original = dialogue.mokuro_box!;
      const roundTrip = second.panels[panelIndex].dialogues[dialogueIndex].mokuro_box!;
      for (let i = 0; i < 4; i += 1) {
        assert.ok(Math.abs(roundTrip[i] - original[i]) <= 1, `box drifted: ${original} -> ${roundTrip}`);
      }
    }
  }

  // Negative controls: dropping vertical or swapping pages makes the fidelity check fail.
  const check = (left: typeof written, right: typeof written) => {
    const read = (doc: MokuroDocumentWrite) => parseMokuro(doc, ['/pages/z_last.jpg', '/pages/a_first.jpg']).chapter;
    const a = read(left);
    const b = read(right);
    assert.deepEqual(b.panels.map((p) => p.image_url), a.panels.map((p) => p.image_url));
    assert.deepEqual(
      b.panels.flatMap((p) => p.dialogues.map((d) => d.vertical)),
      a.panels.flatMap((p) => p.dialogues.map((d) => d.vertical))
    );
    assert.deepEqual(
      b.panels.flatMap((p) => p.dialogues.map((d) => d.bbox)),
      a.panels.flatMap((p) => p.dialogues.map((d) => d.bbox))
    );
  };
  check(written, written);
  assert.throws(() =>
    check(written, {
      ...written,
      pages: written.pages.map((page) => ({ ...page, blocks: page.blocks.map((b) => ({ ...b, vertical: !b.vertical })) })),
    })
  );
  assert.throws(() => check(written, { ...written, pages: [written.pages[1], written.pages[0]] }));
});

test('a Mokuro volume becomes a processed comic with local image bytes only', () => {
  const entries = [
    { path: '/pages/a_first.jpg', bytes: new Uint8Array([1]) },
    { path: '/pages/z_last.jpg', bytes: new Uint8Array([2]) },
  ];
  const { comic } = mokuroToProcessedComic(verticalJapanese, entries);
  assert.equal(comic.title, 'テスト漫画');
  assert.match(comic.slug, /^[a-z0-9][a-z0-9-]{0,47}$/);
  assert.equal(comic.chapters.length, 1);
  assert.equal(comic.chapters[0].panels.length, 2);
  assert.deepEqual([...comic.images.keys()].sort(), ['/pages/a_first.jpg', '/pages/z_last.jpg']);
  assert.deepEqual(comic.images.get('/pages/z_last.jpg'), new Uint8Array([2]));
  assert.throws(
    () => mokuroToProcessedComic(verticalJapanese, [entries[1]]),
    /cannot be imported/
  );
});


test('a ZIP or CBZ with .mokuro and images unpacks both; an AVIF page is reported missing', async () => {
  const zipped = zipSync({
    'vol1/vol1.mokuro': strToU8(JSON.stringify(verticalJapanese)),
    'vol1/z_last.jpg': new Uint8Array([1]),
    'vol1/a_first.jpg': new Uint8Array([2]),
    'vol1/extra.avif': new Uint8Array([3]),
  });
  const entries = await unzipComic(new Blob([zipped as Uint8Array<ArrayBuffer>]));
  const paths = entries.map((entry) => entry.path).sort();
  // The archive reader keeps every image it can, AVIF included; only PNG, JPG and WebP pages are read.
  assert.deepEqual(paths, ['vol1/a_first.jpg', 'vol1/extra.avif', 'vol1/vol1.mokuro', 'vol1/z_last.jpg']);
  const mokuroEntry = entries.find((entry) => entry.path.endsWith('.mokuro'))!;
  const raw = JSON.parse(new TextDecoder().decode(mokuroEntry.bytes));
  const built = mokuroToProcessedComic(raw, entries, { chapterNumber: 2, title: 'テスト漫画' });
  assert.equal(built.preview.importable, true);
  assert.equal(built.comic.chapters[0].chapter_number, 2);
  assert.deepEqual(built.comic.chapters[0].panels.map((p) => p.image_url), ['vol1/z_last.jpg', 'vol1/a_first.jpg']);

  const withAvif = {
    ...verticalJapanese,
    pages: [
      { ...verticalJapanese.pages[0], img_path: 'z_last.webp', img_width: 600, img_height: 849 },
      { ...verticalJapanese.pages[1], img_path: 'a_first.avif' },
    ],
  };
  const avifEntries = await unzipComic(
    new Blob([zipSync({
      'vol1/vol1.mokuro': strToU8(JSON.stringify(withAvif)),
      'vol1/z_last.webp': new Uint8Array([1]),
      'vol1/a_first.avif': new Uint8Array([2]),
    }) as Uint8Array<ArrayBuffer>])
  );
  const avifRaw = JSON.parse(new TextDecoder().decode(avifEntries.find((e) => e.path.endsWith('.mokuro'))!.bytes));
  const supported = avifEntries.filter((e) => /\.(png|jpe?g|webp)$/i.test(e.path)).map((e) => e.path);
  const avif = parseMokuro(avifRaw, supported);
  assert.equal(avif.preview.importable, false);
  assert.ok(avif.preview.missing.includes('a_first.avif'));
  assert.throws(() => mokuroToProcessedComic(avifRaw, avifEntries), /cannot be imported/);
});

test('the processed-comic Mokuro reader uses the same parser and keeps vertical flags and source boxes', () => {
  const entries = [
    { path: '/pages/a_first.jpg', bytes: new Uint8Array([1]) },
    { path: '/pages/z_last.jpg', bytes: new Uint8Array([2]) },
  ];
  const legacy = readMokuroComic(verticalJapanese, entries);
  const direct = mokuroToProcessedComic(verticalJapanese, entries).comic;
  assert.equal(legacy.chapters[0].panels.length, 2);
  assert.deepEqual(legacy.chapters[0].panels.map((p) => p.page_number), [1, 2]);
  const legacyDialogue = legacy.chapters[0].panels[0].dialogues[0];
  const directDialogue = direct.chapters[0].panels[0].dialogues[0];
  assert.equal(legacyDialogue.vertical, directDialogue.vertical);
  assert.deepEqual(legacyDialogue.mokuro_box, directDialogue.mokuro_box);
  assert.deepEqual(legacyDialogue.bbox, directDialogue.bbox);
  assert.equal(legacyDialogue.original_jp, directDialogue.original_jp);
  assert.equal(legacy.images.get('chapter_0001/z_last.jpg')?.[0], 2);
  assert.throws(
    () => readMokuroComic(verticalJapanese, [entries[1]]),
    /page image is missing/
  );
});
