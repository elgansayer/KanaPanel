import assert from 'node:assert/strict';
import test from 'node:test';
import type { LanguageIslandItem, MangaBookmark, SeriesEntry } from '../types/reader';
import { hasProfileData, mergeGuestProfile, mergePlace, type ProfileData } from './guestProfile';

const EMPTY: ProfileData = { words: [], bookmarks: [], places: {}, lastPlace: null, comics: [] };
const word = (id: string, savedAt: number, translation: string) => ({ id, savedAt, translation }) as LanguageIslandItem;
const mark = (id: string, savedAt: number) => ({ id, savedAt }) as MangaBookmark;
const place = (slug: string, chapter: string, readChapters: string[], updatedAt?: number) =>
  ({ seriesSlug: slug, lastChapterId: chapter, scrollY: 0, readChapters, updatedAt });

const account: ProfileData = {
  words: [word('cat', 5, 'cat'), word('dog', 1, 'old')],
  bookmarks: [mark('b1', 1)],
  places: { a: place('a', 'c3', ['c1', 'c2'], 50), b: place('b', 'c1', [], 10) },
  lastPlace: { seriesSlug: 'a', chapterId: 'c3', scrollY: 0, readChapters: [], updatedAt: 50 },
  comics: [{ series_slug: 'a' } as SeriesEntry],
};
const guest: ProfileData = {
  words: [word('cat', 2, 'older'), word('dog', 9, 'dog'), word('sun', 7, 'sun')],
  bookmarks: [mark('b2', 2), mark('b1', 1)],
  places: { a: place('a', 'c1', ['c1', 'c9'], 20), b: place('b', 'c2', ['c1'], 90), c: place('c', 'c1', []) },
  lastPlace: { seriesSlug: 'b', chapterId: 'c2', scrollY: 0, readChapters: [], updatedAt: 90 },
  comics: [{ series_slug: 'a' } as SeriesEntry, { series_slug: 'b' } as SeriesEntry],
};

test('signing in adds the guest\'s things to the account: the newest wins and nothing is doubled', () => {
  const merged = mergeGuestProfile(account, guest);
  assert.deepEqual(merged.words.map((w) => [w.id, w.translation]), [['dog', 'dog'], ['sun', 'sun'], ['cat', 'cat']]);
  assert.deepEqual(merged.bookmarks.map((b) => b.id), ['b2', 'b1']);
  assert.deepEqual([merged.places.a.lastChapterId, merged.places.a.readChapters], ['c3', ['c1', 'c2', 'c9']]);
  assert.equal(merged.places.b.lastChapterId, 'c2');
  assert.equal(merged.places.c.lastChapterId, 'c1');
  assert.equal(merged.lastPlace?.seriesSlug, 'b');
  assert.deepEqual(merged.comics.map((c) => c.series_slug), ['a', 'b']);
  // Stopped before the guest's copy was removed, and done again
  assert.deepEqual(mergeGuestProfile(merged, guest), merged);
});

test('an empty guest profile is recognized, and a place without a time loses to a dated one', () => {
  assert.equal(hasProfileData(EMPTY), false);
  assert.equal(hasProfileData({ ...EMPTY, words: guest.words }), true);
  assert.deepEqual(mergeGuestProfile(account, EMPTY).places, account.places);
  assert.equal(mergePlace(place('a', 'c5', [], 1), place('a', 'c1', [])).lastChapterId, 'c5');
  assert.equal(mergePlace(null, place('a', 'c1', [])).lastChapterId, 'c1');
});
