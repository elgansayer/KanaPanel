import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clearProfileStorage,
  GUEST_PROFILE_ID,
  normalizeProfileId,
  readScopedStorage,
  resolveApiUrl,
  sanitizeApiBaseUrl,
  scopedStorageKey,
  writeScopedStorage,
  type StorageLike,
} from './profileStorage';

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

test('normalizeProfileId sanitizes valid UIDs and defaults empty/unsafe input to guest', () => {
  assert.equal(normalizeProfileId(null), GUEST_PROFILE_ID);
  assert.equal(normalizeProfileId(undefined), GUEST_PROFILE_ID);
  assert.equal(normalizeProfileId(''), GUEST_PROFILE_ID);
  assert.equal(normalizeProfileId('   '), GUEST_PROFILE_ID);
  assert.equal(normalizeProfileId('user_ABC-123'), 'user_ABC-123');
  assert.equal(normalizeProfileId('uid/with..bad:chars'), 'uidwithbadchars');
});

test('scopedStorageKey strictly separates guest and multiple signed-in profiles', () => {
  const base = 'kanapanel.bookmarks.v1';
  const kGuest = scopedStorageKey(base, 'guest');
  const kUserA = scopedStorageKey(base, 'uid_alice');
  const kUserB = scopedStorageKey(base, 'uid_bob');

  assert.notEqual(kGuest, kUserA);
  assert.notEqual(kUserA, kUserB);
  assert.equal(kGuest, 'kanapanel.bookmarks.v1::guest');
  assert.equal(kUserA, 'kanapanel.bookmarks.v1::uid_alice');
});

test('readScopedStorage migrates legacy unscoped data ONLY for guest and never leaks to signed-in users', () => {
  const storage = createMemoryStorage({
    'kanapanel.settings.v1': '{"fontSize":40}',
  });

  // Signed-in user should NOT inherit unscoped legacy guest data
  assert.equal(readScopedStorage(storage, 'kanapanel.settings.v1', 'uid_alice'), null);

  // Guest migrates legacy value cleanly
  assert.equal(readScopedStorage(storage, 'kanapanel.settings.v1', 'guest'), '{"fontSize":40}');
  assert.equal(storage.getItem('kanapanel.settings.v1::guest'), '{"fontSize":40}');
});

test('clearProfileStorage deletes only the target profile data and leaves other profiles intact', () => {
  const storage = createMemoryStorage();
  const keys = ['kanapanel.settings.v1', 'kanapanel.bookmarks.v1'];

  writeScopedStorage(storage, keys[0], 'uid_alice', '{"theme":"sepia"}');
  writeScopedStorage(storage, keys[1], 'uid_alice', '[{"id":"a1"}]');
  writeScopedStorage(storage, keys[0], 'uid_bob', '{"theme":"yellow-black"}');
  writeScopedStorage(storage, keys[1], 'guest', '[{"id":"g1"}]');

  clearProfileStorage(storage, 'uid_alice', keys);

  assert.equal(readScopedStorage(storage, keys[0], 'uid_alice'), null);
  assert.equal(readScopedStorage(storage, keys[1], 'uid_alice'), null);
  assert.equal(readScopedStorage(storage, keys[0], 'uid_bob'), '{"theme":"yellow-black"}');
  assert.equal(readScopedStorage(storage, keys[1], 'guest'), '[{"id":"g1"}]');
});

test('sanitizeApiBaseUrl and resolveApiUrl allow HTTPS and localhost while blocking unsafe origins', () => {
  assert.equal(sanitizeApiBaseUrl(''), '');
  assert.equal(sanitizeApiBaseUrl('https://api.kanapanel.app/'), 'https://api.kanapanel.app');
  assert.equal(sanitizeApiBaseUrl('http://localhost:3000/'), 'http://localhost:3000');
  assert.equal(sanitizeApiBaseUrl('http://insecure-remote.example.com'), '');
  assert.equal(sanitizeApiBaseUrl('javascript:alert(1)'), '');

  assert.equal(resolveApiUrl('/api/bootstrap', ''), '/api/bootstrap');
  assert.equal(
    resolveApiUrl('/api/bootstrap', 'https://api.kanapanel.app/'),
    'https://api.kanapanel.app/api/bootstrap'
  );
  assert.equal(
    resolveApiUrl('api/tts/speak', 'https://api.kanapanel.app'),
    'https://api.kanapanel.app/api/tts/speak'
  );
  assert.equal(resolveApiUrl('https://cdn.example.com/p1.webp', 'https://api.kanapanel.app'), 'https://cdn.example.com/p1.webp');
  assert.equal(resolveApiUrl('//evil.example.com/steal', 'https://api.kanapanel.app'), '');
  assert.equal(resolveApiUrl('javascript:alert(1)', 'https://api.kanapanel.app'), '');
});
