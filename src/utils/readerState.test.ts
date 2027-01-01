import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { readerLanguages } from './languages';
import {
  pinchTextSize,
  textSizeToSettings,
  translationPx,
  clampFontSize,
  clampTranslationScale,
  clampZoom,
  canApplyProgressWrite,
  canObserveProgressRead,
  progressRevision,
  DEFAULT_SETTINGS,
  getAdjacentChapters,
  isNearChapterEnd,
  getFontCssFamily,
  getSeriesBookmarks,
  isChapterRead,
  letterSpacingFor,
  makeBookmarkId,
  makeIslandItemId,
  markChapterRead,
  MAX_FONT_SIZE,
  MIN_FONT_SIZE,
  removeBookmark,
  removeIslandItem,
  sanitizeBookmarks,
  sanitizeIslandItems,
  sanitizeProgress,
  sanitizeSettings,
  scalePx,
  toggleChapterRead,
  upsertBookmark,
  upsertIslandItem,
  validateChapterJson,
  validateMangaSeriesInput,
} from './readerState';
import type { ChapterSummary } from '../types/reader';

test('default settings keep romaji and translations hidden by default', () => {
  assert.equal(DEFAULT_SETTINGS.pageFit, 'width');
  assert.equal(sanitizeSettings({}).pageFit, 'width');
  assert.equal(sanitizeSettings({ pageFit: 'page' }).pageFit, 'page');
  assert.equal(sanitizeSettings({ pageFit: 'width' }).pageFit, 'width');
  assert.equal(sanitizeSettings({ pageFit: 'garbage' }).pageFit, 'width');
  assert.equal(sanitizeSettings({ pageFit: 42 }).pageFit, 'width');
  assert.equal(DEFAULT_SETTINGS.showRomaji, false);
  assert.equal(DEFAULT_SETTINGS.showTranslation, false);
  assert.equal(DEFAULT_SETTINGS.hideTranslationUntilTapped, false);
  assert.equal(DEFAULT_SETTINGS.showOriginalJp, false);
  assert.equal(DEFAULT_SETTINGS.selectableText, false);
  assert.equal(sanitizeSettings({}).selectableText, false);
  assert.equal(sanitizeSettings({ selectableText: true }).selectableText, true);
});

test('progress writes require the exact cloud revision observed by this device', () => {
  const older = { seriesSlug: 'local-pages', lastChapterId: 'chapter_0001', scrollY: 120, readChapters: [], updatedAt: 10, revision: 'device-a' };
  const newer = { ...older, scrollY: 540, updatedAt: 20, revision: 'device-b' };
  assert.equal(canApplyProgressWrite(progressRevision(older), older), true);
  assert.equal(canApplyProgressWrite(progressRevision(older), newer), false, 'stale offline device cannot replace newer cloud place');
  assert.equal(canApplyProgressWrite(null, null), true, 'a device can create a document it observed as missing');
  assert.equal(canApplyProgressWrite(null, newer), false, 'a missing-doc baseline cannot overwrite a document created elsewhere');
  const legacy = { ...older, revision: undefined };
  const legacyUpdated = { ...legacy, updatedAt: 11 };
  assert.equal(canApplyProgressWrite(progressRevision(legacy), legacyUpdated), false, 'old clients invalidate the full baseline timestamp');
  const legacyNoToken = { ...older, revision: undefined, updatedAt: undefined };
  assert.equal(canApplyProgressWrite(null, legacyNoToken), false, 'a device that observed no document cannot overwrite an existing legacy document');
  const nextWrite = { ...newer, scrollY: 700, updatedAt: 21, revision: 'device-c' };
  assert.equal(canApplyProgressWrite(progressRevision(newer), nextWrite), false, 'a concurrent device change blocks an older baseline');
  assert.equal(canApplyProgressWrite(progressRevision(nextWrite), nextWrite), true, 'the writer can make its next save against its own returned token');
});

