import test from 'node:test';
import assert from 'node:assert/strict';
import {
  COMIC_PREFERENCES_STORAGE_KEY,
  loadComicPreferences,
  resolveComicFit,
  resolveComicShowTranslation,
  resolveComicViewMode,
  sanitizeComicPreferences,
  saveComicPreferences,
  setComicPreference,
} from './comicPreferences';
import { scopedStorageKey, type StorageLike } from './profileStorage';

function createMemoryStorage(initial: Record<string, string> = {}): StorageLike & {
  dump: () => Record<string, string>;
} {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    getItem(key) {
      return map.has(key) ? map.get(key)! : null;
    },
    setItem(key, value) {
      map.set(key, value);
    },
    removeItem(key) {
      map.delete(key);
    },
    dump() {
      return Object.fromEntries(map.entries());
    },
  };
}

test('sanitizeComicPreferences drops unsanitised and unknown values (negative control)', () => {
  const result = sanitizeComicPreferences({ viewMode: 'gallery', unknownKey: 'x' });
  assert.equal('viewMode' in result, false);
  assert.equal('unknownKey' in result, false);
  assert.deepEqual(result, {});

  // Garbage inputs never throw and never survive.
  assert.deepEqual(sanitizeComicPreferences(null), {});
  assert.deepEqual(sanitizeComicPreferences(undefined), {});
  assert.deepEqual(sanitizeComicPreferences('panel-lab'), {});
  assert.deepEqual(sanitizeComicPreferences(7), {});
  assert.deepEqual(sanitizeComicPreferences(['panel-lab']), {});
});

test('loadComicPreferences returns {} on corrupt JSON', () => {
  const storage = createMemoryStorage({
    [scopedStorageKey(COMIC_PREFERENCES_STORAGE_KEY, 'uid_alice')]: '{oops',
  });
  assert.deepEqual(loadComicPreferences(storage, 'uid_alice'), {});

  // Non-object JSON payloads are also rejected.
  const arrayStorage = createMemoryStorage({
    [scopedStorageKey(COMIC_PREFERENCES_STORAGE_KEY, 'uid_alice')]: '["panel-lab"]',
  });
  assert.deepEqual(loadComicPreferences(arrayStorage, 'uid_alice'), {});
});

test('loadComicPreferences drops wrong-typed fields and unknown keys', () => {
  const storage = createMemoryStorage({
    [scopedStorageKey(COMIC_PREFERENCES_STORAGE_KEY, 'uid_alice')]: JSON.stringify({
      comic_a: { viewMode: 7, fit: null, showTranslation: 'yes', extra: true },
      comic_b: { viewMode: 'panel-lab', fit: 'fill', showTranslation: true, extra: true },
    }),
  });
  assert.deepEqual(loadComicPreferences(storage, 'uid_alice'), {
    comic_b: { viewMode: 'panel-lab', fit: 'fill', showTranslation: true },
  });
});

test('sanitizeComicPreferences keeps only allowed values', () => {
  assert.deepEqual(
    sanitizeComicPreferences({ viewMode: 'stream', fit: 'whole', showTranslation: false }),
    { viewMode: 'stream', fit: 'whole', showTranslation: false }
  );
});

test('two comics keep different overrides through save and load', () => {
  const storage = createMemoryStorage();
  saveComicPreferences(storage, 'uid_alice', {
    comic_a: { viewMode: 'panel-lab', fit: 'fill', showTranslation: true },
    comic_b: { viewMode: 'stream', fit: 'whole', showTranslation: false },
  });

  assert.deepEqual(loadComicPreferences(storage, 'uid_alice'), {
    comic_a: { viewMode: 'panel-lab', fit: 'fill', showTranslation: true },
    comic_b: { viewMode: 'stream', fit: 'whole', showTranslation: false },
  });

  // Overrides are scoped per profile.
  assert.deepEqual(loadComicPreferences(storage, 'uid_bob'), {});
});

test('a comic without an override falls back to the usual values', () => {
  const bySlug = {
    comic_a: { viewMode: 'panel-lab' as const, fit: 'fill' as const, showTranslation: true },
  };

  assert.equal(resolveComicViewMode(bySlug, 'comic_b', 'stream'), 'stream');
  assert.equal(resolveComicFit(bySlug, 'comic_b', 'whole'), 'whole');
  assert.equal(resolveComicShowTranslation(bySlug, 'comic_b', false), false);

  assert.equal(resolveComicViewMode(bySlug, 'comic_a', 'stream'), 'panel-lab');
  assert.equal(resolveComicFit(bySlug, 'comic_a', 'whole'), 'fill');
  assert.equal(resolveComicShowTranslation(bySlug, 'comic_a', false), true);
});

