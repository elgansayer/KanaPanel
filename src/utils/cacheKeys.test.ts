import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildChapterCacheKey,
  coalesceInFlight,
  collectMissingChapterWords,
  getLruMapEntry,
  harvestChapterWordGlosses,
  harvestIslandWordGlosses,
  normalizeTtsCacheKey,
  normalizeWordCacheKey,
  serializeBoundedWordCache,
  setLruMapEntry,
  type CachedWordTranslation,
  wordCacheKey,
} from './cacheKeys';
import type { ChapterData, LanguageIslandItem } from '../types/reader';

test('normalizeWordCacheKey maps identical words regardless of punctuation, whitespace, or katakana/hiragana', () => {
  assert.equal(normalizeWordCacheKey('とつじょ'), 'とつじょ');
  assert.equal(normalizeWordCacheKey('  とつじょ！ '), 'とつじょ');
  assert.equal(normalizeWordCacheKey('「トツジョ」'), 'とつじょ');
  assert.equal(normalizeWordCacheKey('ヒーロー'), normalizeWordCacheKey('ひーろー'));
  assert.equal(normalizeWordCacheKey('！？。'), '');
});

test('normalizeTtsCacheKey collapses duplicate whitespace consistently', () => {
  const k1 = normalizeTtsCacheKey('Kore', 'sentence', 'おれ は  しゅみ で ヒーロー を やっている', 'ja');
  const k2 = normalizeTtsCacheKey('Kore', 'sentence', '  おれ は しゅみ で ヒーロー を やっている  ', 'ja');
  assert.equal(k1, k2);
  assert.notEqual(
    normalizeTtsCacheKey('Kore', 'word', 'とつじょ', 'ja'),
    normalizeTtsCacheKey('Puck', 'word', 'とつじょ', 'ja')
  );
  // "pain" is said differently in French and in English
  assert.notEqual(normalizeTtsCacheKey('Kore', 'word', 'pain', 'fr'), normalizeTtsCacheKey('Kore', 'word', 'pain', 'en'));
});

test('setLruMapEntry and getLruMapEntry enforce max size and refresh recency', () => {
  const map = new Map<string, number>();
  const evicted: string[] = [];

  setLruMapEntry(map, 'a', 1, 2, (k) => evicted.push(k));
  setLruMapEntry(map, 'b', 2, 2, (k) => evicted.push(k));
  // Touch 'a' so 'b' becomes least-recently-used
  assert.equal(getLruMapEntry(map, 'a'), 1);
  setLruMapEntry(map, 'c', 3, 2, (k) => evicted.push(k));

  assert.deepEqual(evicted, ['b']);
  assert.equal(map.has('a'), true);
  assert.equal(map.has('b'), false);
  assert.equal(map.has('c'), true);
});

test('coalesceInFlight deduplicates concurrent calls and allows retry after rejection', async () => {
  const inflight = new Map<string, Promise<string>>();
  let calls = 0;

  const p1 = coalesceInFlight(inflight, 'word:とつじょ', async () => {
    calls += 1;
    await new Promise((r) => setTimeout(r, 15));
    return 'suddenly';
  });
  const p2 = coalesceInFlight(inflight, 'word:とつじょ', async () => {
    calls += 1;
    return 'should-not-run';
  });

  const [r1, r2] = await Promise.all([p1, p2]);
  assert.equal(r1, 'suddenly');
  assert.equal(r2, 'suddenly');
  assert.equal(calls, 1);
  assert.equal(inflight.size, 0);

  // Failure should clear the slot so the next attempt can succeed
  await assert.rejects(() =>
    coalesceInFlight(inflight, 'word:err', async () => {
      throw new Error('transient');
    })
  );
  assert.equal(inflight.size, 0);
  const retryResult = await coalesceInFlight(inflight, 'word:err', async () => 'recovered');
  assert.equal(retryResult, 'recovered');
});

test('harvestChapterWordGlosses and collectMissingChapterWords accurately extract known and missing words', () => {
  const chapter: ChapterData = {
    chapter_id: 'chapter_0001',
    chapter_number: 1,
    title: 'Ch 1',
    title_kana: 'ち 1',
    panels: [
      {
        panel_id: 'p1',
        image_url: '/img1.webp',
        dialogues: [
          {
            speaker_id: 'narrator',
            original_jp: '突如現れた怪人',
            spaced_kana: 'とつじょ あらわれた かいじん',
            tokens: [
              { surface: '突如', kana: 'とつじょ', gloss: 'suddenly' },
              { surface: '現れた', kana: 'あらわれた' },
              { surface: '怪人', kana: 'かいじん' },
            ],
          },
          {
            speaker_id: 'speaker_1',
            original_jp: '謎の怪人',
            spaced_kana: 'なぞ の かいじん',
          },
        ],
      },
    ],
  };

  const harvested = harvestChapterWordGlosses(chapter);
  assert.equal(harvested.length, 1);
  assert.equal(harvested[0].key, 'とつじょ');
  assert.equal(harvested[0].entry.translation, 'suddenly');
  assert.equal(harvested[0].entry.kanji, '突如');

  const known = new Set(['とつじょ', 'の']);
  const missing = collectMissingChapterWords(chapter, 'en', (k) => known.has(k));
  // かいじん appears twice but must be deduplicated
  assert.deepEqual(missing, ['あらわれた', 'かいじん', 'なぞ']);
  // The English words in the chapter say nothing to a Thai reader
  assert.ok(collectMissingChapterWords(chapter, 'th', () => false).includes(wordCacheKey('とつじょ', 'ja', 'th')));
});

test('harvestIslandWordGlosses harvests only translated word entries', () => {
  const items: LanguageIslandItem[] = [
    {
      id: 'word_1',
      kind: 'word',
      kana: 'かいじん',
      originalJp: '怪人',
      romaji: 'kaijin',
      translation: 'monster',
      seriesTitle: 'Sample Manga',
      chapterTitle: 'Ch 1',
      savedAt: 1,
    },
    {
      id: 'sent_1',
      kind: 'sentence',
      kana: 'おれ は ひーろー だ',
      originalJp: '俺はヒーローだ',
      romaji: 'ore wa hero da',
      translation: 'I am a hero',
      seriesTitle: 'Sample Manga',
      chapterTitle: 'Ch 1',
      savedAt: 2,
    },
  ];

  const harvested = harvestIslandWordGlosses(items);
  assert.equal(harvested.length, 1);
  assert.equal(harvested[0].key, 'かいじん');
  assert.equal(harvested[0].entry.translation, 'monster');
});

test('serializeBoundedWordCache keeps only the most recent entries up to maxEntries', () => {
  const map = new Map<string, CachedWordTranslation>([
    ['w1', { translation: 'one', kanji: '一' }],
    ['w2', { translation: 'two', kanji: '二' }],
    ['w3', { translation: 'three', kanji: '三' }],
  ]);

  const serialized = serializeBoundedWordCache(map.entries(), 2);
  assert.deepEqual(Object.keys(serialized), ['w2', 'w3']);
  assert.equal(buildChapterCacheKey('Sample-Series', 'chapter_0001'), 'sample-series::chapter_0001');
});