test('a library request cannot restore progress replaced by a write during that request', () => {
  const earlier = { seriesSlug: 'local-pages', lastChapterId: 'chapter_0001', scrollY: 0, readChapters: [], panelNumber: 7, revision: 'earlier' };
  const committed = { ...earlier, panelNumber: 1, revision: 'committed' };
  assert.equal(canObserveProgressRead(earlier, committed, earlier), false);
  assert.equal(canObserveProgressRead(earlier, committed, null), false);
  assert.equal(canObserveProgressRead(earlier, committed, committed), true);
  assert.equal(canObserveProgressRead(earlier, earlier, committed), true);
  assert.equal(canObserveProgressRead(earlier, null, earlier), false);
  assert.equal(canObserveProgressRead(undefined, null, earlier), false);
  assert.equal(canObserveProgressRead(null, committed, null), false);
  assert.equal(canObserveProgressRead(undefined, undefined, earlier), true);
});

test('clampFontSize respects 18px to 96px bounds', () => {
  assert.equal(clampFontSize(10), MIN_FONT_SIZE);
  assert.equal(clampFontSize(18), 18);
  assert.equal(clampFontSize(34.6), 35);
  assert.equal(clampFontSize(120), MAX_FONT_SIZE);
  assert.equal(clampFontSize(Number.NaN), DEFAULT_SETTINGS.fontSize);
});

test('clampTranslationScale and scalePx bound and scale translation typography cleanly', () => {
  assert.equal(clampTranslationScale(0.2), 0.8);
  assert.equal(clampTranslationScale(1.34), 1.35);
  assert.equal(clampTranslationScale(3.5), 2.0);
  assert.equal(clampTranslationScale(Number.NaN), DEFAULT_SETTINGS.translationScale);
  assert.equal(scalePx(20, 1.5), 30);
  assert.equal(scalePx(20, 2.0, 12, 36), 36);
  assert.equal(sanitizeSettings({ translationScale: 1.6 }).translationScale, 1.6);
  assert.equal(sanitizeSettings({ translationScale: 99 }).translationScale, 2.0);
});

test('sanitizeSettings preserves romaji and translation toggles and falls back safely on corrupt input', () => {
  const cleaned = sanitizeSettings({
    fontSize: 44,
    theme: 'yellow-black',
    fontFamily: 'noto-sans-jp',
    lineHeight: 'loose',
    letterSpacing: 'wider',
    showOriginalJp: true,
    showSpeakerLabels: false,
    showRomaji: true,
    showTranslation: true,
    hideTranslationUntilTapped: true,
  });
  assert.equal(cleaned.showRomaji, true);
  assert.equal(cleaned.hideTranslationUntilTapped, true);
  assert.equal(cleaned.showTranslation, true);
  assert.equal(cleaned.fontSize, 44);

  const fallback = sanitizeSettings({
    fontSize: 999,
    theme: 'invalid-theme',
    showRomaji: 'yes',
    hideTranslationUntilTapped: 'yes',
  });
  assert.equal(fallback.fontSize, MAX_FONT_SIZE);
  assert.equal(fallback.hideTranslationUntilTapped, false);
  assert.equal(fallback.theme, DEFAULT_SETTINGS.theme);
  assert.equal(fallback.showRomaji, false);
  assert.equal(fallback.panelSwipeNext, 'left');
  assert.equal(fallback.panelZoomToBubble, false);
  assert.equal(fallback.panelKeepControls, false);
  // Older accounts have no choice for the word and sentence windows, which always showed everything
  for (const key of ['wordRomaji', 'wordEnglish', 'sentenceRomaji', 'sentenceEnglish'] as const) {
    assert.equal(fallback[key], true);
    assert.equal(sanitizeSettings({ [key]: false })[key], false);
  }
  assert.equal(sanitizeSettings({ panelKeepControls: true }).panelKeepControls, true);
  assert.equal(sanitizeSettings({ panelZoomToBubble: true }).panelZoomToBubble, true);
  assert.equal(sanitizeSettings({ panelSwipeNext: 'right' }).panelSwipeNext, 'right');
});

