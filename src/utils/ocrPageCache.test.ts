import assert from 'node:assert/strict';
import test from 'node:test';
import { isNearlyBlankPage, OcrPageCache } from './ocrPageCache';

test('OCR cache expires entries and evicts the least recently used entry at capacity', () => {
  let now = 0;
  const cache = new OcrPageCache<string>(2, 10, () => now);
  cache.set('a', 'one');
  cache.set('b', 'two');
  assert.equal(cache.get('a'), 'one');
  cache.set('c', 'three');
  assert.equal(cache.get('b'), undefined);
  assert.equal(cache.get('a'), 'one');
  now = 10;
  assert.equal(cache.get('a'), undefined);
});

test('blank page check only accepts near-uniform black or white samples', () => {
  assert.equal(isNearlyBlankPage(new Uint8Array(64 * 64).fill(255)), true);
  assert.equal(isNearlyBlankPage(new Uint8Array(64 * 64).fill(0)), true);
  const page = new Uint8Array(64 * 64).fill(255);
  page[100] = 80;
  assert.equal(isNearlyBlankPage(page), false);
  page[100] = 0;
  assert.equal(isNearlyBlankPage(page), false, 'even one opposite pixel can belong to a small caption');
  page[100] = 254;
  assert.equal(isNearlyBlankPage(page), true);
  assert.equal(isNearlyBlankPage(new Uint8Array()), false);
});
