import assert from 'node:assert/strict';
import { existsSync, mkdtempSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test, { type TestContext } from 'node:test';
import { BackgroundOcrQueue, readBackgroundIdentification, type BackgroundJob, type ReaderBatchProvider } from '../server/backgroundOcr';
import { CloudCreditLedger } from './cloudCredits';

const input = {
  id: '11111111-1111-4111-8111-111111111111', uid: 'reader', accountId: 'account-reader', admin: false,
  quote: 1, pages: 1, comic: {
    seriesSlug: 'readers-comic', englishTitle: 'Reader comic', japaneseTitle: 'Reader comic', titleKana: 'Reader comic',
    originalAuthor: '', sourcePublisher: '', cleanStartUrl: '', chapterNumber: 1, chapterTitle: 'Chapter 1', language: 'en',
  },
} as const;
const ready = new Map([[1, { panelBoxes: [], dialogues: [], direction: 'ltr' as const }]]);

function harness(t: TestContext, provider: Partial<ReaderBatchProvider>, published = async () => null as string[] | null) {
  const root = mkdtempSync(path.join(os.tmpdir(), 'kanapanel-background-test-'));
  t.after(async () => rm(root, { recursive: true, force: true }));
  const ledgerFile = path.join(root, 'credits.json');
  const queueDir = path.join(root, 'queue');
  let time = 1000;
  let publishes = 0;
  const open = () => {
    const ledger = new CloudCreditLedger(ledgerFile);
    const queue = new BackgroundOcrQueue(queueDir, ledger, {
      async prepare() { return {}; },
      async submit() { return 'batches/job'; },
      async find() { return undefined; },
      async check() { return { state: 'ready', readings: ready }; },
      async remove() {},
      ...provider,
    }, async () => { publishes++; return []; }, published, () => time);
    return { queue, ledger };
  };
  return { open, time: (value: number) => { time = value; }, publishes: () => publishes };
}

function enqueue(queue: BackgroundOcrQueue, job: Omit<BackgroundJob, 'createdAt' | 'phase'> = input) {
  const staged = queue.begin(job);
  assert.ok(staged);
  assert.equal(queue.queue(staged), true);
}

test('reconciles an uncertain submission across restart and earns one private reward', async (t) => {
  let submits = 0;
  const removed: string[] = [];
  const h = harness(t, {
    async submit() { submits++; throw new Error('connection lost after creation'); },
    async find() { return 'batches/job'; },
    async remove(remote) { removed.push(remote); },
  });
  let { queue, ledger } = h.open();
  const identification = readBackgroundIdentification(JSON.stringify({
    metadata: { title: 'Manually titled comic' }, manual: ['title'], fingerprint: 'kp1:' + 'a'.repeat(64),
    coverDataUrl: 'data:image/webp;base64,AAAA',
    editionPreference: { previousSlug: 'unrelated-comic', preferred: true, updatedAt: 1 },
  }));
  assert.deepEqual(identification, {
    metadata: { title: 'Manually titled comic' }, manual: ['title'], fingerprint: 'kp1:' + 'a'.repeat(64),
    coverDataUrl: 'data:image/webp;base64,AAAA',
  });
  enqueue(queue, { ...input, comic: { ...input.comic, identification } });
  assert.equal(queue.find('other-reader', input.id), undefined);
  assert.equal(queue.acknowledge('other-reader', input.id), false);
  assert.equal(queue.begin({ ...input, id: '22222222-2222-4222-8222-222222222222' }), null);
  assert.equal(ledger.backgroundQuote(input.accountId, false), null);
  await queue.tick();
  assert.equal(queue.find(input.uid, input.id)?.phase, 'submitting');
  ({ queue, ledger } = h.open());
  assert.deepEqual(queue.find(input.uid, input.id)?.comic.identification, identification, 'restart retains the private reviewed metadata and fingerprint');
  assert.equal(queue.find('other-reader', input.id), undefined);
  await queue.tick();
  assert.equal(queue.find(input.uid, input.id)?.phase, 'running');
  await queue.tick();
  await queue.tick();
  assert.equal(queue.find(input.uid, input.id)?.phase, 'ready');
  assert.equal(submits, 1);
  assert.equal(h.publishes(), 1);
  assert.deepEqual(removed, ['batches/job']);
  assert.equal(ledger.backgroundQuote(input.accountId, false), 0);
  assert.equal(ledger.getQuota(input.accountId).totalRemaining, 0);
  assert.equal(queue.acknowledge(input.uid, input.id), true);
});

test('expiry refunds once and deletes the remote job', async (t) => {
  const removed: string[] = [];
  const h = harness(t, { async check() { return { state: 'pending' }; }, async remove(remote) { removed.push(remote); } });
  let { queue, ledger } = h.open();
  enqueue(queue);
  await queue.tick();
  h.time(49 * 3_600_000);
  await queue.tick();
  assert.equal(queue.find(input.uid, input.id)?.phase, 'failed');
  assert.equal(ledger.getQuota(input.accountId).totalRemaining, 1);
  ({ queue, ledger } = h.open());
  await queue.tick();
  ledger.refundBackground(input.accountId, input.id);
  assert.equal(ledger.getQuota(input.accountId).totalRemaining, 1);
  assert.equal(ledger.getQuota(input.accountId).totalProcessed, 0);
  assert.deepEqual(removed, ['batches/job']);
});

test('settling a recovered publication needs no second provider request', async (t) => {
  let checks = 0;
  const h = harness(t, { async check() { checks++; return { state: 'failed' }; } }, async () => []);
  let { queue, ledger } = h.open();
  enqueue(queue);
  await queue.tick();
  ({ queue, ledger } = h.open());
  await queue.tick();
  assert.equal(checks, 0);
  assert.equal(h.publishes(), 0);
  assert.equal(queue.find(input.uid, input.id)?.phase, 'ready');
  assert.equal(ledger.backgroundQuote(input.accountId, false), 0);
});

test('failed reward conversion restores the reward and account deletion removes private receipts', async (t) => {
  const h = harness(t, {});
  const { queue, ledger } = h.open();
  const done = '33333333-3333-4333-8333-333333333333';
  assert.equal(ledger.reserveBackground(input.accountId, done, 1, false), true);
  ledger.settleBackground(input.accountId, done, []);
  enqueue(queue, { ...input, quote: 0 });
  assert.equal(ledger.backgroundQuote(input.accountId, false), null);
  await queue.tick();
  await queue.deleteUser(input.uid);
  await queue.tick();
  assert.equal(ledger.backgroundQuote(input.accountId, false), 0);
  assert.equal(ledger.getQuota(input.accountId).totalRemaining, 0);
  assert.equal(queue.find(input.uid, input.id), undefined);
  assert.equal(existsSync(queue.jobDir(input.id)), false);
});

test('a ready comic remains available after the expiry for failed jobs', async (t) => {
  const h = harness(t, {});
  let { queue } = h.open();
  enqueue(queue);
  await queue.tick();
  await queue.tick();
  assert.equal(queue.find(input.uid, input.id)?.phase, 'ready');
  h.time(30 * 24 * 3_600_000);
  ({ queue } = h.open());
  await queue.tick();
  assert.equal(queue.find(input.uid, input.id)?.phase, 'ready');
  assert.equal(queue.acknowledge(input.uid, input.id), true);
});

test('account deletion waits for staging and fences a late upload across restart', async (t) => {
  const h = harness(t, {});
  let { queue } = h.open();
  const staged = queue.begin(input);
  assert.ok(staged);
  let releaseUpload!: () => void;
  const stagedWork = queue.stage(staged, () => new Promise((resolve) => { releaseUpload = resolve; }));
  await Promise.resolve();
  const deleting = queue.deleteUser(input.uid);
  const duplicateDeletion = queue.deleteUser(input.uid);
  const late = { ...input, id: '44444444-4444-4444-8444-444444444444' };
  assert.equal(queue.begin(late), null);
  releaseUpload();
  assert.equal(await stagedWork, false);
  await Promise.all([deleting, duplicateDeletion]);
  assert.equal(queue.find(input.uid, input.id), undefined);
  ({ queue } = h.open());
  assert.equal(queue.begin(late), null);
  assert.equal(queue.begin({ ...late, uid: 'other-reader', accountId: 'other-account' })?.phase, 'staging');
});

test('duplicate empty-account cleanup does not renew a completed deletion fence', async (t) => {
  const h = harness(t, {});
  let { queue } = h.open();
  await Promise.all([queue.deleteUser(input.uid), queue.deleteUser(input.uid)]);
  h.time(3 * 3_600_000);
  ({ queue } = h.open());
  assert.equal(queue.begin(input)?.phase, 'staging');
});

test('restart resumes an interrupted deletion before submitting its queued job', async (t) => {
  let submits = 0;
  const h = harness(t, { async submit() { submits++; return 'batches/job'; } });
  let { queue, ledger } = h.open();
  enqueue(queue);
  ledger.refundBackground = () => { throw new Error('interrupted before the credit could be saved'); };
  await assert.rejects(queue.deleteUser(input.uid));
  h.time(3 * 3_600_000);
  ({ queue, ledger } = h.open());
  await queue.tick();
  assert.equal(submits, 0);
  assert.equal(queue.find(input.uid, input.id), undefined);
  assert.equal(ledger.getQuota(input.accountId).totalRemaining, 1);
});

test('the Gemini batch SDK accepts the inline request and reports the discounted token cost', async (t) => {
  const { createServer } = await import('node:http');
  const { GoogleGenAI } = await import('@google/genai');
  const { createReaderBatchProvider } = await import('../server/readerOcrBatch');
  const job: BackgroundJob = { ...input, phase: 'queued', createdAt: 1000 };
  const text = JSON.stringify({ panels: [], dialogues: [], reading_direction: 'ltr' });
  let gotSubmission = false;
  let gotRemoval = false;
  const fake = createServer(async (req, res) => {
    res.setHeader('Content-Type', 'application/json');
    const pathname = new URL(req.url ?? '', 'http://localhost').pathname;
    if (req.method === 'POST' && pathname.endsWith(':batchGenerateContent')) {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const parsed = JSON.parse(Buffer.concat(chunks).toString());
      gotSubmission = parsed.batch.displayName === `kanapanel-reader-ocr-${job.id}` &&
        parsed.batch.inputConfig.requests.requests[0].metadata.key === '1';
      res.end(JSON.stringify({ name: 'batches/test-job', metadata: { state: 'BATCH_STATE_PENDING' } }));
    } else if (req.method === 'GET' && pathname.endsWith('/batches/test-job')) {
      res.end(JSON.stringify({ name: 'batches/test-job', metadata: {
        state: 'BATCH_STATE_SUCCEEDED',
        output: { inlinedResponses: { inlinedResponses: [{
          metadata: { key: '1' },
          response: { candidates: [{ content: { role: 'model', parts: [{ text }] } }],
            usageMetadata: { promptTokenCount: 1000, cachedContentTokenCount: 100, candidatesTokenCount: 100, thoughtsTokenCount: 20 } },
        }] } },
      } }));
    } else if (req.method === 'DELETE' && pathname.endsWith('/batches/test-job')) {
      gotRemoval = true;
      res.end('{}');
    } else {
      res.statusCode = 404;
      res.end('{}');
    }
  });
  await new Promise<void>((resolve) => fake.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise<void>((resolve) => fake.close(() => resolve())));
  const address = fake.address();
  assert.ok(address && typeof address !== 'string');
  const ai = new GoogleGenAI({ apiKey: 'local-test-only', httpOptions: { baseUrl: `http://127.0.0.1:${address.port}` } });
  const provider = createReaderBatchProvider(() => ai);
  const remote = await provider.submit(job, { model: 'gemini-helium', src: [{ contents: 'sample', metadata: { key: '1' } }], config: { displayName: `kanapanel-reader-ocr-${job.id}` } });
  assert.equal(gotSubmission, true);
  const result = await provider.check(job, remote);
  assert.equal(result.state, 'ready');
  assert.equal(result.readings.size, 1);
  assert.equal(result.cost?.pricedAttempts, 1);
  assert.equal(result.cost?.unpricedAttempts, 0);
  assert.equal(result.cost?.spendUsd, (900 * 0.75 + 100 * 0.0375 + 120 * 3.75) / 1_000_000);
  assert.equal(result.cost?.savingUsd, result.cost?.spendUsd);
  await provider.remove(remote);
  assert.equal(gotRemoval, true);
});


test('background OCR uses transcription-only prompts and schemas when the reader defers translation', async (t) => {
  const { prepareReaderBatch } = await import('../server/readerOcrBatch');
  const sharp = (await import('sharp')).default;
  const root = mkdtempSync(path.join(os.tmpdir(), 'kanapanel-background-page-test-'));
  t.after(async () => rm(root, { recursive: true, force: true }));
  const file = path.join(root, 'page.webp');
  await sharp({ create: { width: 12, height: 12, channels: 3, background: '#777' } }).webp().toFile(file);
  const job: BackgroundJob = { ...input, phase: 'queued', createdAt: 1000, comic: { ...input.comic, language: null } };
  const deferred = await prepareReaderBatch(job, () => file);
  const eager = await prepareReaderBatch({ ...job, comic: { ...job.comic, language: 'en' } }, () => file);
  assert.ok(Array.isArray(deferred.src) && Array.isArray(eager.src));
  assert.doesNotMatch(JSON.stringify(deferred.src[0].contents), /and translation\./);
  assert.match(JSON.stringify(eager.src[0].contents), /and translation\./);
  assert.doesNotMatch(JSON.stringify(deferred.src[0].config?.responseJsonSchema), /"translation"/);
  assert.match(JSON.stringify(eager.src[0].config?.responseJsonSchema), /"translation"/);
});