test('legacy letter display migrates IPA once and keeps the new pronunciation controls independent', () => {
  const older = sanitizeSettings({ showRomaji: true, wordRomaji: false, sentenceRomaji: true });
  assert.equal(older.showIpa, true);
  assert.equal(older.wordIpa, false);
  assert.equal(older.sentenceIpa, true);
  assert.equal(older.showPronunciationGuide, false);
  assert.equal(older.wordPronunciationGuide, true);

  const updated = sanitizeSettings({
    ...older, showRomaji: false, wordIpa: true, wordPronunciationGuide: false,
    sentenceRomaji: false, sentenceIpa: false, sentencePronunciationGuide: true, pronunciationStroke: 10,
  });
  assert.equal(updated.showRomaji, false);
  assert.equal(updated.showIpa, true);
  assert.equal(updated.wordRomaji, false);
  assert.equal(updated.wordIpa, true);
  assert.equal(updated.wordPronunciationGuide, false);
  assert.equal(updated.sentenceIpa, false);
  assert.equal(updated.sentencePronunciationGuide, true);
  assert.equal(updated.pronunciationStroke, 5);
  assert.equal(sanitizeSettings({ pronunciationStroke: NaN }).pronunciationStroke, DEFAULT_SETTINGS.pronunciationStroke);
});

test('sanitizeProgress preserves seriesSlug and readChapters and handles malformed payloads', () => {
  const valid = sanitizeProgress({
    seriesSlug: 'kaiju-no-8',
    chapterId: 'chapter_0001',
    scrollY: 420.7,
    readChapters: ['chapter_0001', 'chapter_0001', 42],
    updatedAt: 1700000000,
  });
  assert.deepEqual(valid, {
    seriesSlug: 'kaiju-no-8',
    chapterId: 'chapter_0001',
    scrollY: 421,
    readChapters: ['chapter_0001'],
    updatedAt: 1700000000,
  });

  assert.equal(sanitizeProgress(null), null);
  assert.equal(sanitizeProgress({ chapterId: '' }), null);
});

test('markChapterRead, toggleChapterRead, and isChapterRead manage read/unread state cleanly', () => {
  const step1 = markChapterRead([], 'chapter_0001');
  assert.equal(isChapterRead(step1, 'chapter_0001'), true);
  assert.equal(isChapterRead(step1, 'chapter_0002'), false);

  const step2 = markChapterRead(step1, 'chapter_0001');
  assert.equal(step2.length, 1);

  const step3 = toggleChapterRead(step2, 'chapter_0002');
  assert.deepEqual(step3, ['chapter_0001', 'chapter_0002']);

  const step4 = toggleChapterRead(step3, 'chapter_0001');
  assert.deepEqual(step4, ['chapter_0002']);
});

test('upsertIslandItem deduplicates and removeIslandItem deletes cleanly', () => {
  const list1 = upsertIslandItem([], {
    kind: 'word',
    kana: 'ちきゅう',
    originalJp: '地球',
    romaji: 'chikyuu',
    translation: 'the Earth',
    seriesTitle: 'Sample Manga',
    chapterTitle: '第1話 始まり',
  });
  assert.equal(list1.length, 1);
  assert.match(list1[0].id, /^[a-zA-Z0-9_-]+$/);

  const list2 = upsertIslandItem(list1, {
    kind: 'word',
    kana: 'ちきゅう',
    originalJp: '地球',
    romaji: 'chikyuu',
    translation: 'Earth',
    seriesTitle: 'Sample Manga',
    chapterTitle: '第1話 始まり',
  });
  assert.equal(list2.length, 1);
  assert.equal(list2[0].translation, 'Earth');

  const list3 = removeIslandItem(list2, list2[0].id);
  assert.equal(list3.length, 0);
});

