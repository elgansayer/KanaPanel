import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bubbleCrop } from './bubbleCrop.ts';

test('converts a panel-relative box from 0..1000 to image pixels', () => {
  assert.deepEqual(bubbleCrop(400, 200, [100, 250, 600, 750]), {
    x: 100, y: 20, width: 200, height: 100,
  });
});

test('rounds outward to include pixels partly covered by the box', () => {
  assert.deepEqual(bubbleCrop(17, 11, [100, 150, 220, 175]), {
    x: 2, y: 1, width: 1, height: 2,
  });
});

test('clamps the crop to the image', () => {
  assert.deepEqual(bubbleCrop(40, 20, [-200, -100, 1100, 1200]), {
    x: 0, y: 0, width: 40, height: 20,
  });
  assert.deepEqual(bubbleCrop(40, 20, [500, -100, 1100, 250]), {
    x: 0, y: 10, width: 10, height: 10,
  });
  assert.equal(bubbleCrop(40, 20, [100, -200, 200, -100]), null);
  assert.equal(bubbleCrop(40, 20, [1000, 200, 1200, 300]), null);
});

test('rejects missing, malformed, inverted and zero-area boxes', () => {
  assert.equal(bubbleCrop(40, 20), null);
  assert.equal(bubbleCrop(40, 20, null), null);
  assert.equal(bubbleCrop(40, 20, [100, 200, 300]), null);
  assert.equal(bubbleCrop(40, 20, [NaN, 200, 300, 400]), null);
  assert.equal(bubbleCrop(40, 20, [100, 200, 300, Infinity]), null);
  assert.equal(bubbleCrop(40, 20, [100, 201, 300, 200]), null);
  assert.equal(bubbleCrop(40, 20, [101, 200, 100, 300]), null);
  assert.equal(bubbleCrop(40, 20, [101, 200, 101, 300]), null);
  assert.equal(bubbleCrop(40, 20, [100, 201, 300, 201]), null);
});

test('rejects invalid image sizes', () => {
  assert.equal(bubbleCrop(0, 20, [100, 200, 300, 400]), null);
  assert.equal(bubbleCrop(40, -1, [100, 200, 300, 400]), null);
  assert.equal(bubbleCrop(Infinity, 20, [100, 200, 300, 400]), null);
  assert.equal(bubbleCrop(40, 20.5, [100, 200, 300, 400]), null);
});
