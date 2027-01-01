import test from 'node:test';
import assert from 'node:assert/strict';
import { pagePreloadConfig } from './pagePreload';

test('pagePreloadConfig is off by default and reads a bounded depth from the address', () => {
  assert.equal(pagePreloadConfig(''), null);
  assert.equal(pagePreloadConfig('?other=1'), null);
  assert.equal(pagePreloadConfig('?pagePreloadDepth=0'), null);
  assert.equal(pagePreloadConfig('?pagePreloadDepth=9'), null);
  assert.equal(pagePreloadConfig('?pagePreloadDepth=abc'), null);
  assert.deepEqual(pagePreloadConfig('?pagePreloadDepth=2'), { depth: 2, cancel: false });
  assert.deepEqual(pagePreloadConfig('?pagePreloadDepth=4&pagePreloadCancel=1'), { depth: 4, cancel: true });
});
