// Signed-in background conversion, price quote, owner access and private save. The provider is local.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import { chromium } from 'playwright-core';
import sharp from 'sharp';

const port = 3082;
const site = `http://127.0.0.1:${port}`;
const authEmulator = process.env.FIREBASE_AUTH_EMULATOR_HOST || '127.0.0.1:9099';
const chapterReading = {
  panels: [{ box_2d: [0, 0, 1000, 1000] }],
  reading_direction: 'ltr', tags: [],
  dialogues: [{ speaker_id: 'Narration', language: 'en', text: 'A private background bubble', box_2d: [50, 50, 300, 850] }],
};
const remoteJobs = new Map();
let submissions = 0;
let fallbackReads = 0;
let allowedToComplete = false;
const pretendGemini = http.createServer(async (req, res) => {
  res.setHeader('Content-Type', 'application/json');
  try {
    if (req.method === 'POST' && req.url.endsWith('/interactions')) {
      req.resume();
      fallbackReads++;
      const text = JSON.stringify(chapterReading);
      res.end(JSON.stringify({ id: 'local-fallback', status: 'completed', steps: [{ type: 'model_output', content: [{ type: 'text', text }] }] }));
      return;
    }
    if (req.method === 'POST' && req.url.includes(':batchGenerateContent')) {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const { batch } = JSON.parse(Buffer.concat(chunks).toString());
      const rows = batch.inputConfig.requests.requests;
      assert.equal(rows[0].metadata.key, '1');
      const name = `batches/fake-${++submissions}`;
      remoteJobs.set(name, { displayName: batch.displayName, rows });
      res.end(JSON.stringify({ name, metadata: { displayName: batch.displayName, state: 'BATCH_STATE_PENDING' } }));
      return;
    }
    const name = req.url.split('?')[0].replace(/^\/v1beta\//, '');
    const stored = remoteJobs.get(name);
    if (req.method === 'GET' && stored) {
      const response = { candidates: [{ content: { role: 'model', parts: [{ text: JSON.stringify(chapterReading) }] } }], usageMetadata: { promptTokenCount: 120, candidatesTokenCount: 80 } };
      res.end(JSON.stringify({ name, metadata: {
        displayName: stored.displayName,
        state: allowedToComplete ? 'BATCH_STATE_SUCCEEDED' : 'BATCH_STATE_RUNNING',
        output: { inlinedResponses: { inlinedResponses: stored.rows.map(({ metadata }) => ({ metadata, response })) } },
      } }));
      return;
    }
    if (req.method === 'DELETE' && stored) {
      remoteJobs.delete(name);
      res.end('{}');
      return;
    }
    res.statusCode = 404;
    res.end('{}');
  } catch (err) {
    process.stderr.write(`Pretend batch contract failed: ${err.message}\n`);
    res.statusCode = 400;
    res.end('{}');
  }
});
await new Promise((resolve) => pretendGemini.listen(0, '127.0.0.1', resolve));
fs.mkdirSync('data/processed', { recursive: true });
fs.writeFileSync('data/processed/library.json', JSON.stringify({ default_series: '', series: [] }));
const server = spawn('npx', ['tsx', 'server.ts'], {
  env: {
    ...process.env, NODE_ENV: 'development', PORT: String(port), DISABLE_HMR: 'true',
    FIREBASE_AUTH_EMULATOR_HOST: authEmulator, VITE_FIREBASE_EMULATORS: 'true', KANAPANEL_BACKGROUND_OCR: '1',
    GEMINI_API_KEY: 'server-test-key-000000000000', GOOGLE_GEMINI_BASE_URL: `http://127.0.0.1:${pretendGemini.address().port}`,
  },
  stdio: ['ignore', 'pipe', 'pipe'], detached: true,
});
let serverLog = '';
for (const stream of [server.stdout, server.stderr]) stream.on('data', (chunk) => (serverLog += chunk));
let browser;

const ask = (page, address, method = 'GET') => page.evaluate(async ([url, verb]) => {
  const { getFirebaseAuthHeaders } = await import('/src/firebase.ts');
  const res = await fetch(url, { method: verb, headers: await getFirebaseAuthHeaders() });
  return { status: res.status, body: await res.json().catch(() => null) };
}, [address, method]);

async function logIn(id) {
  const context = await browser.newContext({ locale: 'en-GB', viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  context.setDefaultTimeout(40_000);
  await context.addInitScript((value) => localStorage.setItem('test_reader', value), id);
  const page = await context.newPage();
  page.on('pageerror', (error) => { serverLog += `Browser error: ${error.message}\n`; });
  await page.goto(`${site}/app`);
  await page.evaluate(async () => {
    const { signInWithGoogle } = await import('/src/firebase.ts');
    await signInWithGoogle();
  });
  await page.getByTestId('account-btn').waitFor();
  return page;
}

async function uploadModal(page) {
  await page.goto(`${site}/app/comics`);
  await page.getByTestId('open-upload-pipeline-btn').click();
  return page.getByTestId('upload-pipeline-modal');
}

async function waitForJob(page, phase) {
  for (let i = 0; i < 65; i++) {
    const state = await ask(page, '/api/upload/background');
    const job = state.body?.jobs.find((known) => known.phase === phase);
    if (job) return { job, state: state.body };
    await new Promise((resolve) => setTimeout(resolve, 750));
  }
  assert.fail(`Background conversion did not reach ${phase}.`);
}

async function openWithDelayedQuota(page, stripeEnabled = false) {
  const ready = Promise.withResolvers();
  let intercepted = false;
  await page.route(`${site}/api/upload/quota`, async (route) => {
    if (intercepted) return route.continue();
    intercepted = true;
    try {
      const response = await route.fetch();
      const json = await response.json();
      assert.equal(json.quota.totalRemaining, 1);
      json.billingProviders = { ...json.billingProviders, stripeEnabled };
      ready.resolve(async () => {
        const delivered = page.waitForResponse((result) => result.headers()['x-test-quota'] === 'initial');
        await route.fulfill({ json, headers: { 'x-test-quota': 'initial' } });
        await (await delivered).finished();
        await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        await page.unroute(`${site}/api/upload/quota`);
      });
    } catch (error) {
      ready.reject(error);
      await route.abort();
    }
  });
  const timeout = setTimeout(() => ready.reject(new Error('The initial quota request did not finish within 40 seconds.')), 40_000);
  try {
    return await Promise.all([uploadModal(page), ready.promise]);
  } finally {
    clearTimeout(timeout);
  }
}

try {
  for (let i = 0; !(await fetch(`${site}/api/health`).then((r) => r.ok, () => false)); i++) {
    assert.ok(i < 120, 'Server did not start');
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  assert.equal((await fetch(`${site}/api/upload/background`)).status, 401);
  browser = await chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome' });
  const reader = await logIn('background-ocr-reader');
  const other = await logIn('background-ocr-other');
  const panel = await sharp({ create: { width: 300, height: 400, channels: 3, background: '#aaa' } }).png().toBuffer();
  const [upload, releaseInitialQuota] = await openWithDelayedQuota(reader);
  let modal = upload;
  await modal.getByLabel('Choose comic files').setInputFiles({ name: 'Background Cat.png', mimeType: 'image/png', buffer: panel });
  await modal.getByRole('radio', { name: 'Read with AI', exact: true }).check();
  const approval = modal.getByRole('checkbox', { name: /^Convert in the background/ });
  await approval.waitFor();
  assert.equal(await approval.isChecked(), false, 'background conversion requires a fresh quote approval');
  await approval.check();
  await modal.getByText(/Uses one credit/).waitFor();
  assert.equal(submissions, 0, 'reviewing the price does not start the job');
  await modal.getByRole('button', { name: 'Queue background conversion' }).click();
  await modal.getByText(/Queued\. Open Add a comic again/).waitFor();
  const balance = modal.getByTestId('cloud-quota-summary');
  await balance.getByText('AI conversions left: 0', { exact: true }).waitFor();
  await releaseInitialQuota();
  assert.equal(await balance.getByRole('heading').textContent(), 'AI conversions left: 0', 'a late initial response cannot restore a spent credit');
  await reader.keyboard.press('Escape');
  await modal.waitFor({ state: 'detached' });
  await reader.waitForFunction(() => !history.state?.over);
  const { job } = await waitForJob(reader, 'running');
  assert.equal((await ask(other, '/api/upload/background')).body.jobs.length, 0);
  assert.equal((await ask(other, `/api/upload/background/${job.id}`)).status, 404);
  assert.equal((await ask(other, `/api/upload/background/${job.id}`, 'DELETE')).status, 404);
  assert.equal((await ask(reader, `/api/upload/background/${job.id}`)).status, 404);
  assert.equal(submissions, 1);

  allowedToComplete = true;
  const { state } = await waitForJob(reader, 'ready');
  assert.equal(state.quote, 0);
  assert.equal((await ask(reader, '/api/upload/quota')).body.quota.totalRemaining, 0);
  const result = await ask(reader, `/api/upload/background/${job.id}`);
  assert.equal(result.body.chapters[0].panels[0].dialogues[0].original_jp, 'A private background bubble');
  assert.ok(result.body.identification.fingerprint, 'the owner receives the original file fingerprint');
  assert.equal(Object.hasOwn(result.body.manifest, 'identification'), false, 'the comic manifest omits private identification');
  assert.equal((await ask(other, `/api/upload/background/${job.id}`)).status, 404);
  modal = await uploadModal(reader);
  await modal.getByRole('button', { name: 'Save to your comics' }).click();
  await modal.waitFor({ state: 'detached' });
  assert.equal((await ask(reader, '/api/upload/background')).body.jobs.length, 0);
  console.log('ok - private background job, one debit, durable free reward and account-owned import');

  await other.route('**/tesseract/worker.min.js', (route) => route.fulfill({
    contentType: 'application/javascript',
    body: `self.onmessage = ({ data: { workerId, jobId, action } }) => {
      self.postMessage({ workerId, jobId, action, status: 'resolve', data: { text: '', blocks: [] } });
    };`,
  }));
  const [local, releaseLocalQuota] = await openWithDelayedQuota(other, true);
  await local.getByLabel('Choose comic files').setInputFiles([
    { name: 'Smart Cat.png', mimeType: 'image/png', buffer: panel },
    { name: 'Rainy Day Cat.pdf', mimeType: 'application/pdf', buffer: fs.readFileSync('examples/rainy-day-cat.pdf') },
  ]);
  await local.getByRole('button', { name: 'Smart Cat', exact: true }).click();
  await local.getByRole('radio', { name: 'Smart', exact: true }).check();
  await local.getByTestId('local-ocr-notice').getByRole('combobox', { name: /Text language/ }).selectOption('en');
  await local.getByTestId('smart-fallback-empty-pages').check();
  await local.getByTestId('local-account-save-consent').check();
  assert.equal(fallbackReads, 0, 'the local OCR settings alone cannot send pages to AI');
  await local.getByTestId('upload-submit-btn').click();
  await local.getByRole('listitem').filter({ hasText: 'Smart Cat' }).getByText('Added', { exact: true }).waitFor();
  await local.locator('summary').filter({ hasText: /^AI conversions$/ }).click();
  const localBalance = local.getByTestId('cloud-quota-summary');
  await localBalance.getByText('AI conversions left: 0', { exact: true }).waitFor();
  assert.equal(await local.getByTestId('credit-packs-grid').count(), 0);
  await releaseLocalQuota();
  await local.getByTestId('credit-packs-grid').waitFor();
  assert.equal(await localBalance.getByRole('heading').textContent(), 'AI conversions left: 0');
  assert.equal((await ask(other, '/api/upload/quota')).body.quota.totalRemaining, 0);
  assert.equal(fallbackReads, 1, 'one explicitly approved missing-text fallback spends one credit');
  console.log('ok - late billing details remain available without undoing the local OCR fallback debit');
} catch (err) {
  console.error(serverLog.slice(-4500));
  throw err;
} finally {
  await browser?.close();
  try { process.kill(-server.pid, 'SIGTERM'); } catch {}
  await new Promise((resolve) => pretendGemini.close(resolve));
}
