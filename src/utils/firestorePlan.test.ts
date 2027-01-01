import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canStorePanelsDoc,
  chunkUniqueIds,
  hasSettingsChanged,
  isFirestoreIndexError,
  keepRecentSettings,
  isFirestoreNotFoundError,
  isFirestorePermissionDeniedError,
  mergePaginatedById,
  planSeriesPublishBatches,
  retryTransientFirestoreWrite,
  shouldSyncProgressToCloud,
  UpsertQueue,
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
    data_url: `/data/processed/sample-series/chapter_${num}/data.json`,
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
    seriesSlug: 'sample-series',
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
    seriesSlug: 'sample-series',
    chapters: [makeChapter(1, false), makeChapter(1, true)],
  });
  assert.equal(batches.length, 1);
  assert.equal(batches[0].length, 2); // series + single chapter_0001
});

test('retryTransientFirestoreWrite retries transient failures with a fresh operation', async () => {
  let attempts = 0;
  const delays: number[] = [];
  const result = await retryTransientFirestoreWrite(
    async () => {
      attempts += 1;
      if (attempts < 3) throw Object.assign(new Error('temporary'), { code: 'firestore/unavailable' });
      return 'saved';
    },
    { wait: async (milliseconds) => { delays.push(milliseconds); } }
  );

  assert.equal(result, 'saved');
  assert.equal(attempts, 3);
  assert.deepEqual(delays, [200, 400]);
});

test('retryTransientFirestoreWrite leaves permanent failures alone', async () => {
  let attempts = 0;
  const error = Object.assign(new Error('denied'), { code: 'permission-denied' });
  await assert.rejects(
    retryTransientFirestoreWrite(async () => {
      attempts += 1;
      throw error;
    }, { wait: async () => {} }),
    (received) => received === error
  );
  assert.equal(attempts, 1);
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
  assert.equal(hasSettingsChanged(DEFAULT_SETTINGS, { ...DEFAULT_SETTINGS, panelSwipeNext: 'right' }), true);
  assert.equal(hasSettingsChanged(DEFAULT_SETTINGS, { ...DEFAULT_SETTINGS, selectableText: true }), true);
  assert.equal(hasSettingsChanged(DEFAULT_SETTINGS, { ...DEFAULT_SETTINGS, pageFit: 'page' }), true);
  for (const setting of [
    'showIpa', 'wordIpa', 'sentenceIpa', 'showPronunciationGuide', 'wordPronunciationGuide', 'sentencePronunciationGuide',
  ] as const) {
    assert.equal(hasSettingsChanged(DEFAULT_SETTINGS, { ...DEFAULT_SETTINGS, [setting]: !DEFAULT_SETTINGS[setting] }), true);
  }
  assert.equal(hasSettingsChanged(DEFAULT_SETTINGS, { ...DEFAULT_SETTINGS, pronunciationStroke: 4 }), true);
  assert.equal(hasSettingsChanged(DEFAULT_SETTINGS, { ...DEFAULT_SETTINGS, fontWeight: 700 }), true);
  assert.equal(hasSettingsChanged(DEFAULT_SETTINGS, { ...DEFAULT_SETTINGS, wordTypeColours: { noun: 'green' } }), true);
  assert.equal(hasSettingsChanged(DEFAULT_SETTINGS, { ...DEFAULT_SETTINGS, wordTypeColours: {} }), false);
});

test('recent word colour edits reconcile separately for each type', () => {
  const before = { ...DEFAULT_SETTINGS, wordTypeColours: { noun: 'green' } } as const;
  const now = { ...DEFAULT_SETTINGS, wordTypeColours: { verb: 'none' } } as const;
  const account = { ...DEFAULT_SETTINGS, wordTypeColours: { noun: 'orange', particle: 'blue' } } as const;
  assert.deepEqual(keepRecentSettings(before, now, account).wordTypeColours, { verb: 'none', particle: 'blue' });
});