test('clearing one comic leaves the other override intact', () => {
  const storage = createMemoryStorage();
  setComicPreference(storage, 'uid_alice', 'comic_a', { viewMode: 'panel-lab' });
  setComicPreference(storage, 'uid_alice', 'comic_b', { fit: 'fill' });

  setComicPreference(storage, 'uid_alice', 'comic_a', null);
  assert.deepEqual(loadComicPreferences(storage, 'uid_alice'), {
    comic_b: { fit: 'fill' },
  });

  // An empty sanitised change is also a reset.
  setComicPreference(storage, 'uid_alice', 'comic_b', { viewMode: 'gallery' as never });
  assert.deepEqual(loadComicPreferences(storage, 'uid_alice'), {});
});

test('slugs are sanitised like document ids', () => {
  const storage = createMemoryStorage();
  setComicPreference(storage, 'uid_alice', 'a/b c', { viewMode: 'panel-lab' });
  assert.deepEqual(loadComicPreferences(storage, 'uid_alice'), {
    a_b_c: { viewMode: 'panel-lab' },
  });
  assert.equal(resolveComicViewMode(loadComicPreferences(storage, 'uid_alice'), 'a/b c', 'stream'), 'panel-lab');
});

test('switching between two comics keeps each fit, layout and translation, and resetting A leaves B alone', () => {
  const storage = createMemoryStorage();
  const profile = 'uid_alice';
  setComicPreference(storage, profile, 'comic_a', {
    viewMode: 'panel-lab',
    fit: 'fill',
    showTranslation: true,
  });
  setComicPreference(storage, profile, 'comic_b', {
    viewMode: 'stream',
    fit: 'whole',
    showTranslation: false,
  });

  // Open A, with usual values opposite to its overrides.
  const mapA = loadComicPreferences(storage, profile);
  assert.deepEqual(
    {
      viewMode: resolveComicViewMode(mapA, 'comic_a', 'stream'),
      fit: resolveComicFit(mapA, 'comic_a', 'whole'),
      showTranslation: resolveComicShowTranslation(mapA, 'comic_a', false),
    },
    { viewMode: 'panel-lab', fit: 'fill', showTranslation: true }
  );

  // Switch to B: its own overrides apply, even against opposite usual values.
  const mapB = loadComicPreferences(storage, profile);
  assert.deepEqual(
    {
      viewMode: resolveComicViewMode(mapB, 'comic_b', 'panel-lab'),
      fit: resolveComicFit(mapB, 'comic_b', 'fill'),
      showTranslation: resolveComicShowTranslation(mapB, 'comic_b', true),
    },
    { viewMode: 'stream', fit: 'whole', showTranslation: false }
  );

  // Reset A: it returns to the usual values while B is unchanged.
  setComicPreference(storage, profile, 'comic_a', null);
  const afterReset = loadComicPreferences(storage, profile);
  assert.deepEqual(
    {
      viewMode: resolveComicViewMode(afterReset, 'comic_a', 'stream'),
      fit: resolveComicFit(afterReset, 'comic_a', 'whole'),
      showTranslation: resolveComicShowTranslation(afterReset, 'comic_a', false),
    },
    { viewMode: 'stream', fit: 'whole', showTranslation: false }
  );
  assert.deepEqual(
    {
      viewMode: resolveComicViewMode(afterReset, 'comic_b', 'panel-lab'),
      fit: resolveComicFit(afterReset, 'comic_b', 'fill'),
      showTranslation: resolveComicShowTranslation(afterReset, 'comic_b', true),
    },
    { viewMode: 'stream', fit: 'whole', showTranslation: false }
  );
});

test('stored map is capped at 500 comics, keeping the newest and dropping the oldest', () => {
  const storage = createMemoryStorage();
  const bySlug: Record<string, { viewMode: 'panel-lab' }> = {};
  for (let i = 0; i < 501; i += 1) {
    bySlug[`comic_${i}`] = { viewMode: 'panel-lab' };
  }
  saveComicPreferences(storage, 'uid_alice', bySlug);

  const loaded = loadComicPreferences(storage, 'uid_alice');
  const keys = Object.keys(loaded);
  assert.equal(keys.length, 500);
  assert.equal('comic_0' in loaded, false);
  assert.equal('comic_500' in loaded, true);
});
