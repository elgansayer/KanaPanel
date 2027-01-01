import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { ServerAiCosts } from './serverAiCosts';
import { AiRequestCost, ServerAiMetrics } from './serverAiMetrics';

const usage = { total_input_tokens: 1000, total_cached_tokens: 200, total_output_tokens: 100, total_thought_tokens: 10 };

function history() {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'kanapanel-ai-costs-'));
  return { file: path.join(dir, 'history.json'), remove: () => rmSync(dir, { recursive: true, force: true }) };
}

test('daily costs include billed attempts, exclude reader keys, and retain unknown costs', async (t) => {
  const { file, remove } = history();
  t.after(remove);
  const now = () => Date.parse('2027-01-01T14:00:00Z');
  const costs = new ServerAiCosts(file, now);
  const metrics = new ServerAiMetrics((amount) => costs.attempt(amount));
  const upload = new AiRequestCost();
  const failed = async () => { throw new Error('Some private content'); };
  await assert.rejects(metrics.run({ feature: 'ocr', model: 'gemini-helium', cost: upload }, failed, () => null));
  await metrics.run({ feature: 'ocr', model: 'gemini-helium', cost: upload }, async () => ({ usage }), () => null);
  await metrics.run({ feature: 'ocr', model: 'gemini-helium', keyOwner: 'reader' }, async () => ({ usage }), () => null);
  costs.comicUploaded(4, upload);
  const day = costs.report().days[0];
  assert.equal(day.date, '2027-01-01');
  assert.equal(day.pricedAttempts, 1);
  assert.equal(day.unpricedAttempts, 1);
  assert.equal(day.comicUploads, 1);
  assert.equal(day.comicPages, 4);
  assert.equal(day.comicUploadsWithoutFullCost, 1);
  assert.equal(day.spendUsd, (800 * 1.50 + 200 * 0.075 + 110 * 7.50) / 1_000_000);
  assert.equal(day.comicSpendUsd, day.spendUsd);
  costs.flush();
  assert.doesNotMatch(readFileSync(file, 'utf8'), /private content|gemini-helium/);
  assert.deepEqual(new ServerAiCosts(file, now).report(), costs.report());
});

test('dictionary rates and savings use eligible server lookups and measured word request costs', (t) => {
  const { file, remove } = history();
  t.after(remove);
  let current = Date.parse('2027-01-01T23:59:00Z');
  const now = () => current;
  const costs = new ServerAiCosts(file, now);
  const avoidedKey = 'a'.repeat(64);
  costs.dictionaryLookup(true, avoidedKey);
  costs.dictionaryLookup(true, avoidedKey);
  costs.dictionaryLookup(true);
  costs.dictionaryLookup(false);
  const first = costs.report().days[0];
  assert.equal(first.dictionaryLookups, 4);
  assert.equal(first.dictionaryHits, 3);
  assert.equal(first.requestsAvoided, 1);
  assert.equal(first.dictionarySavingsUsd, null);
  current = Date.parse('2027-01-02T00:01:00Z');
  costs.dictionaryLookup(true, avoidedKey);
  const word = new AiRequestCost();
  word.record(0.0001);
  word.record(0.0005);
  costs.wordRequest(word);
  const unpricedWord = new AiRequestCost();
  unpricedWord.record(null);
  costs.wordRequest(unpricedWord);
  costs.flush();
  const saved = new ServerAiCosts(file, now);
  const [second, yesterday] = saved.report().days;
  assert.equal(second.pricedWordRequests, 1);
  assert.equal(second.requestsAvoided, 0);
  assert.equal(second.dictionarySavingsUsd, 0);
  assert.ok(!readFileSync(file, 'utf8').includes(avoidedKey));
  assert.equal(yesterday.dictionarySavingsUsd, 0.0001 + 0.0005);
  current = Date.parse('2027-02-01T00:01:00Z');
  assert.deepEqual(saved.report().days, []);
});


test('a paid batch and its published comic are counted once across a restart', (t) => {
  const { file, remove } = history();
  t.after(remove);
  const now = () => Date.parse('2027-01-01T14:00:00Z');
  const costs = new ServerAiCosts(file, now);
  const usage = { pricedAttempts: 2, unpricedAttempts: 1, spendUsd: 0.003, savingUsd: 0.003 };
  const spendMark = 'a'.repeat(64);
  const comicMark = 'b'.repeat(64);
  costs.batchSpend(spendMark, usage);
  costs.batchComic(comicMark, 3, usage);
  const restarted = new ServerAiCosts(file, now);
  restarted.batchSpend(spendMark, usage);
  restarted.batchComic(comicMark, 3, usage);
  assert.deepEqual(restarted.report(), costs.report());
  const row = restarted.report().days[0];
  assert.equal(row.spendUsd, 0.003);
  assert.equal(row.batchSavingsUsd, 0.003);
  assert.equal(row.comicUploads, 1);
  assert.equal(row.comicPages, 3);
  assert.equal(row.unpricedAttempts, 1);
  assert.ok(!JSON.stringify(restarted.report()).includes(spendMark));
});
