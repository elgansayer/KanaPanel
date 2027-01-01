import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { SeriesProgressRecord } from '../types/reader';
import { parsePendingProgress, pendingPlace } from './pendingProgress';

const cloud: SeriesProgressRecord = {
  seriesSlug: 'story', lastChapterId: 'c1', panelId: 'p7', panelNumber: 7, readChapters: ['older'], scrollY: 30, revision: 'r17',
};

test('an offline panel remains pending across a reload with the exact observed account revision', () => {
  const record = { ...cloud, panelId: 'p8', panelNumber: 8, readChapters: ['local'] };
  const restored = parsePendingProgress(JSON.stringify({ story: { expectedRevision: 'r17', record } }));
  assert.equal(restored.story.expectedRevision, 'r17');
  const place = pendingPlace(cloud, restored.story);
  assert.equal(place?.panelId, 'p8');
  assert.deepEqual(place?.readChapters, ['older', 'local']);
  assert.equal(pendingPlace({ ...cloud, revision: 'r18', panelId: 'p6' }, restored.story), undefined);
});

test('a pending place observed without an account document cannot overwrite an existing document', () => {
  const restored = parsePendingProgress(JSON.stringify({ story: { expectedRevision: null, record: cloud } }));
  assert.equal(pendingPlace(cloud, restored.story), undefined);
  assert.deepEqual(parsePendingProgress('{'), {});
  assert.deepEqual(parsePendingProgress(JSON.stringify({ '../story': { expectedRevision: 'r17', record: cloud } })), {});
});
