import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { galleryOcrResult, loadGalleryOcrReceipt, planGalleryOcrBatch, submitGalleryOcrBatch } from './galleryOcrPilot';
import { JobState } from '@google/genai';

const slug = 'free-cat-clock-en';

test('only known bundled pages enter the bounded OCR batch', async () => {
  await assert.rejects(planGalleryOcrBatch(['../../uploads/private'], 'en'), /bundled/);
  await assert.rejects(planGalleryOcrBatch([slug, slug], 'en'), /different/);
  const plan = await planGalleryOcrBatch([slug], 'ar');
  assert.match(plan.id, /^[a-f0-9]{64}$/);
  assert.equal(plan.request.model, 'gemini-helium');
  assert.ok(plan.bodyBytes > 10_000 && plan.bodyBytes < 16_000_000);
  assert.equal(plan.request.config?.httpOptions?.retryOptions?.attempts, 1);
  assert.equal((await planGalleryOcrBatch([slug], 'ar')).id, plan.id);
  assert.notEqual((await planGalleryOcrBatch([slug], 'th')).id, plan.id);
});

test('a durable local receipt prevents duplicate submission, including after an ambiguous failure', async (t) => {
  const root = path.join(homedir(), '.cache', 'kanapanel');
  await mkdir(root, { recursive: true });
  const directory = await mkdtemp(path.join(root, 'test-gallery-batch-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const plan = await planGalleryOcrBatch([slug], 'en');
  let calls = 0;
  const createMock = async () => {
    calls++;
    return { name: 'batches/fake-job' };
  };
  const first = await submitGalleryOcrBatch(plan, directory, createMock);
  assert.deepEqual(await loadGalleryOcrReceipt(directory, plan.id), first);
  assert.deepEqual(await submitGalleryOcrBatch(plan, directory, createMock), first);
  assert.equal(calls, 1);
  assert.deepEqual(galleryOcrResult({ state: JobState.JOB_STATE_RUNNING }, first), { state: JobState.JOB_STATE_RUNNING });
  assert.deepEqual(galleryOcrResult({ state: JobState.JOB_STATE_SUCCEEDED }, first), {
    state: JobState.JOB_STATE_SUCCEEDED,
    pages: [{ slug, error: 'The provider returned no page reading.' }],
  });

  const other = await planGalleryOcrBatch([slug], 'th');
  await assert.rejects(submitGalleryOcrBatch(other, directory, async () => {
    calls++;
    throw new Error('network disconnected');
  }), /network disconnected/);
  await assert.rejects(submitGalleryOcrBatch(other, directory, createMock), /may already exist/);
  assert.equal(calls, 2);
});