test('saved lines keep a valid source place and drop damaged or over-long source fields', () => {
  const [kept] = sanitizeIslandItems([
    {
      id: 'sentence_source_ok',
      kind: 'sentence',
      kana: 'まって',
      sourceSeriesSlug: 's'.repeat(200),
      sourceChapterId: 'chapter_0001',
      sourcePanelId: 'panel_0002',
      sourcePageNumber: 7,
      sourceBubbleIndex: 2,
    },
  ]);
  assert.equal(kept.sourceSeriesSlug, 's'.repeat(128));
  assert.equal(kept.sourceChapterId, 'chapter_0001');
  assert.equal(kept.sourcePanelId, 'panel_0002');
  assert.equal(kept.sourcePageNumber, 7);
  assert.equal(kept.sourceBubbleIndex, 2);
  assert.equal(kept.originalJp, 'まって');
  assert.equal(kept.originalUnavailable, true);
  assert.equal(sanitizeIslandItems([kept])[0].originalUnavailable, true);

  const [dropped] = sanitizeIslandItems([
    {
      id: 'sentence_source_bad',
      kind: 'sentence',
      kana: 'またね',
      sourceSeriesSlug: 42,
      sourceChapterId: '',
      sourcePanelId: null,
      sourcePageNumber: 1.5,
      sourceBubbleIndex: -1,
    },
  ]);
  for (const key of ['sourceSeriesSlug', 'sourceChapterId', 'sourcePanelId', 'sourcePageNumber', 'sourceBubbleIndex']) {
    assert.equal(key in dropped, false, key);
  }
});

test('upsertIslandItem keeps source fields without changing the item id', () => {
  const next = {
    kind: 'sentence' as const,
    kana: 'まって',
    originalJp: '待って',
    romaji: 'matte',
    translation: 'Wait',
    seriesTitle: 'Sample Manga',
    chapterTitle: '第1話',
    sourceSeriesSlug: 'sample-manga',
    sourceChapterId: 'chapter_0001',
    sourcePanelId: 'panel_0002',
    sourcePageNumber: 4,
    sourceBubbleIndex: 1,
  };
  const [saved] = upsertIslandItem([], next);
  assert.equal(saved.id, makeIslandItemId('sentence', 'まって'));
  assert.deepEqual(
    {
      sourceSeriesSlug: saved.sourceSeriesSlug,
      sourceChapterId: saved.sourceChapterId,
      sourcePanelId: saved.sourcePanelId,
      sourcePageNumber: saved.sourcePageNumber,
      sourceBubbleIndex: saved.sourceBubbleIndex,
    },
    {
      sourceSeriesSlug: 'sample-manga',
      sourceChapterId: 'chapter_0001',
      sourcePanelId: 'panel_0002',
      sourcePageNumber: 4,
      sourceBubbleIndex: 1,
    }
  );
});

test('validateMangaSeriesInput accepts English titles, cover photos, and allowlisted GigaViewer sites', () => {
  const valid = validateMangaSeriesInput({
    englishTitle: 'Dandadan',
    title: 'ダンダダン',
    titleKana: 'ダンダダン',
    coverImageUrl: 'https://cdn-scissors.gigaviewer.com/thumb.jpg',
    startUrl: 'https://shonenjumpplus.com/episode/3269632237310729754',
  });
  assert.equal(valid.ok, true);
  if (valid.ok) {
    assert.equal(valid.series.series_slug, 'shonenjumpplus-com-3269632237310729754');
    assert.equal(valid.series.english_title, 'Dandadan');
    assert.equal(valid.series.cover_image_url, 'https://cdn-scissors.gigaviewer.com/thumb.jpg');
    assert.equal(valid.series.source_site, 'shonenjumpplus.com');
  }

  const badCover = validateMangaSeriesInput({
    englishTitle: 'Dandadan',
    coverImageUrl: 'javascript:alert(1)',
    startUrl: 'https://shonenjumpplus.com/episode/3269632237310729754',
  });
  assert.equal(badCover.ok, false);

  const ssrfAttempt = validateMangaSeriesInput({
    englishTitle: 'Local',
    startUrl: 'http://127.0.0.1:8080/secret',
  });
  assert.equal(ssrfAttempt.ok, false);

  const nonAllowed = validateMangaSeriesInput({
    englishTitle: 'Unknown',
    startUrl: 'https://example.com/episode/1',
  });
  assert.equal(nonAllowed.ok, false);
});

