import assert from 'node:assert/strict';
import test from 'node:test';
import { estimateOcrCostUsd, parseOcrModelRates, recordOcrModelCall, recordOcrModelUsage } from './ocrCost';

test('OCR cost estimates use configured per-million token rates and preserve unknowns', () => {
  const rates = parseOcrModelRates('{"model-a":{"input":1,"output":2},"bad":{"input":-1,"output":2}}');
  assert.deepEqual(rates, { 'model-a': { inputUsdPerMillion: 1, outputUsdPerMillion: 2 } });
  assert.equal(estimateOcrCostUsd({ 'model-a': { calls: 2, inputTokens: 1_000_000, outputTokens: 500_000, knownUsageCalls: 2 } }, rates), 2);
  assert.equal(estimateOcrCostUsd({ 'model-a': { calls: 2, inputTokens: 1_000_000, outputTokens: 500_000, knownUsageCalls: 1 } }, rates), null);
  assert.equal(estimateOcrCostUsd({ 'model-b': { calls: 1, inputTokens: 1, outputTokens: 1, knownUsageCalls: 1 } }, rates), null);
  assert.deepEqual(parseOcrModelRates('invalid'), {});
});

test('OCR usage accounting counts every attempt and keeps missing token usage unknown', () => {
  const usage: Record<string, { calls: number; inputTokens: number; outputTokens: number; knownUsageCalls: number }> = {};
  recordOcrModelCall(usage, 'model-a');
  recordOcrModelUsage(usage, 'model-a', 400, 60);
  recordOcrModelCall(usage, 'model-a');
  recordOcrModelUsage(usage, 'model-a', undefined, undefined);
  assert.deepEqual(usage['model-a'], { calls: 2, inputTokens: 400, outputTokens: 60, knownUsageCalls: 1 });
  assert.equal(estimateOcrCostUsd(usage, { 'model-a': { inputUsdPerMillion: 1, outputUsdPerMillion: 2 } }), null);
});
