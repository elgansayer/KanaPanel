import assert from 'node:assert/strict';
import test from 'node:test';
import { makeSmartCollection, readSmartCollections, writeSmartCollections } from './smartCollections.ts';
import type { StorageLike } from './profileStorage.ts';

class MemoryStorage implements StorageLike {
  values = new Map<string, string>();
  getItem(key: string) { return this.values.get(key) ?? null; }
  setItem(key: string, value: string) { this.values.set(key, value); }
  removeItem(key: string) { this.values.delete(key); }
}

test('smart collections persist per profile and discard invalid filters', () => {
  const storage = new MemoryStorage();
  const item = makeSmartCollection(' Thai practice ', ['language:th', 'bad-tag'], ['th', 'bad code']);
  assert.ok(item);
  writeSmartCollections(storage, 'reader-a', [item]);
  assert.deepEqual(readSmartCollections(storage, 'reader-a'), [{ ...item, tags: ['language:th'], languages: ['th'] }]);
  assert.deepEqual(readSmartCollections(storage, 'reader-b'), []);
  assert.equal(makeSmartCollection('  ', [], []), undefined);
});
