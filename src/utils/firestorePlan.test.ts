import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canStorePanelsDoc,
  hasSettingsChanged,
  isFirestoreIndexError,
  isFirestoreNotFoundError,
  mergePaginatedById,
  planSeriesPublishBatches,
  shouldSyncProgressToCloud,
  type PublishChapterInput,
} from './firestorePlan';
import { DEFAULT_SETTINGS } from './readerState';

function makeChapter(num: number, withPanels = false): PublishChapterInput {
  return {
    chapter_id: `chapter_${String(num).padStart(4, '0')}`,
    chapter_number: num,
    title: `Chapter ${num}`,
    title_kana: `だい${num}わ`,
    panel_count: withPanels ? 2 : 0,
    data_url: `/data/processed/opm/chapter_${num}/data.json`,
    has_spaced_kana: withPanels,
    fullPanels: withPanels
      ? [
          { panel_id: `p_${num}_1`, image_url: '/img1.jpg', dialogues: [] },
          { panel_id: `p_${num}_2`, image_url: '/img2.jpg', dialogues: [] },
        ]
      : undefined,
  };
}

test('planSeriesPublishBatches puts parent series in batch 0 and co-locates chapterPanels with chapterSummary', () => {
  const chapters = [makeChapter(1, true), makeChapter(2, true), makeChapter(3, false), makeChapter(4, true)];
  const batches = planSeriesPublishBatches({
    seriesSlug: 'one-punch-man',
    chapters,
    maxOpsPerBatch: 4,
  });

  // Batch 0: series (1) + ch1 summary + ch1 panels (2) = 3 ops (ch2 needs 2 ops -> overflows 4 -> new batch)
  assert.equal(batches.length, 3);
  assert.equal(batches[0][0].kind, 'series');
  assert.equal(batches[0].length, 3);

  // Verify every chapterPanels op appears in the exact same batch right after its chapterSummary
  for (const batch of batches) {
    assert.ok(batch.length <= 4);
    for (let i = 0; i < batch.length; i += 1) {
      const op = batch[i];
      if (op.kind === 'chapterPanels') {
        const prev = batch[i - 1];
        assert.ok(prev && prev.kind === 'chapterSummary' && prev.chapterId === op.chapterId);
      }
    }
  }
});

test('planSeriesPublishBatches deduplicates duplicate chapter IDs', () => {
  const batches = planSeriesPublishBatches({
    seriesSlug: 'one-punch-man',
    chapters: [makeChapter(1, false), makeChapter(1, true)],
  });
  assert.equal(batches.length, 1);
  assert.equal(batches[0].length, 2); // series + single chapter_0001
});

test('canStorePanelsDoc enforces 150-panel and 250KB JSON limits', () => {
  assert.equal(canStorePanelsDoc(undefined), false);
  assert.equal(canStorePanelsDoc([]), false);
  assert.equal(
    canStorePanelsDoc([{ panel_id: 'p1', image_url: '/a.jpg', dialogues: [] }]),
    true
  );

  const tooMany = Array.from({ length: 151 }, (_, i) => ({
    panel_id: `p${i}`,
    image_url: '/a.jpg',
    dialogues: [],
  }));
  assert.equal(canStorePanelsDoc(tooMany), false);

  const huge = [
    {
      panel_id: 'p1',
      image_url: '/a.jpg',
      dialogues: [
        {
          speaker_id: 's',
          spaced_kana: 'あ'.repeat(260_000),
          original_jp: 'あ',
        },
      ],
    },
  ];
  assert.equal(canStorePanelsDoc(huge), false);
});

test('hasSettingsChanged detects identical vs modified settings accurately', () => {
  assert.equal(hasSettingsChanged(null, DEFAULT_SETTINGS), true);
  assert.equal(hasSettingsChanged({ ...DEFAULT_SETTINGS }, { ...DEFAULT_SETTINGS }), false);
  assert.equal(
    hasSettingsChanged({ ...DEFAULT_SETTINGS }, { ...DEFAULT_SETTINGS, translationScale: 1.5 }),
    true
  );
});

test('shouldSyncProgressToCloud skips tiny scroll jitter and no-op writes', () => {
  const prev = {
    seriesSlug: 'one-punch-man',
    lastChapterId: 'chapter_0001',
    scrollY: 500,
    readChapters: ['chapter_0001'],
  };

  // Identical record -> skip
  assert.equal(shouldSyncProgressToCloud(prev, { ...prev }, false), false);
  assert.equal(shouldSyncProgressToCloud(prev, { ...prev }, true), false);

  // Small scroll jitter (< 120px) -> skip during passive scroll
  assert.equal(shouldSyncProgressToCloud(prev, { ...prev, scrollY: 560 }, false), false);

  // Meaningful scroll (>= 120px) -> sync
  assert.equal(shouldSyncProgressToCloud(prev, { ...prev, scrollY: 650 }, false), true);

  // Chapter read list changed -> sync immediately
  assert.equal(
    shouldSyncProgressToCloud(
      prev,
      { ...prev, readChapters: ['chapter_0001', 'chapter_0002'] },
      true
    ),
    true
  );

  // Active chapter changed -> sync immediately
  assert.equal(
    shouldSyncProgressToCloud(prev, { ...prev, lastChapterId: 'chapter_0002', scrollY: 0 }, true),
    true
  );
});

test('mergePaginatedById appends new pages without duplicating existing IDs', () => {
  const page1 = [
    { id: 'a', v: 1 },
    { id: 'b', v: 2 },
  ];
  const page2 = [
    { id: 'b', v: 99 },
    { id: 'c', v: 3 },
  ];
  const merged = mergePaginatedById(page1, page2);
  assert.deepEqual(merged, [
    { id: 'a', v: 1 },
    { id: 'b', v: 2 },
    { id: 'c', v: 3 },
  ]);
});

test('Firestore error classifiers detect index and not-found errors without matching permission errors', () => {
  assert.equal(isFirestoreIndexError({ code: 'failed-precondition', message: 'The query requires an index' }), true);
  assert.equal(isFirestoreIndexError({ code: 'permission-denied', message: 'Missing permissions' }), false);
  assert.equal(isFirestoreNotFoundError({ code: 'not-found', message: 'No document to update' }), true);
  assert.equal(isFirestoreNotFoundError({ code: 'permission-denied', message: 'Missing permissions' }), false);
});