test('shouldSyncProgressToCloud skips tiny scroll jitter and no-op writes', () => {
  const prev = {
    seriesSlug: 'sample-series',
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

test('Firestore error classifiers detect index, not-found, and permission-denied errors accurately', () => {
  assert.equal(isFirestoreIndexError({ code: 'failed-precondition', message: 'The query requires an index' }), true);
  assert.equal(isFirestoreIndexError({ code: 'permission-denied', message: 'Missing permissions' }), false);
  assert.equal(isFirestoreNotFoundError({ code: 'not-found', message: 'No document to update' }), true);
  assert.equal(isFirestoreNotFoundError({ code: 'permission-denied', message: 'Missing permissions' }), false);
  assert.equal(
    isFirestorePermissionDeniedError({ code: 'permission-denied', message: 'Missing or insufficient permissions' }),
    true
  );
  assert.equal(isFirestorePermissionDeniedError({ code: 'not-found', message: 'No document to update' }), false);
});

test('chunkUniqueIds deduplicates IDs and respects Firestore 30-item in-query ceiling', () => {
  const ids = Array.from({ length: 65 }, (_, i) => `ch_${i}`);
  ids.push('ch_0', 'ch_1', '');
  const chunks = chunkUniqueIds(ids);
  assert.equal(chunks.length, 3);
  assert.equal(chunks[0].length, 30);
  assert.equal(chunks[1].length, 30);
  assert.equal(chunks[2].length, 5);
  assert.deepEqual(chunkUniqueIds(['a', 'a', 'b'], 100), [['a', 'b']]);
});


test('settings changed before the account answers are kept, the rest comes from the account', () => {
  const before = { ...DEFAULT_SETTINGS };
  const now = { ...before, showTranslation: !before.showTranslation };
  const account = { ...before, fontSize: 40, showTranslation: before.showTranslation };
  assert.deepEqual(keepRecentSettings(before, now, account), { ...account, showTranslation: now.showTranslation });
  assert.deepEqual(keepRecentSettings(before, before, account), account);
});

/** A database that, like Firestore without a connection, answers only when `sync` runs. */
function offlineDatabase(exists: boolean) {
  const queue: (() => void)[] = [];
  const db = { exists, value: exists ? 'old' : '', log: [] as string[] };
  const send = (kind: 'create' | 'update', value: string) => () =>
    new Promise<void>((resolve, reject) => {
      db.log.push(`${kind} ${value}`);
      queue.push(() => {
        if ((kind === 'create') === db.exists) {
          reject(Object.assign(new Error(kind), { code: kind === 'create' ? 'permission-denied' : 'not-found' }));
          return;
        }
        db.exists = true;
        db.value = value;
        resolve();
      });
    });
  return {
    db,
    write: (value: string) => ({ create: send('create', value), update: send('update', value) }),
    sync: async () => {
      while (queue.length > 0) {
        queue.shift()!();
        await new Promise((resolve) => setImmediate(resolve));
      }
    },
  };
}

test('places saved without a connection are created once and never roll back', async () => {
  for (const exists of [false, true]) {
    const { db, write, sync } = offlineDatabase(exists);
    const upserts = new UpsertQueue(new Set());
    const saves = ['p1', 'p2', 'p3'].map((v) => upserts.upsert('progress/a', write(v), true));
    assert.deepEqual(db.log, ['create p1', 'update p2', 'update p3']);
    await sync();
    await Promise.all(saves);
    assert.equal(db.value, 'p3', exists ? 'known from an earlier session' : 'new comic');
    assert.equal(db.log.filter((l) => l.startsWith('create')).length, 1);
  }
});

test('a missing document is created, and a word deleted offline does not come back', async () => {
  const { db, write, sync } = offlineDatabase(false);
  const known = new Set(['island/a']);
  const upserts = new UpsertQueue(known);
  const first = upserts.upsert('island/a', write('v1'), true);
  await sync();
  await first;
  assert.deepEqual([db.log, db.value], [['update v1', 'create v1'], 'v1']);

  const other = offlineDatabase(true);
  known.clear();
  const late = upserts.upsert('island/b', other.write('v1'), true);
  upserts.deleted('island/b');
  await other.sync();
  await late;
  assert.deepEqual(other.db.log, ['create v1']);
  assert.equal(known.has('island/b'), false);
});
