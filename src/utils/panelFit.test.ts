import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bubbleZoom, fitPanel } from './panelFit.ts';

const phone = { width: 390, height: 780 };

test('a whole panel is as large as the room allows', () => {
  assert.deepEqual(fitPanel({ width: 780, height: 390 }, phone, false), { width: 390, height: 195 });
  assert.deepEqual(fitPanel({ width: 400, height: 1600 }, phone, false), { width: 195, height: 780 });
  assert.deepEqual(fitPanel({ width: 50, height: 50 }, phone, false), { width: 150, height: 150 });
  assert.deepEqual(fitPanel({ width: 0, height: 0 }, phone, false), { width: 0, height: 0 });
});

test('filling covers the room, within reason', () => {
  assert.deepEqual(fitPanel({ width: 780, height: 780 }, phone, true), { width: 780, height: 780 });
  assert.deepEqual(fitPanel({ width: 3900, height: 390 }, phone, true), { width: 1170, height: 117 });
});

test('an enlarged bubble fits the room', () => {
  const panel = { width: 390, height: 390 };
  assert.equal(bubbleZoom({ widthPct: 50, heightPct: 10 }, panel, phone), 1.7);
  assert.equal(bubbleZoom({ widthPct: 5, heightPct: 5 }, panel, phone), 5);
  assert.equal(bubbleZoom({ widthPct: 100, heightPct: 100 }, panel, phone), 1);
});