test('getAdjacentChapters returns correct previous and next chapters', () => {
  const chapters: ChapterSummary[] = [
    { chapter_id: 'chapter_0001', chapter_number: 1, title: 'Ch 1', panel_count: 4, data_url: '/1.json' },
    { chapter_id: 'chapter_0002', chapter_number: 2, title: 'Ch 2', panel_count: 2, data_url: '/2.json' },
  ];
  assert.equal(getAdjacentChapters(chapters, 'chapter_0001').next?.chapter_id, 'chapter_0002');
  assert.equal(getAdjacentChapters(chapters, 'chapter_0002').prev?.chapter_id, 'chapter_0001');
});

test('validateChapterJson blocks javascript: image URLs', () => {
  const unsafe = validateChapterJson({
    chapter_id: 'chapter_0001',
    panels: [{ panel_id: 'p1', image_url: 'javascript:alert(1)', dialogues: [] }],
  });
  assert.equal(unsafe.ok, false);
});

test('clampZoom keeps the zoom between whole and four times', () => {
  assert.equal(clampZoom(0.5), 1);
  assert.equal(clampZoom(2.345), 2.35);
  assert.equal(clampZoom(10), 4);
});

test('bookmarks isolate cleanly per manga, deduplicate by panel, and sanitize safely', () => {
  const b1 = upsertBookmark([], {
    seriesSlug: 'sample-series',
    seriesTitle: 'Sample Manga',
    chapterId: 'chapter_0001',
    chapterNumber: 1,
    chapterTitle: '第1話 始まり',
    panelId: 'ch1_p07',
    panelNumber: 7,
    pageNumber: 7,
    snippet: 'あした から ほんき を だす',
    savedAt: 1000,
  });
  assert.equal(b1.length, 1);
  assert.match(b1[0].id, /^[a-zA-Z0-9_-]{1,128}$/);
  assert.equal(b1[0].id, makeBookmarkId('sample-series', 'chapter_0001', 'ch1_p07'));

  // Add second bookmark on another manga
  const b2 = upsertBookmark(b1, {
    seriesSlug: 'kaiju-no-8',
    seriesTitle: 'Kaiju No. 8',
    chapterId: 'chapter_0002',
    chapterNumber: 2,
    chapterTitle: '第2話',
    panelId: 'page_004',
    panelNumber: 4,
    pageNumber: 4,
    snippet: 'かいじゅう が あらわれた',
    savedAt: 2000,
  });
  assert.equal(b2.length, 2);
  assert.equal(getSeriesBookmarks(b2, 'sample-series').length, 1);
  assert.equal(getSeriesBookmarks(b2, 'kaiju-no-8').length, 1);
  assert.equal(getSeriesBookmarks(b2, 'dandadan').length, 0);

  // Add another bookmark on sample-series in a later chapter (newest first)
  const b3 = upsertBookmark(b2, {
    seriesSlug: 'sample-series',
    seriesTitle: 'Sample Manga',
    chapterId: 'chapter_0002',
    chapterNumber: 2,
    chapterTitle: '第2話 出会い',
    panelId: 'ch2_p03',
    panelNumber: 3,
    pageNumber: 3,
    snippet: 'おまえ だれ だ',
    savedAt: 3000,
  });
  const sampleList = getSeriesBookmarks(b3, 'sample-series');
  assert.equal(sampleList.length, 2);
  assert.equal(sampleList[0].panelId, 'ch2_p03');
  assert.equal(sampleList[1].panelId, 'ch1_p07');

  // Re-upserting same panel updates without duplicating
  const b4 = upsertBookmark(b3, {
    seriesSlug: 'sample-series',
    seriesTitle: 'Sample Manga',
    chapterId: 'chapter_0001',
    chapterNumber: 1,
    chapterTitle: '第1話 始まり',
    panelId: 'ch1_p07',
    panelNumber: 7,
    pageNumber: 7,
    snippet: 'updated snippet',
    savedAt: 4000,
  });
  assert.equal(b4.length, 3);
  assert.equal(getSeriesBookmarks(b4, 'sample-series')[0].snippet, 'updated snippet');

  // Remove deletes only target bookmark
  const b5 = removeBookmark(b4, b4[0].id);
  assert.equal(b5.length, 2);
  assert.equal(getSeriesBookmarks(b5, 'kaiju-no-8').length, 1);

  // Sanitize drops malformed items
  const sanitized = sanitizeBookmarks([
    null,
    { seriesSlug: '../bad', chapterId: 'c1', panelId: 'p1' },
    {
      seriesSlug: 'sample-series',
      chapterId: 'chapter_0001',
      panelId: 'p01',
      chapterNumber: 1,
      panelNumber: 1,
      pageNumber: 1,
      savedAt: 500,
    },
  ]);
  assert.equal(sanitized.length, 1);
  assert.equal(sanitized[0].seriesSlug, 'sample-series');
});

