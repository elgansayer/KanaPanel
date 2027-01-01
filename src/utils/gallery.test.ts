import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import type { ChapterData, SeriesEntry, SeriesManifest } from '../types/reader';
import { isSoundDialogue } from './chapterShape';
import { mapPageBubbleToPanelBox } from './panelSplitter';
import { untranslatedLanguages } from './translateClient';
import { lineWords, mainLanguage } from './comicLine';
import { cleanTags, collectionKey, filterByTopics } from './comicTags';
import { comicLanguages, findComics, GALLERY_COMICS, partitionProfileComics, readersLanguageFirst, seriesLanguage } from './gallery';
import { JAPANESE, usesLatinLetters } from './languages';

const file = (url: string) => new URL(`../../public${url}`, import.meta.url);
const json = <T,>(url: string) => JSON.parse(fs.readFileSync(file(url), 'utf8')) as T;

test('every free comic has its files, is in its language and needs no AI for its readers', () => {
  const languages = comicLanguages(GALLERY_COMICS, 'en');
  assert.ok(languages.length >= 10 && GALLERY_COMICS.length >= 30);
  for (const comic of GALLERY_COMICS) {
    assert.ok(fs.existsSync(file(comic.cover_image_url)), comic.series_slug);
    const manifest = json<SeriesManifest>(comic.manifest_url);
    assert.equal(manifest.series_slug, comic.series_slug);
    const chapter = json<ChapterData>(manifest.chapters[0].data_url!);
    assert.equal(mainLanguage(chapter.panels), comic.language);
    for (const panel of chapter.panels) {
      assert.ok(fs.existsSync(file(panel.image_url)) && panel.alt, panel.panel_id);
      const pageUrl = panel.page_image_url;
      assert.ok(pageUrl && pageUrl.endsWith('/page_1.webp'), panel.panel_id);
      assert.ok(fs.existsSync(file(pageUrl)), panel.panel_id);
      const panelBox = panel.panel_bbox;
      assert.ok(panelBox && panelBox.length === 4, panel.panel_id);
      for (const value of panelBox) assert.ok(Number.isInteger(value) && value >= 0 && value <= 1000, panel.panel_id);
      assert.ok(panelBox[2] > panelBox[0] && panelBox[3] > panelBox[1], panel.panel_id);
      for (const line of panel.dialogues) {
        assert.ok(isSoundDialogue(line) && line.bbox, panel.panel_id);
        assert.ok(line.page_bbox, panel.panel_id);
        const mapped = mapPageBubbleToPanelBox(line.page_bbox, panelBox);
        assert.ok(mapped, `page box maps back to its panel: ${panel.panel_id}`);
        for (let axis = 0; axis < 4; axis++) {
          // Page boxes are rounded to 0..1000, so mapping back can move a panel coordinate by up to 3
          assert.ok(Math.abs(mapped[axis] - line.bbox[axis]) <= 3, `${panel.panel_id} box axis ${axis}: ${mapped} vs ${line.bbox}`);
        }
        // The words that can be tapped are the whole line
        const all = lineWords(line);
        if (!usesLatinLetters(comic.language!)) assert.ok(all.every((w) => w.isPunctuation || w.romaji), `every word has its sound: ${line.original_jp} ${line.romaji}`);
        const words = all.map((w) => w.kana + (w.spaceAfter ? ' ' : '')).join('');
        assert.equal(words.replace(/\s/g, ''), (comic.language === JAPANESE ? line.spaced_kana : line.original_jp).replace(/\s/g, ''));
      }
    }
    for (const reader of languages) assert.deepEqual(untranslatedLanguages(chapter, reader), [], `${comic.series_slug} for ${reader}`);
  }
  // Nothing is left over from a comic that was removed
  const folders = fs.readdirSync(file('/gallery/')).sort();
  assert.deepEqual(folders, GALLERY_COMICS.map((c) => c.series_slug).sort());
});

test('The Cat on a Rainy Day demonstrates word types without an AI request', () => {
  for (const language of ['en', 'ja', 'th', 'ar']) {
    const chapter = json<ChapterData>(`/gallery/free-rainy-day-cat-${language}/chapter.json`);
    const types = chapter.panels.flatMap((panel) => panel.dialogues.flatMap((line) => lineWords(line).map((word) => word.wordType)));
    assert.ok(types.includes('noun'), language);
    assert.ok(types.includes('verb'), language);
    assert.ok(types.includes('adverb'), language);
    if (language === 'th') assert.ok(types.includes('particle'), language);
  }
});

