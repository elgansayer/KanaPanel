import assert from 'node:assert/strict';
import test from 'node:test';
import type { SeriesProgressRecord } from '../types/reader';
import { acknowledgeConcurrentReadingWrite, clearPendingReadingPlaces, pendingReadingPlaces, queueReadingPlace, rememberReadingRevision, settleReadingPlace } from './offlineProgress';
import { canApplyProgressWrite } from './readerState';

function store() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
    removeItem: (key: string) => { values.delete(key); },
  };
}
const place = (number: number, revision?: string): SeriesProgressRecord => ({
  seriesSlug: 'comic', lastChapterId: 'chapter_0001', panelId: 'p' + number, panelNumber: number,
  scrollY: 0, readChapters: [], revision,
});

test('a reloaded profile can save its offline position against the last observed cloud revision', () => {
  const disk = store();
  rememberReadingRevision(disk, 'reader-a', 'comic', place(7, 'observed'));
  queueReadingPlace(disk, 'reader-a', place(8));
  assert.equal(pendingReadingPlaces(disk, 'reader-b').size, 0);
  const offline = pendingReadingPlaces(disk, 'reader-a').get('comic')!;
  assert.equal(offline.record.panelNumber, 8);
  assert.equal(canApplyProgressWrite(offline.expectedRevision, place(7, 'observed')), true);
  settleReadingPlace(disk, 'reader-a', offline, true, place(8, 'committed'));
  assert.equal(pendingReadingPlaces(disk, 'reader-a').size, 0);
  assert.equal(queueReadingPlace(disk, 'reader-a', place(9)).expectedRevision, 'committed');
});

test('offline edits never advance their anchor to an edit another device made', () => {
  const disk = store();
  rememberReadingRevision(disk, 'reader-a', 'comic', place(7, 'observed'));
  const first = queueReadingPlace(disk, 'reader-a', place(8));
  rememberReadingRevision(disk, 'reader-a', 'comic', place(12, 'remote'));
  const second = queueReadingPlace(disk, 'reader-a', place(9));
  assert.equal(second.expectedRevision, 'observed');
  assert.equal(canApplyProgressWrite(second.expectedRevision, place(12, 'remote')), false);
  settleReadingPlace(disk, 'reader-a', first, false, place(12, 'remote'));
  assert.equal(pendingReadingPlaces(disk, 'reader-a').size, 0);
});

test('an acknowledgement from this device advances the anchor of a queued newer position', () => {
  const disk = store();
  rememberReadingRevision(disk, 'reader-a', 'comic', place(7, 'observed'));
  const first = queueReadingPlace(disk, 'reader-a', place(8));
  queueReadingPlace(disk, 'reader-a', place(9));
  settleReadingPlace(disk, 'reader-a', first, true, place(8, 'committed'));
  const next = pendingReadingPlaces(disk, 'reader-a').get('comic')!;
  assert.equal(next.expectedRevision, 'committed');
  assert.equal(next.record.panelNumber, 9);
});

test('blocked storage has a profile-scoped fallback which clear-device drops', () => {
  const unavailable = {
    getItem: () => { throw new Error('Access denied'); },
    setItem: () => { throw new Error('Quota exceeded'); },
    removeItem: () => {},
  };
  rememberReadingRevision(unavailable, 'blocked-reader', 'comic', place(2, 'known'));
  queueReadingPlace(unavailable, 'blocked-reader', place(3));
  assert.equal(pendingReadingPlaces(null, 'blocked-reader').get('comic')?.expectedRevision, 'known');
  assert.equal(pendingReadingPlaces(null, 'a-different-reader').size, 0);
  clearPendingReadingPlaces('blocked-reader');
  assert.equal(pendingReadingPlaces(unavailable, 'blocked-reader').size, 0);
});

test('deleting a remote position rejects a pending update to the deleted revision', () => {
  const disk = store();
  rememberReadingRevision(disk, 'reader-a', 'comic', place(7, 'deleted'));
  const pending = queueReadingPlace(disk, 'reader-a', place(8));
  assert.equal(canApplyProgressWrite(pending.expectedRevision, null), false);
  settleReadingPlace(disk, 'reader-a', pending, false, null);
  assert.equal(pendingReadingPlaces(disk, 'reader-a').size, 0);
});

test('an observed deletion changes the baseline for new progress without rebasing pending positions', () => {
  const disk = store();
  rememberReadingRevision(disk, 'reader-a', 'comic', place(7, 'deleted'));
  const pending = queueReadingPlace(disk, 'reader-a', place(8));
  rememberReadingRevision(disk, 'reader-a', 'comic', null);
  assert.equal(pendingReadingPlaces(disk, 'reader-a').get('comic')?.expectedRevision, 'deleted');
  settleReadingPlace(disk, 'reader-a', pending, false, null);
  assert.equal(queueReadingPlace(disk, 'reader-a', place(9)).expectedRevision, null);
});

test('a guest transaction already in flight can advance the exact anchor of a newer account edit', () => {
  const disk = store();
  rememberReadingRevision(disk, 'reader-a', 'comic', place(6, 'original'));
  queueReadingPlace(disk, 'reader-a', place(8));
  acknowledgeConcurrentReadingWrite(disk, 'reader-a', 'another-revision', place(3, 'unrelated'));
  assert.equal(pendingReadingPlaces(disk, 'reader-a').get('comic')?.expectedRevision, 'original');
  acknowledgeConcurrentReadingWrite(disk, 'reader-a', 'original', place(5, 'guest-commit'));
  assert.equal(pendingReadingPlaces(disk, 'reader-a').get('comic')?.expectedRevision, 'guest-commit');
  assert.equal(pendingReadingPlaces(disk, 'reader-a').get('comic')?.record.panelNumber, 8);
});