test('a pinch makes the Japanese text and its translation grow together from any size', () => {
  const start = { fontSize: 18, translationScale: 0.8 };
  const size = pinchTextSize({ japanese: start.fontSize, translation: translationPx(start) }, 2);
  const next = textSizeToSettings(size);
  assert.equal(next.fontSize, 36);
  assert.equal(translationPx(next), 28);
  // Many small movements add up, although the settings are rounded
  let slow = { japanese: 20, translation: 20 };
  for (let i = 0; i < 100; i += 1) slow = pinchTextSize(slow, 1.005);
  assert.equal(textSizeToSettings(slow).fontSize, 33);
  assert.equal(textSizeToSettings(pinchTextSize(slow, 100)).fontSize, 96);
});

test('the reader’s language and the page order are kept, and old settings stay in English', () => {
  const saved = sanitizeSettings({ readerLanguage: 'th-TH', panelOrder: 'ltr' });
  assert.deepEqual([saved.readerLanguage, saved.panelOrder], ['th', 'ltr']);
  const damaged = sanitizeSettings({ readerLanguage: '<b>', panelOrder: 'up' });
  assert.equal(damaged.panelOrder, 'rtl');
  assert.match(damaged.readerLanguage, /^[a-z]{2,3}(-[A-Z][a-z]{3})?$/);
});

test('the account accepts every text size and language that the app can save', () => {
  const rules = fs.readFileSync('firestore.rules', 'utf8');
  assert.ok(rules.includes(`s.fontSize <= ${MAX_FONT_SIZE}`));
  const allowedSettings = /function isValidSettings\(s\)[\s\S]*?s\.keys\(\)\.hasOnly\(\[([\s\S]*?)\]\)/.exec(rules)?.[1];
  assert.ok(allowedSettings);
  for (const key of Object.keys(sanitizeSettings({}))) assert.ok(allowedSettings.includes(`'${key}'`), key);
  const pattern = /function isLanguage\([\s\S]*?matches\('([^']+)'\)/.exec(rules)?.[1];
  assert.ok(pattern);
  for (const code of [...Object.values(readerLanguages('en')).flat(), 'und']) assert.match(code, new RegExp(pattern), code);
});