test('comics are found by language and words together', () => {
  const comic = (over: Partial<SeriesEntry>) => ({ english_title: 'Cat', series_title: 'แมว', series_title_kana: '', source_site: '', ...over }) as SeriesEntry;
  const thai = comic({ language: 'th' });
  const old = comic({ english_title: 'From 2025' });
  const pictures = comic({ english_title: 'Holiday', language: 'und' });
  const all = [old, pictures, thai];
  assert.deepEqual([seriesLanguage(old), seriesLanguage(pictures)], ['ja', null]);
  assert.deepEqual(comicLanguages(all, 'th'), ['th', 'ja']);
  assert.deepEqual(comicLanguages(all, 'en'), ['ja', 'th']);
  assert.deepEqual(findComics(all, [], ''), all);
  assert.deepEqual(findComics(all, ['ja'], ''), [old]);
  assert.deepEqual(findComics(all, [], ' แมว '), all);
  assert.deepEqual(findComics(all, ['th'], '2025'), []);
  assert.deepEqual(findComics(all, ['th', 'ja'], 'cat'), [thai]);
  assert.deepEqual(findComics(all, ['th', 'ja'], ' แมว '), [old, thai]);
  assert.deepEqual(readersLanguageFirst(all, 'th'), [thai, old, pictures]);
});

test('a reader sees their shared upload in their profile, with no duplicate after account sync', () => {
  const privateCopy = { series_slug: 'my-comic', manifest_url: '/data/uploads/me/my-comic/manifest.json' } as SeriesEntry;
  const sharedCopy = {
    series_slug: 'user-my-comic',
    account_slug: 'my-comic',
    manifest_url: privateCopy.manifest_url,
    is_community: true,
    created_by_uid: 'me',
  } as SeriesEntry;
  const otherCopy = { series_slug: 'other-comic', account_slug: 'other-comic', is_community: true, created_by_uid: 'someone-else' } as SeriesEntry;

  assert.deepEqual(partitionProfileComics([privateCopy, sharedCopy, otherCopy], 'me'), {
    mine: [privateCopy],
    shared: [otherCopy],
  });
  assert.deepEqual(partitionProfileComics([sharedCopy, otherCopy], 'me'), {
    mine: [sharedCopy],
    shared: [otherCopy],
  });
});

test('the beginner collection has the same lesson order in every language', () => {
  for (const language of comicLanguages(GALLERY_COMICS, 'th')) {
    const comics = findComics(GALLERY_COMICS, [language], '');
    const start = comics.find((comic) => comic.collection_order === 1)!;
    const selected = filterByTopics(comics, ['cats', 'beginner'], collectionKey(start));
    assert.deepEqual(selected.map((comic) => comic.collection_order), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    assert.equal(selected[0].english_title, 'Hello, Cat!');
  }
});

test('topics intersect, exclude suggestions, and keep collections separate by uploader', () => {
  const own = { collection: 'My shelf', tags: ['cute', 'cats'], tag_suggestions: ['funny'] } as SeriesEntry;
  const shared = { ...own, is_community: true, created_by_uid: 'someone' };
  const another = { ...shared, created_by_uid: 'another' };
  assert.deepEqual(filterByTopics([own, shared, another], [], collectionKey(own), 'someone'), [own, shared]);
  assert.deepEqual(cleanTags(['cats', null, 'cats', 'unknown']), ['cats']);
  assert.deepEqual(filterByTopics([own], ['cute', 'funny'], ''), []);
  assert.deepEqual(filterByTopics([own, shared, another], ['cute', 'cats'], collectionKey(shared)), [shared]);
});

test('language tags can filter comics', () => {
  const thai = { series_slug: 'thai', tags: ['language:th'] } as SeriesEntry;
  const french = { series_slug: 'french', tags: ['language:fr'] } as SeriesEntry;
  assert.deepEqual(filterByTopics([thai, french], ['language:th'], ''), [thai]);
});
