import assert from 'node:assert/strict';
import test from 'node:test';
import type { SeriesProgressRecord } from '../types/reader';
import { acknowledgeConcurrentReadingWrite, clearPendingReadingPlaces, pendingReadingPlaces, queueReadingPlace, rememberProgressRevision, rememberReadingRevision, resumeLocalPlace, savedProgressRevision, settleReadingPlace } from './offlineProgress';
import { canApplyProgressWrite, sanitizeProgress } from './readerState';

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

const online: SeriesProgressRecord = {
  seriesSlug: 'comic', lastChapterId: 'chapter-one', panelId: 'panel-7', panelNumber: 7,
  scrollY: 0, readChapters: ['previous'], updatedAt: 600, revision: 'account-7',
};
const offline = {
  seriesSlug: 'comic', chapterId: 'chapter-one', panelId: 'panel-8', panelNumber: 8,
  scrollY: 0, readChapters: [], updatedAt: 700, baseRevision: 'account-7',
};

test('an offline move survives a fresh session with the same account revision', () => {
  const restored = sanitizeProgress(JSON.parse(JSON.stringify(offline)));
  const place = resumeLocalPlace(restored, online, false);
  assert.equal(place.panelNumber, 8);
  assert.equal(place.revision, 'account-7');
  assert.deepEqual(place.readChapters, ['previous']);
  assert.equal(resumeLocalPlace({ ...offline, updatedAt: 500 }, online, false).panelNumber, 8, 'revision matches even if local clocks differ');
});

test('a newer account revision and old unverified cache both keep the account place', () => {
  const otherDevice = { ...online, panelId: 'panel-6', panelNumber: 6, revision: 'account-6' };
  assert.equal(resumeLocalPlace(offline, otherDevice, false), otherDevice);
  assert.equal(resumeLocalPlace(offline, otherDevice, true), otherDevice);
  assert.equal(resumeLocalPlace({ ...offline, baseRevision: undefined }, online, false), online);
  assert.equal(resumeLocalPlace({ ...offline, seriesSlug: 'another-comic' }, online, false), online);
  assert.equal(resumeLocalPlace({ ...offline, baseRevision: undefined }, online, true).panelNumber, 8);
});

test('only known revisions are remembered, separately for each local profile and comic', () => {
  const values = new Map<string, string>();
  const storage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
    removeItem: (key: string) => { values.delete(key); },
  };
  rememberProgressRevision(storage, 'reader-one', online);
  assert.equal(savedProgressRevision(storage, 'reader-one', 'comic'), 'account-7');
  assert.equal(savedProgressRevision(storage, 'reader-two', 'comic'), undefined);
  assert.equal(savedProgressRevision(storage, 'reader-one', 'another-comic'), undefined);
  rememberProgressRevision(storage, 'reader-one', { ...online, revision: undefined, updatedAt: undefined });
  assert.equal(savedProgressRevision(storage, 'reader-one', 'comic'), 'account-7');
  assert.equal(queueReadingPlace(storage, 'reader-one', place(8)).expectedRevision, 'account-7');
  rememberReadingRevision(storage, 'reader-one', 'comic', null);
  assert.equal(pendingReadingPlaces(storage, 'reader-one').get('comic')?.expectedRevision, 'account-7');
  clearPendingReadingPlaces('reader-one', storage);
  assert.equal(savedProgressRevision(storage, 'reader-one', 'comic'), undefined);
});
