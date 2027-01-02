import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  aggregateMetrics,
  characterErrorRate,
  computeIoU,
  evaluatePageDetection,
  readingOrderAccuracy,
  type PageFixtureSpec,
} from './bubbleDetectionMetrics.ts';

describe('bubbleDetectionMetrics', () => {
  it('computes IoU accurately for identical, partial, and disjoint boxes', () => {
    const a = { x: 0.1, y: 0.1, width: 0.2, height: 0.2 };
    assert.equal(computeIoU(a, a), 1);
    assert.equal(computeIoU(a, { x: 0.6, y: 0.6, width: 0.2, height: 0.2 }), 0);
    const half = computeIoU(a, { x: 0.2, y: 0.1, width: 0.2, height: 0.2 });
    assert.ok(half > 0.3 && half < 0.35, `expected ~0.33, got ${half}`);
  });

  it('scores normalized CER and Kendall reading-order accuracy', () => {
    assert.equal(characterErrorRate('あ、雨だ！', 'あ雨だ'), 0);
    assert.ok(characterErrorRate('cat', 'car') > 0.3);
    assert.equal(readingOrderAccuracy([[0, 0], [1, 1], [2, 2]]), 1);
    assert.equal(readingOrderAccuracy([[0, 2], [1, 1], [2, 0]]), 0);
  });

  it('reports missed regions, crop truncation, false positives, and reading order', () => {
    const fixture: PageFixtureSpec = {
      id: 'eval-overlap',
      split: 'evaluation',
      layout: 'overlapping-bubbles',
      script: 'en',
      direction: 'horizontal',
      regions: [
        { id: 'r1', text: 'Wait up!', bbox: { x: 0.1, y: 0.1, width: 0.3, height: 0.2 }, kind: 'bubble', order: 0 },
        { id: 'r2', text: 'Coming!', bbox: { x: 0.5, y: 0.1, width: 0.3, height: 0.2 }, kind: 'bubble', order: 1 },
        { id: 'r3', text: 'Later...', bbox: { x: 0.1, y: 0.6, width: 0.3, height: 0.2 }, kind: 'caption', order: 2 },
      ],
    };
    const res = evaluatePageDetection(fixture, [
      // Slightly truncated match for r2 first (reversed order)
      { text: 'Comin', bbox: { x: 0.5, y: 0.1, width: 0.22, height: 0.2 } },
      // Exact match for r1 second
      { text: 'Wait up!', bbox: { x: 0.1, y: 0.1, width: 0.3, height: 0.2 } },
      // False positive
      { text: 'noise', bbox: { x: 0.7, y: 0.7, width: 0.1, height: 0.1 } },
    ]);
    assert.equal(res.tp, 2);
    assert.equal(res.fp, 1);
    assert.equal(res.fn, 1);
    assert.equal(res.truncationRate, 0.5);
    assert.equal(res.readingOrderAccuracy, 0);
    assert.ok(res.missedTextRate > 0.3);

    const summary = aggregateMetrics([res]);
    assert.equal(summary.pages, 1);
    assert.ok(Math.abs(summary.recall - res.recall) < 1e-4);
  });
});
