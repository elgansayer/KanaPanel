import test from 'node:test';
import assert from 'node:assert/strict';
import {
  compareChapters,
  formatChapterOrderLabel,
  mergeChaptersLists,
  isNewerChapter,
  normalizeChapterData,
  parseEpisodeNumberFromTitle,
  sortPanelsInReadingOrder,
} from './ordering';
import type { ChapterSummary, PanelData } from '../types/reader';

test('compareChapters sorts numerically by chapter_number and chapter_id suffix', () => {
  const chapters: ChapterSummary[] = [
    { chapter_id: 'chapter_0100', chapter_number: 100, title: 'Ep 100', panel_count: 20, data_url: '/a' },
    { chapter_id: 'chapter_0002', chapter_number: 2, title: 'Ep 2', panel_count: 16, data_url: '/b' },
    { chapter_id: 'chapter_0010', chapter_number: 10, title: 'Ep 10', panel_count: 22, data_url: '/c' },
    { chapter_id: 'chapter_0001', chapter_number: 1, title: 'Ep 1', panel_count: 22, data_url: '/d' },
  ];
  const sorted = [...chapters].sort(compareChapters);
  assert.deepEqual(
    sorted.map((c) => c.chapter_id),
    ['chapter_0001', 'chapter_0002', 'chapter_0010', 'chapter_0100']
  );
});

test('mergeChaptersLists never lets tiny demo stubs override real full publisher chapters', () => {
  const demoStub: ChapterSummary = {
    chapter_id: 'chapter_0002',
    chapter_number: 2,
    title: '第2話 試練',
    panel_count: 2,
    data_url: '/data/processed/sample-series/demo_0002/data.json',
    has_spaced_kana: true,
  };
  const realScraped: ChapterSummary = {
    chapter_id: 'chapter_0002',
    chapter_number: 2,
    title: '[第2話] サンプル作品',
    panel_count: 16,
    data_url: '/api/gigaviewer/episode?chapterId=chapter_0002',
    source_uri: 'https://tonarinoyj.jp/episode/10000000000000000002',
    has_spaced_kana: false,
  };
  const realConverted: ChapterSummary = {
    ...realScraped,
    data_url: '/data/processed/sample-series/chapter_0002/data.json',
    has_spaced_kana: true,
  };

  const mergedScrapedOverDemo = mergeChaptersLists([[demoStub], [realScraped]]);
  assert.equal(mergedScrapedOverDemo.length, 1);
  assert.equal(mergedScrapedOverDemo[0].panel_count, 16);
  assert.equal(mergedScrapedOverDemo[0].title, '[第2話] サンプル作品');

  const mergedConvertedOverScraped = mergeChaptersLists([[realScraped], [realConverted]]);
  assert.equal(mergedConvertedOverScraped.length, 1);
  assert.equal(mergedConvertedOverScraped[0].has_spaced_kana, true);
  assert.equal(mergedConvertedOverScraped[0].data_url, '/data/processed/sample-series/chapter_0002/data.json');
});

test('mergeChaptersLists deduplicates identical source_uri even with differing chapter_ids', () => {
  const a: ChapterSummary = {
    chapter_id: 'chapter_0003',
    chapter_number: 3,
    title: '[第3話] サンプル作品',
    panel_count: 22,
    data_url: '/api/gigaviewer/episode?chapterId=chapter_0003',
    source_uri: 'https://tonarinoyj.jp/episode/10000000000000000003/',
    has_spaced_kana: false,
  };
  const b: ChapterSummary = {
    chapter_id: 'ch_3_cloud',
    chapter_number: 3,
    title: '[第3話] サンプル作品',
    panel_count: 22,
    data_url: '/data/processed/sample-series/chapter_0003/data.json',
    source_uri: 'https://tonarinoyj.jp/episode/10000000000000000003',
    has_spaced_kana: true,
  };

  const merged = mergeChaptersLists([[a], [b]]);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].has_spaced_kana, true);
});

test('sortPanelsInReadingOrder strictly orders panels by page_number then panel_index', () => {
  const scrambled: PanelData[] = [
    { panel_id: 'p_12', page_number: 12, panel_index: 1, image_url: '/12.webp', dialogues: [] },
    { panel_id: 'p_02_2', page_number: 2, panel_index: 2, image_url: '/2b.webp', dialogues: [] },
    { panel_id: 'p_01_1', page_number: 1, panel_index: 1, image_url: '/1a.webp', dialogues: [] },
    { panel_id: 'p_02_1', page_number: 2, panel_index: 1, image_url: '/2a.webp', dialogues: [] },
    { panel_id: 'p_10', page_number: 10, panel_index: 1, image_url: '/10.webp', dialogues: [] },
  ];

  const ordered = sortPanelsInReadingOrder(scrambled);
  assert.deepEqual(
    ordered.map((p) => p.panel_id),
    ['p_01_1', 'p_02_1', 'p_02_2', 'p_10', 'p_12']
  );

  const normalized = normalizeChapterData({
    chapter_id: 'chapter_0003',
    chapter_number: 3,
    title: '[第3話] サンプル作品',
    panels: scrambled,
  });
  assert.deepEqual(
    normalized.panels.map((p) => p.panel_id),
    ['p_01_1', 'p_02_1', 'p_02_2', 'p_10', 'p_12']
  );
});

test('parseEpisodeNumberFromTitle and formatChapterOrderLabel handle real episode numbers and publisher gaps', () => {
  assert.equal(parseEpisodeNumberFromTitle('[第15話] サンプル作品'), 15);
  assert.equal(parseEpisodeNumberFromTitle('[年賀イラスト] サンプル作品'), null);
  assert.equal(formatChapterOrderLabel({ chapter_number: 3, title: '[第3話] サンプル作品' }), 'Ep. 3');
  assert.equal(formatChapterOrderLabel({ chapter_number: 6, title: '[第15話] サンプル作品' }), 'Ep. 15 (#6)');
  assert.equal(formatChapterOrderLabel({ chapter_number: 192, title: '[年賀状] サンプル作品' }), 'Extra #192');
});

test('isNewerChapter accepts only later copies with different content', () => {
  const chapter = (image_url: string, updated_at?: number) => ({
    chapter_id: 'c1', chapter_number: 1, title: 't', updated_at,
    panels: [{ panel_id: 'p1', image_url, dialogues: [] }],
  });
  assert.equal(isNewerChapter(chapter('/new.webp', 2), chapter('/old.webp')), true);
  assert.equal(isNewerChapter(chapter('/old.webp', 2), chapter('/old.webp', 1)), false);
  assert.equal(isNewerChapter(chapter('/raw.webp'), chapter('/cut.webp')), false, 'raw pages never replace a cut');
  assert.equal(isNewerChapter(chapter('/old.webp', 1), chapter('/new.webp', 2)), false);
});
