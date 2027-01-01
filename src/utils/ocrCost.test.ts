import assert from 'node:assert/strict';
import test from 'node:test';
import { estimateOcrCostUsd, parseOcrModelRates } from './ocrCost';

test('OCR cost estimates use configured per-million token rates and preserve unknowns', () => {
  const rates = parseOcrModelRates('{"model-a":{"input":1,"output":2},"bad":{"input":-1,"output":2}}');
  assert.deepEqual(rates, { 'model-a': { inputUsdPerMillion: 1, outputUsdPerMillion: 2 } });
  assert.equal(estimateOcrCostUsd({ 'model-a': { calls: 2, inputTokens: 1_000_000, outputTokens: 500_000, knownUsageCalls: 2 } }, rates), 2);
  assert.equal(estimateOcrCostUsd({ 'model-a': { calls: 2, inputTokens: 1_000_000, outputTokens: 500_000, knownUsageCalls: 1 } }, rates), null);
  assert.equal(estimateOcrCostUsd({ 'model-b': { calls: 1, inputTokens: 1, outputTokens: 1, knownUsageCalls: 1 } }, rates), null);
  assert.deepEqual(parseOcrModelRates('invalid'), {});
});
