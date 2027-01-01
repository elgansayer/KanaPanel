import assert from 'node:assert/strict';
import test from 'node:test';
import type { SeriesProgressRecord } from '../types/reader';
import { rememberProgressRevision, resumeLocalPlace, savedProgressRevision } from './offlineProgress';
import { sanitizeProgress } from './readerState';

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
});
