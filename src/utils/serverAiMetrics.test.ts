import assert from 'node:assert/strict';
import test from 'node:test';
import { coalesceInFlight } from './cacheKeys';
import { ServerAiMetrics } from './serverAiMetrics';
import { lineTranslationBatchKey } from './serverTranslationCache';

test('reports aggregate usage, cache activity, fallback attempts and server cost per completed OCR page', async () => {
  const metrics = new ServerAiMetrics();
  metrics.cache('ocr', 'hit');
  metrics.retryOcrPage();
  metrics.cache('ocrPage', 'blank');
  metrics.cache('lines', 'miss', 2);
  metrics.cache('lines', 'coalesced', 2);
  await assert.rejects(metrics.run(
    { feature: 'ocr', model: 'gemini-helium' },
    async () => ({ usage: { total_input_tokens: 1000, total_cached_tokens: 100, total_output_tokens: 200, total_thought_tokens: 50 } }),
    () => { throw new Error('could not read result'); },
  ));
  const reply = { usage: { total_input_tokens: 1000, total_output_tokens: 100, total_thought_tokens: 20 }, text: 'private comic dialogue' };
  await metrics.run({ feature: 'ocr', model: 'gemini-3.5-flash-lite', fallback: true }, async () => reply, (value) => value.text);
  await metrics.run({ feature: 'ocr', model: 'gemini-helium', keyOwner: 'reader' }, async () => reply, (value) => value.text);

  const report = metrics.takeReport()!;
  assert.deepEqual(report.cache.lines, { hit: 0, miss: 2, coalesced: 2, dictionary: 0, blank: 0 });
  assert.equal(report.attempts[0].failed, 1);
  assert.equal(report.attempts[0].cachedInputTokens, 100);
  assert.equal(report.attempts[0].thinkingTokens, 50);
  assert.equal(report.attempts[1].fallbackAttempts, 1);
  assert.equal(report.attempts[2].estimatedUsd, null);
  assert.equal(report.ocrUniquePagesCompleted, 1);
  assert.equal(report.ocrPageRetries, 1);
  assert.deepEqual(report.cache.ocrPage, { hit: 0, miss: 0, coalesced: 0, dictionary: 0, blank: 1 });
  assert.ok(Math.abs(report.ocr100PageEstimatedUsd! - 0.38325) < 1e-10);
  assert.doesNotMatch(JSON.stringify(report), /private comic dialogue|could not read result/);
  assert.equal(metrics.takeReport(), null);
});

test('missing usage and models without rates do not report zero cost', async () => {
  const metrics = new ServerAiMetrics();
  await metrics.run({ feature: 'ocr', model: 'gemini-helium' }, async () => ({ usage: undefined }), () => null);
  await metrics.run({ feature: 'word', model: 'model-without-a-rate' }, async () => ({
    usage: { total_input_tokens: 12, total_output_tokens: 9 },
  }), () => null);
  const report = metrics.takeReport()!;
  assert.equal(report.attempts[0].responsesWithoutUsage, 1);
  assert.equal(report.attempts[0].estimatedUsd, null);
  assert.equal(report.attempts[1].estimatedUsd, null);
  assert.equal(report.ocr100PageEstimatedUsd, null);
});

test('only identical ordered translation batches share work and rejected work can retry', async () => {
  const inFlight = new Map<string, Promise<string[]>>();
  let requests = 0;
  const ask = (lines: string[], from = 'en', to = 'th', fail = false) =>
    coalesceInFlight(inFlight, lineTranslationBatchKey(lines, from, to), async () => {
      requests++;
      if (fail) throw new Error('try again');
      return lines;
    });
  const lines = ['one', 'two'];
  const first = ask(lines);
  assert.equal(ask([...lines]), first);
  assert.notEqual(ask([...lines].reverse()), first);
  assert.notEqual(ask(lines, 'en', 'ar'), first);
  assert.notEqual(ask(lines, 'fr', 'th'), first);
  assert.notEqual(ask(['one\ntwo']), first);
  assert.deepEqual(await first, lines);
  assert.equal(requests, 5);
  await assert.rejects(ask(lines, 'en', 'th', true));
  assert.deepEqual(await ask(lines), lines);
  assert.equal(requests, 7);
});


test('text-only OCR corrections have separate aggregate cost and do not inflate OCR page counts', async () => {
  const metrics = new ServerAiMetrics();
  await metrics.run(
    { feature: 'ocrCorrection', model: 'gemini-3.5-flash-lite' },
    async () => ({ usage: { total_input_tokens: 1000, total_output_tokens: 100 } }),
    () => 'corrected',
  );
  const report = metrics.takeReport()!;
  assert.equal(report.ocrUniquePagesCompleted, 0);
  assert.equal(report.ocr100PageEstimatedUsd, null);
  assert.ok(Math.abs(report.ocrCorrectionEstimatedUsd! - 0.00055) < 1e-10);
  assert.equal(report.attempts[0].feature, 'ocrCorrection');
});