test('Firestore accepts the settings the reader actually saves and checks page choices', () => {
  const rules = fs.readFileSync('firestore.rules', 'utf8');
  const settings = /function isValidSettings\(s\) \{([\s\S]*?)\n    \}/.exec(rules)?.[1];
  assert.ok(settings);
  const acceptedFields = /s\.keys\(\)\.hasOnly\(\[([\s\S]*?)\]\)/.exec(settings)?.[1];
  assert.ok(acceptedFields);
  const accepted = new Set([...acceptedFields.matchAll(/'([^']+)'/g)].map(([, key]) => key));
  for (const key of Object.keys(DEFAULT_SETTINGS)) assert.ok(accepted.has(key), key);
  assert.match(settings, /s\.pageLayout in \['single', 'spread'\]/);
  assert.match(settings, /s\.pageFit in \['page', 'width'\]/);
});

test('the same letters in two languages are two saved words', () => {
  assert.equal(makeIslandItemId('word', 'ねこ'), makeIslandItemId('word', 'ねこ', 'ja'));
  assert.notEqual(makeIslandItemId('word', 'pain', 'fr'), makeIslandItemId('word', 'pain', 'en'));
});

test('Japanese fonts and letter spacing are not forced on other scripts', () => {
  assert.notEqual(getFontCssFamily('biz-udpgothic', 'th'), getFontCssFamily('biz-udpgothic'));
  assert.equal(letterSpacingFor({ letterSpacing: 'wider' }, 'ar'), 'normal');
  assert.notEqual(letterSpacingFor({ letterSpacing: 'wider' }, 'th'), 'normal');
});

test('legacy reading size is preserved once, then independent of translation and dialogue', () => {
  const previous = sanitizeSettings({ fontSize: 42, translationScale: 1.5 });
  assert.equal(previous.pronunciationSize, 36);
  assert.equal(previous.kanaReading, 'off');
  assert.equal(previous.wordBoundaries, 'off');
  assert.equal(previous.wordSpacing, 'original');
  const changed = sanitizeSettings({ ...previous, kanaReading: 'above', wordBoundaries: 'alternate',
    wordSpacing: 'wide', pronunciationSize: 25 });
  assert.equal(translationPx(changed), translationPx(previous));
  assert.deepEqual(sanitizeSettings(JSON.parse(JSON.stringify(changed))), changed);
  assert.equal(sanitizeSettings({ ...changed, fontSize: 75, translationScale: 2 }).pronunciationSize, 25);
});

test('word boundary settings retain each display option', () => {
  for (const wordBoundaries of ['off', 'alternate', 'colour', 'underline', 'type']) {
    assert.equal(sanitizeSettings({ wordBoundaries }).wordBoundaries, wordBoundaries);
  }
  assert.equal(sanitizeSettings({ wordBoundaries: 'unknown' }).wordBoundaries, 'off');
});

test('only the final part of a chapter qualifies for warming the next chapter', () => {
  assert.equal(isNearChapterEnd(1, 1), false);
  assert.equal(isNearChapterEnd(1, 2), false);
  assert.equal(isNearChapterEnd(2, 2), true);
  assert.equal(isNearChapterEnd(8, 10), false);
  assert.equal(isNearChapterEnd(9, 10), true);
  assert.equal(isNearChapterEnd(10, 10), true);
  assert.equal(isNearChapterEnd(11, 10), false);
});

test('font weight and custom word colours survive old and damaged settings', () => {
  assert.equal(sanitizeSettings({}).fontWeight, 400);
  assert.equal(sanitizeSettings({ fontWeight: 999 }).fontWeight, 400);
  assert.deepEqual(sanitizeSettings({}).wordTypeColours, {});
  const settings = sanitizeSettings({
    fontWeight: 700,
    wordTypeColours: { noun: 'orange', particle: 'none', adverb: 'transparent', other: 'red' },
  });
  assert.equal(settings.fontWeight, 700);
  assert.deepEqual(settings.wordTypeColours, { noun: 'orange', particle: 'none' });
  assert.deepEqual(sanitizeSettings(JSON.parse(JSON.stringify(settings))), settings);
});
