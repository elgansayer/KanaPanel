import test from 'node:test';
import assert from 'node:assert/strict';
import { scopedStorageKey, type StorageLike } from './profileStorage';
import {
  READING_HISTORY_STORAGE_KEY,
  clearReadingHistory,
  loadReadingHistory,
  recordCompletion,
  sanitizeReadingHistory,
  saveReadingHistory,
  summarizeSession,
  type ReadingHistoryEntry,
} from './readingHistory';

class FakeStorage implements StorageLike {
  values = new Map<string, string>();
  writes = 0;
  getItem(key: string): string | null {
    return this.values.has(key) ? this.values.get(key)! : null;
  }
  setItem(key: string, value: string): void {
    this.writes += 1;
    this.values.set(key, value);
  }
  removeItem(key: string): void {
    this.values.delete(key);
  }
}

test('sanitizeReadingHistory never throws on garbage', () => {
  assert.deepEqual(sanitizeReadingHistory(null), []);
  assert.deepEqual(sanitizeReadingHistory('oops'), []);
  assert.deepEqual(sanitizeReadingHistory(42), []);
  assert.deepEqual(sanitizeReadingHistory({ entries: [] }), []);
  assert.deepEqual(sanitizeReadingHistory([1, 'x', null, { seriesSlug: '', chapterId: 'c', completions: [1] }]), []);
  assert.deepEqual(
    sanitizeReadingHistory([
      { seriesSlug: '  series-a  ', chapterId: ' c1 ', completions: [300, 'bad', -5, 100, 300, Infinity, 200] },
      { seriesSlug: 'series-b', chapterId: '', completions: [1] },
    ]),
    [{ seriesSlug: 'series-a', chapterId: 'c1', completions: [100, 200, 300] }]
  );
});

test('reread keeps the first completion date and adds a second (negative control for append)', () => {
  const first = 1_700_000_000_000;
  const second = first + 86_400_000;
  const started = recordCompletion([], 'series-a', 'c1', first);
  const reread = recordCompletion(started, 'series-a', 'c1', second);
  assert.equal(reread[0].completions.length, 2);
  assert.equal(reread[0].completions[0], first, 'a reread must not rewrite the earlier completion date');
  assert.equal(reread[0].completions[1], second);
  // The input array is not mutated.
  assert.deepEqual(started[0].completions, [first]);
});

test('a repeated or older timestamp is not appended', () => {
  const first = 1_000;
  const second = 2_000;
  const entries: ReadingHistoryEntry[] = [{ seriesSlug: 'series-a', chapterId: 'c1', completions: [first, second] }];
  assert.deepEqual(recordCompletion(entries, 'series-a', 'c1', second)[0].completions, [first, second]);
  assert.deepEqual(recordCompletion(entries, 'series-a', 'c1', 1_500)[0].completions, [first, second]);
});

test('hidden time and a long break are excluded from activeMs', () => {
  const summary = summarizeSession(
    [
      { at: 0, kind: 'open' },
      { at: 1_000, kind: 'page' },
      { at: 3_000, kind: 'hidden' },
      { at: 13_000, kind: 'visible' },
      { at: 14_000, kind: 'panel' },
      { at: 100_000, kind: 'chapter' },
      { at: 101_000, kind: 'panel' },
    ],
    { longBreakMs: 30_000 }
  );
  // Active: 0-1000 (1s) + 1000-3000 (2s) + 13000-14000 (1s) + 100000-101000 (1s).
  // Hidden 3000-13000 and the 86000ms break from 14000-100000 are excluded.
  assert.equal(summary.pagesReached, 1);
  assert.equal(summary.panelsReached, 2);
  assert.equal(summary.chaptersCompleted, 1);
  assert.equal(summary.activeMs, 5_000);
  assert.equal(summary.breaks, 1);
});

test('readAloudMs excludes read-aloud time while hidden', () => {
  const summary = summarizeSession(
    [
      { at: 0, kind: 'open' },
      { at: 1_000, kind: 'speak-start' },
      { at: 3_000, kind: 'hidden' },
      { at: 8_000, kind: 'visible' },
      { at: 10_000, kind: 'speak-stop' },
    ],
    { longBreakMs: 60_000 }
  );
  // Active: 0-1000 (not speaking) + 1000-3000 speaking + 3000-8000 hidden excluded
  // + 8000-10000 speaking = 4000ms read aloud, 5000ms active.
  assert.equal(summary.activeMs, 5_000);
  assert.equal(summary.readAloudMs, 4_000);
});

test('malformed or unsorted session events are handled without throwing', () => {
  const summary = summarizeSession(
    [
      { at: 2_000, kind: 'page' },
      null as unknown as { at: number; kind: 'page' },
      { at: Number.NaN, kind: 'panel' },
      { at: 0, kind: 'open' },
      { at: 1_000, kind: 'not-a-kind' as 'page' },
    ],
    { longBreakMs: 10_000 }
  );
  assert.equal(summary.pagesReached, 1);
  assert.equal(summary.panelsReached, 0);
  assert.equal(summary.activeMs, 2_000);
  assert.equal(summarizeSession(null as unknown as [], { longBreakMs: 1_000 }).activeMs, 0);
});

test('opt-out writes nothing and reads nothing', () => {
  const storage = new FakeStorage();
  const entries: ReadingHistoryEntry[] = [{ seriesSlug: 'series-a', chapterId: 'c1', completions: [10] }];
  saveReadingHistory(storage, 'alice', false, entries);
  assert.equal(storage.writes, 0);
  assert.equal(storage.values.size, 0);
  storage.values.set(scopedStorageKey(READING_HISTORY_STORAGE_KEY, 'alice'), JSON.stringify(entries));
  assert.deepEqual(loadReadingHistory(storage, 'alice', false), []);
});

test('profile scoping uses scopedStorageKey and round-trips enabled history', () => {
  const storage = new FakeStorage();
  const entries = recordCompletion([], 'series-a', 'c1', 5_000);
  saveReadingHistory(storage, 'alice', true, entries);
  const key = scopedStorageKey(READING_HISTORY_STORAGE_KEY, 'alice');
  assert.equal(storage.getItem(key), JSON.stringify(entries));
  assert.deepEqual(loadReadingHistory(storage, 'alice', true), entries);
  assert.deepEqual(loadReadingHistory(storage, 'bob', true), []);
  clearReadingHistory(storage, 'alice');
  assert.equal(storage.getItem(key), null);
});
