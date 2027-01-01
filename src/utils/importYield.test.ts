import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { summarizeHeartbeat, yieldToMainThread } from './importYield.ts';

describe('importYield', () => {
  it('yields a macrotask so pending timer/pause callbacks run between saves', async () => {
    const order: string[] = [];
    setTimeout(() => order.push('pause-click'), 0);
    order.push('save-1');
    await yieldToMainThread();
    order.push('save-2');
    assert.deepEqual(order, ['save-1', 'pause-click', 'save-2']);
  });

  it('computes untruncated per-phase percentiles and top gaps', () => {
    const summary = summarizeHeartbeat({
      identifying: [
        { gapMs: 95, endedAt: 100, phase: 'identifying' },
        { gapMs: 102, endedAt: 202, phase: 'identifying' },
      ],
      saving: [
        { gapMs: 100, endedAt: 300, phase: 'saving' },
        { gapMs: 110, endedAt: 410, phase: 'saving' },
        { gapMs: 420.555, endedAt: 830, phase: 'saving' },
      ],
    });
    assert.equal(summary.maxGapMs, 420.56);
    assert.equal(summary.maxGapPhase, 'saving');
    assert.equal(summary.phases.saving.ticks, 3);
    assert.equal(summary.phases.saving.over100msCount, 2);
    assert.equal(summary.phases.saving.p50Ms, 110);
    assert.equal(summary.phases.saving.p95Ms, 420.56);
    assert.equal(summary.phases.identifying.over100msCount, 1);
    assert.equal(summary.worstGaps[0].phase, 'saving');
  });
});
