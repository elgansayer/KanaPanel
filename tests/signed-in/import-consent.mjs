// Real Firebase emulator sign-in and upload storage, with no external AI service.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import { chromium } from 'playwright-core';
import { zipSync, strToU8 } from 'fflate';
import sharp from 'sharp';

const port = 3067;
const site = `http://127.0.0.1:${port}`;
let geminiCalls = 0;
const gemini = http.createServer((request, response) => {
  request.resume();
  geminiCalls += 1;
  const text = JSON.stringify({
    reading_direction: 'ltr',
    panels: [{ box_2d: [0, 0, 1000, 1000] }],
    dialogues: [{ speaker_id: 'A', language: 'en', text: 'Rain.', translation: 'Rain.', box_2d: [50, 100, 300, 600] }],
  });
  response.setHeader('Content-Type', 'application/json');
  response.end(JSON.stringify({ id: 'test', status: 'completed', steps: [{ type: 'model_output', content: [{ type: 'text', text }] }] }));
});
await new Promise((resolve) => gemini.listen(0, '127.0.0.1', resolve));
const env = {
  ...process.env, PORT: String(port), NODE_ENV: 'development', DISABLE_HMR: 'true',
  FIREBASE_AUTH_EMULATOR_HOST: '127.0.0.1:9099', VITE_FIREBASE_EMULATORS: 'true',
  GEMINI_API_KEY: 'server-test-key-000000000000', GOOGLE_GEMINI_BASE_URL: `http://127.0.0.1:${gemini.address().port}`,
};
const server = spawn('npx', ['tsx', 'server.ts'], { env, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
let log = '';
for (const stream of [server.stdout, server.stderr]) stream.on('data', (chunk) => { log = (log + chunk).slice(-6000); });
const appBuild = spawn('npx', ['vite', 'build', '--mode', 'mobile', '--logLevel', 'error'], {
  env: { ...env, VITE_API_BASE_URL: site }, stdio: 'inherit',
});
const built = new Promise((resolve) => appBuild.once('exit', resolve));
const browser = await chromium.launch({
  args: ['--disable-features=LocalNetworkAccessChecks'],
  executablePath: process.env.CHROME ?? '/usr/bin/google-chrome',
});
const picture = await sharp({ create: { width: 300, height: 400, channels: 3, background: '#deb3b5' } }).webp().toBuffer();
const panel = { panel_id: 'page_1', page_number: 1, image_url: 'page.webp', dialogues: [] };
const makeFile = (name, mimeType, contents) => ({ name, mimeType, buffer: Buffer.from(contents) });
const chapter = { chapter_id: 'chapter_0001', chapter_number: 1, title: 'Chapter 1', panels: [panel] };
const processed = (title) => makeFile(`${title}.kanapanel.zip`, 'application/zip', zipSync({
  'manifest.json': strToU8(JSON.stringify({ series_title: title })),
  'chapter_0001/data.json': strToU8(JSON.stringify(chapter)),
  'chapter_0001/page.webp': picture,
}));
const mokuro = makeFile('Mokuro test.mokuro', 'application/octet-stream', JSON.stringify({
  title: 'Mokuro test', pages: [{ img_path: 'Mokuro test 001.webp', img_width: 300, img_height: 400, blocks: [] }],
}));
const mokuroPage = makeFile('Mokuro test 001.webp', 'image/webp', picture);

async function contextFor(name) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  context.setDefaultTimeout(20000);
  await context.addInitScript((reader) => localStorage.setItem('test_reader', reader), name);
  return context;
}

function serveMobile(context) {
  return context.route('https://localhost/**', (route) => {
    const file = `dist-mobile${new URL(route.request().url()).pathname.replace(/\/$/, '/index.html')}`;
    return fs.existsSync(file) ? route.fulfill({ path: file }) : route.fulfill({ status: 404, body: '' });
  });
}

try {
  for (let attempt = 0; !(await fetch(`${site}/api/health`).then((response) => response.ok, () => false)); attempt += 1) {
    assert.ok(attempt < 80 && server.exitCode === null, log);
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  assert.equal(await built, 0, 'mobile app must build');
  const phone = await contextFor('import-consent-phone');
  await serveMobile(phone);
  const native = await phone.newPage();
  const requests = [];
  native.on('request', (request) => {
    if (request.method() === 'POST' && request.url().includes('/api/upload/')) requests.push(request.url());
  });
  await native.goto('https://localhost/');
  await native.getByRole('button', { name: /^Sign in with Google/ }).first().click();
  await native.getByTestId('account-btn').waitFor();

  async function choose(files) {
    await native.getByRole('button', { name: 'My comics', exact: true }).filter({ visible: true }).last().click();
    await native.getByRole('button', { name: /^Add (a )?comic/ }).filter({ visible: true }).first().click();
    const dialog = native.getByTestId('add-comic');
    await dialog.getByLabel('Choose comic files').setInputFiles(files);
    await dialog.getByRole('region', { name: 'Comic import preview' }).waitFor();
    const sync = dialog.getByRole('checkbox', { name: /^Save a copy to my account/ });
    assert.equal(await sync.isChecked(), false, 'account sync must start unchecked');
    return { dialog, sync };
  }

  const mixed = await choose([processed('Local processed'), mokuro, mokuroPage]);
  await mixed.dialog.getByTestId('import-save-selected').click();
  await mixed.dialog.getByText('Import finished. Added 2, skipped 0, failed 0.').waitFor();
  assert.deepEqual(requests, [], 'unchecked processed and Mokuro files stay on the device');
  await native.keyboard.press('Escape');
  await mixed.dialog.waitFor({ state: 'detached' });

  const pdf = makeFile('Consent sample.pdf', 'application/pdf', fs.readFileSync('examples/rainy-day-cat.pdf'));
  const reviewed = await choose([pdf, processed('A second comic')]);
  await reviewed.dialog.getByRole('listitem').filter({ hasText: 'A second comic' })
    .getByText('Ready to add', { exact: true }).waitFor();
  await reviewed.dialog.getByRole('radio', { name: 'Read with AI', exact: true }).check();
  const aiApproval = reviewed.dialog.getByRole('checkbox', { name: /^Send the selected pages to KanaPanel/ });
  await aiApproval.check();
  // Identification of the second item can still be finishing when the first preview appears.
  await reviewed.dialog.locator('[data-testid="import-save-selected"]:enabled').waitFor();
  assert.equal(await reviewed.dialog.getByTestId('import-save-selected').isEnabled(), true);
  const second = reviewed.dialog.getByRole('checkbox', { name: 'Select A second comic', exact: true });
  await second.uncheck();
  await second.check();
  assert.equal(await aiApproval.isChecked(), false, 'a changed batch must be approved again');
  assert.equal(await reviewed.dialog.getByTestId('import-save-selected').isDisabled(), true);
  await reviewed.dialog.getByRole('button', { name: 'Cancel remaining imports' }).click();
  await native.keyboard.press('Escape');
  await reviewed.dialog.waitFor({ state: 'detached' });
  assert.deepEqual(requests, [], 'a stale AI confirmation sends no files');
  console.log('ok - changing the batch cancels its AI consent');

  const requested = await choose(processed('Synced processed'));
  await requested.sync.check();
  await requested.dialog.getByRole('button', { name: 'Add comic', exact: true }).click();
  await requested.dialog.waitFor({ state: 'detached' });
  assert.deepEqual(requests, [`${site}/api/upload/processed`], 'checking account sync uploads the processed comic exactly once');
  console.log('ok - native processed and Mokuro imports sync only after the reader opts in');

  let paidResult;
  let lost = true;
  let resultLookups = 0;
  // Intercept the response in Chrome after the actual multipart upload finished.
  const cdp = await phone.newCDPSession(native);
  await cdp.send('Fetch.enable', { patterns: [{ urlPattern: `${site}/api/upload/cloud-ocr`, requestStage: 'Response' }] });
  cdp.on('Fetch.requestPaused', async ({ requestId, request, responseStatusCode }) => {
    if (request.method !== 'POST') {
      await cdp.send('Fetch.continueRequest', { requestId });
      return;
    }
    const { body, base64Encoded } = await cdp.send('Fetch.getResponseBody', { requestId });
    const decoded = base64Encoded ? Buffer.from(body, 'base64').toString() : body;
    assert.equal(responseStatusCode, 200, decoded);
    paidResult = JSON.parse(decoded);
    await native.getByRole('button', { name: 'Cancel remaining imports' }).click();
    await cdp.send('Fetch.failRequest', { requestId, errorReason: 'ConnectionReset' });
  });
  await native.route(`${site}/api/upload/result`, async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    if (route.request().postDataJSON().kind !== 'ai') return route.continue();
    resultLookups += 1;
    if (lost) await route.abort('connectionreset');
    else await route.continue();
  });
  const paid = await choose(makeFile('Paid receipt pages.webp', 'image/webp', picture));
  await paid.dialog.getByRole('radio', { name: 'Read with AI', exact: true }).check();
  const approve = paid.dialog.getByRole('checkbox', { name: 'Convert (uses 1 conversion)', exact: true });
  await approve.check();
  await paid.dialog.getByRole('button', { name: 'Add comic', exact: true }).click();
  await paid.dialog.getByRole('button', { name: 'Retry', exact: true }).waitFor();
  assert.equal(await paid.dialog.getByRole('button', { name: 'Skip', exact: true }).count(), 0,
    'a failed item cannot discard an outstanding paid receipt');
  assert.equal(paidResult.quota.totalRemaining, 0, 'the original paid operation finished and used one credit');
  assert.equal(geminiCalls, 1, 'the paid operation read one page');
  lost = false;
  await native.keyboard.press('Escape');
  await paid.dialog.waitFor({ state: 'detached' });
  await native.reload();
  await native.getByTestId('account-btn').waitFor();
  await native.getByRole('button', { name: 'My comics', exact: true }).filter({ visible: true }).last().click();
  await native.getByRole('button', { name: /^Add (a )?comic/ }).filter({ visible: true }).first().click();
  const recoveredQueue = native.getByTestId('add-comic');
  await recoveredQueue.getByText('Unfinished imports are ready for review.').waitFor();
  assert.equal(resultLookups, 1, 'restoring the queue does not contact the server');
  await recoveredQueue.getByRole('button', { name: 'Retry', exact: true }).click();
  const recoverConsent = recoveredQueue.getByRole('checkbox', { name: 'Check for the finished conversion' });
  await recoverConsent.waitFor();
  assert.equal(await recoverConsent.isChecked(), false, 'restart does not restore AI consent');
  assert.equal(await recoveredQueue.getByRole('radio', { name: /^Show the pages/ }).isDisabled(), true,
    'a paid operation cannot be switched to a free import while awaiting recovery');
  let backupAttempts = 0;
  await phone.route(`${site}/api/upload/processed`, async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    backupAttempts += 1;
    if (backupAttempts === 1) return route.fulfill({ status: 503, body: 'simulate interrupted account backup' });
    return route.continue();
  });
  await recoverConsent.check();
  await recoveredQueue.getByRole('button', { name: 'Add comic', exact: true }).click();
  await recoveredQueue.getByText('The pages uploaded, but account sync did not finish. Retry to finish saving.').waitFor();
  assert.equal(backupAttempts, 1);
  await native.keyboard.press('Escape');
  await recoveredQueue.waitFor({ state: 'detached' });
  await native.reload();
  await native.getByTestId('account-btn').waitFor();
  await native.getByRole('button', { name: 'My comics', exact: true }).filter({ visible: true }).last().click();
  await native.getByRole('button', { name: /^Add (a )?comic/ }).filter({ visible: true }).first().click();
  await recoveredQueue.getByText('Unfinished imports are ready for review.').waitFor();
  await recoveredQueue.getByRole('button', { name: 'Retry', exact: true }).click();
  assert.equal(await recoverConsent.isChecked(), false, 'backup retry does not restore AI consent');
  await recoverConsent.check();
  await recoveredQueue.getByRole('button', { name: 'Add comic', exact: true }).click();
  await recoveredQueue.waitFor({ state: 'detached' });
  assert.equal(backupAttempts, 2, 'backup retries use the same locally saved conversion');
  assert.equal(requests.filter((url) => url.endsWith('/api/upload/cloud-ocr')).length, 1, 'retry downloads the receipt without resending pages');
  assert.equal(resultLookups, 2, 'the transport failure and the later retry each look up the saved result');
  assert.equal(geminiCalls, 1, 'retry does not read or charge for the paid operation again');
  console.log('ok - cancelling pending imports preserves the paid result and two restarts recover receipt and account backup without more OCR');

  const web = await contextFor('import-consent-web');
  const page = await web.newPage();
  await page.goto(`${site}/app`);
  await page.getByTestId('gate-sign-in').click();
  await page.getByTestId('account-btn').waitFor();
  const auth = await page.evaluate(async () => {
    const { getFirebaseAuthHeaders } = await import('/src/firebase.ts');
    return getFirebaseAuthHeaders();
  });

  function send(slug, title, createOnly, token) {
    const form = new FormData();
    form.append('seriesSlug', slug);
    form.append('englishTitle', title);
    if (createOnly) form.append('createOnly', '1');
    if (token) form.append('operationToken', token);
    form.append('files', new Blob([JSON.stringify(chapter)]), 'data.json');
    form.append('files', new Blob([picture]), 'page.webp');
    form.append('relativePaths', JSON.stringify(['chapter_0001/data.json', 'chapter_0001/page.webp']));
    return fetch(`${site}/api/upload/processed`, { method: 'POST', headers: auth, body: form });
  }

  const existing = await send('off-page-prior-upload', 'Original', false);
  assert.equal(existing.status, 200, await existing.clone().text());
  const existingResult = await existing.json();
  assert.equal((await send('off-page-prior-upload', 'Attempted overwrite', true)).status, 409);
  const manifest = await (await fetch(site + existingResult.manifestUrl, { headers: auth })).json();
  assert.equal(manifest.english_title, 'Original');

  const concurrent = await Promise.all([
    send('concurrent-new-upload', 'Concurrent A', true),
    send('concurrent-new-upload', 'Concurrent B', true),
  ]);
  assert.deepEqual(concurrent.map((response) => response.status).sort(), [200, 409]);
  const conflict = concurrent.find((response) => response.status === 409);
  assert.equal((await conflict.json()).code, 'UPLOAD_EXISTS');
  console.log('ok - create-only uploads preserve undisplayed comics and only one concurrent request can claim an ID');

  const token = '1'.repeat(32);
  const receiptSlug = 'lost-processed-response';
  const committed = await send(receiptSlug, 'Original title', true, token);
  assert.equal(committed.status, 200, await committed.clone().text());
  const processedResult = await committed.json();
  const replayed = await send(receiptSlug, 'Changed title', true, token);
  assert.equal(replayed.status, 200);
  assert.deepEqual(await replayed.json(), processedResult, 'replaying the paid or free receipt cannot rewrite existing pages');
  async function receipt(headers, operationToken = token) {
    return fetch(`${site}/api/upload/result`, {
      method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ seriesSlug: receiptSlug, operationToken, kind: 'processed' }),
    });
  }
  assert.equal((await receipt({})).status, 401);
  assert.equal((await receipt(auth, '2'.repeat(32))).status, 404);
  const otherOwner = await contextFor('import-consent-other');
  const otherOwnerTab = await otherOwner.newPage();
  await otherOwnerTab.goto(`${site}/app`);
  await otherOwnerTab.getByTestId('gate-sign-in').click();
  await otherOwnerTab.getByTestId('account-btn').waitFor();
  const otherAuth = await otherOwnerTab.evaluate(async () => (await import('/src/firebase.ts')).getFirebaseAuthHeaders());
  assert.equal((await receipt(otherAuth)).status, 404, 'another account cannot retrieve the original receipt even with its token');
  assert.equal((await fetch(site + processedResult.manifestUrl.replace('manifest.json', 'import-result.private'), { headers: otherAuth })).status, 403);
  assert.deepEqual(await (await receipt(auth)).json(), processedResult);
  console.log('ok - completed upload receipts replay and remain private to the originating account and token');

  const missing = await page.evaluate(async () => {
    const { auth } = await import('/src/firebase.ts');
    const { sendImportUpload } = await import('/src/utils/importUploadClient.ts');
    let uploaded = false;
    let approvalCleared = false;
    try {
      await sendImportUpload({
        seriesSlug: 'missing-paid-result', operationToken: 'a'.repeat(32), kind: 'ai',
      }, auth.currentUser.uid, new AbortController().signal, true, async () => {
        uploaded = true;
        return new Response(null, { status: 200 });
      }, async () => { approvalCleared = true; });
      return { uploaded, approvalCleared, stopped: false };
    } catch {
      return { uploaded, approvalCleared, stopped: true };
    }
  });
  assert.deepEqual(missing, { uploaded: false, approvalCleared: true, stopped: true },
    'a missing paid receipt stops the old attempt before any new upload');

  const otherTab = await web.newPage();
  async function openWebUpload(tab) {
    await tab.waitForFunction(() => !history.state?.over);
    await tab.goto(`${site}/app/comics`);
    await tab.getByTestId('open-upload-pipeline-btn').click();
    const dialog = tab.getByTestId('upload-pipeline-modal');
    await dialog.locator('[data-testid="upload-auto-file-btn"]:enabled').waitFor();
    return { tab, dialog };
  }
  // Both tabs finish loading their own queue before either creates a new draft.
  const prepared = await Promise.all([openWebUpload(page), openWebUpload(otherTab)]);
  await Promise.all(prepared.map(async ({ dialog }) => {
    await dialog.getByLabel('Choose comic files').setInputFiles(processed('Same name, two tabs'));
    await dialog.locator('[data-testid="upload-submit-btn"]:enabled').waitFor();
  }));
  const ids = await Promise.all(prepared.map(async ({ tab, dialog }) => {
    const uploaded = tab.waitForResponse((response) => response.request().method() === 'POST' && response.url() === `${site}/api/upload/processed`);
    await dialog.getByTestId('upload-submit-btn').click();
    // Either device can publish before the other finishes its exact fingerprint lookup.
    const needsDuplicateChoice = await Promise.race([
      uploaded.then(() => false),
      dialog.getByRole('button', { name: 'Keep both', exact: true }).waitFor().then(() => true, () => false),
    ]);
    if (needsDuplicateChoice) {
      await dialog.getByRole('button', { name: 'Keep both', exact: true }).click();
      await dialog.getByTestId('upload-submit-btn').click();
    }
    const response = await uploaded;
    assert.equal(response.status(), 200, await response.text());
    const { seriesSlug: slug } = await response.json();
    assert.match(slug, /^import-[a-f0-9]{32}$/, 'ordinary imports use an opaque per-item ID');
    await dialog.waitFor({ state: 'detached' });
    return slug;
  }));
  assert.notEqual(ids[0], ids[1], 'same titles in different tabs never share a storage destination');
  console.log('ok - concurrent ordinary web imports use different IDs and both finish');

  const uid = await page.evaluate(async () => (await import('/src/firebase.ts')).auth.currentUser.uid);
  const { projectId, firestoreDatabaseId } = JSON.parse(fs.readFileSync('firebase-applet-config.json', 'utf8'));
  const database = `projects/${projectId}/databases/${firestoreDatabaseId}`;
  const outsidePageTitle = 'Archive Beyond the First Page';
  const deniedTitle = 'Unavailable Account Record';
  const seriesDoc = (slug, title, owner, updatedAt) => ({
    update: {
      name: `${database}/documents/users/${uid}/series/${slug}`,
      fields: {
        ownerId: { stringValue: owner }, seriesSlug: { stringValue: slug },
        englishTitle: { stringValue: title }, sourceType: { stringValue: 'uploaded' }, language: { stringValue: 'en' },
        chapterCount: { integerValue: '1' }, updatedAt: { timestampValue: updatedAt },
      },
    },
  });
  const fixtures = [
    seriesDoc('archive-beyond-the-first-page', outsidePageTitle, uid, '2000-01-01T00:00:00Z'),
    seriesDoc('unavailable-account-record', deniedTitle, 'another-reader', '2000-01-01T00:00:00Z'),
    ...Array.from({ length: 26 }, (_, i) => seriesDoc(`recent-fixture-${i}`, `Recent fixture ${i}`, uid, '2020-01-01T00:00:00Z')),
  ];
  const seeded = await fetch(`http://${process.env.FIRESTORE_EMULATOR_HOST}/v1/${database}/documents:commit`, {
    method: 'POST', headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
    body: JSON.stringify({ writes: fixtures }),
  });
  assert.equal(seeded.status, 200, await seeded.clone().text());
  const attemptedUploads = [];
  page.on('request', (request) => {
    if (request.method() === 'POST' && /\/api\/upload\/(processed|cloud-ocr)$/.test(request.url())) attemptedUploads.push(request.url());
  });
  const offPage = await openWebUpload(page);
  assert.equal(await page.getByText(outsidePageTitle, { exact: true }).count(), 0, 'the older comic is outside the initial library page');
  await offPage.dialog.getByLabel('Choose comic files').setInputFiles(processed(outsidePageTitle));
  await offPage.dialog.getByTestId('upload-submit-btn').click();
  await offPage.dialog.getByText('Possible duplicate', { exact: true }).first().waitFor();
  assert.deepEqual(attemptedUploads, [], 'a discovered duplicate is reviewed before dispatching an upload');
  await offPage.dialog.getByRole('button', { name: 'Skip', exact: true }).click();
  await page.keyboard.press('Escape');
  await offPage.dialog.waitFor({ state: 'detached' });

  const blocked = await openWebUpload(page);
  await blocked.dialog.getByLabel('Choose comic files').setInputFiles(processed(deniedTitle));
  await blocked.dialog.getByTestId('upload-submit-btn').click();
  await blocked.dialog.getByRole('button', { name: 'Retry', exact: true }).waitFor();
  assert.deepEqual(attemptedUploads, [], 'an off-page duplicate or a denied account lookup prevents uploading');
  await blocked.dialog.getByRole('button', { name: 'Skip', exact: true }).click();
  await page.keyboard.press('Escape');
  await blocked.dialog.waitFor({ state: 'detached' });
  console.log('ok - account duplicate review finds older entries and blocks uploads when the lookup fails');

  let savedBackgroundJob;
  let backgroundIdentification;
  let backgroundRequests = 0;
  await page.route(`${site}/api/upload/background`, (route) => route.fulfill({
    json: { enabled: true, quote: 0, maxPages: 10, jobs: savedBackgroundJob ? [savedBackgroundJob] : [] },
  }));
  await page.route(`${site}/api/upload/cloud-ocr`, async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    backgroundRequests++;
    const bytes = route.request().postDataBuffer().toString('latin1');
    assert.match(bytes, /name="background"\r\n\r\ntrue\r\n/);
    assert.match(bytes, /name="backgroundQuote"\r\n\r\n0\r\n/);
    const match = /name="backgroundId"\r\n\r\n([a-f0-9-]{36})\r\n/.exec(bytes);
    assert.ok(match, 'the background job has a durable operation ID');
    const details = /name="identification"\r\n\r\n([^\r\n]+)\r\n/.exec(bytes);
    assert.ok(details, 'the background job carries its private identification');
    backgroundIdentification = JSON.parse(details[1]);
    assert.ok(backgroundIdentification.fingerprint, 'background uploads keep their stable file fingerprint');
    savedBackgroundJob = { id: match[1], title: 'Background review', phase: 'queued' };
    await route.abort('connectionreset');
  });
  const backgroundReview = await openWebUpload(page);
  await backgroundReview.dialog.getByLabel('Choose comic files').setInputFiles([
    makeFile('Background review.webp', 'image/webp', picture), processed('Queued alongside background'),
  ]);
  await backgroundReview.dialog.getByRole('button', { name: 'Background review', exact: true }).click();
  await backgroundReview.dialog.getByRole('radio', { name: 'Read with AI', exact: true }).check();
  const backgroundOptIn = backgroundReview.dialog.getByRole('checkbox', { name: /Convert in the background/ });
  await backgroundOptIn.waitFor();
  assert.equal(await backgroundOptIn.isChecked(), false, 'a free background conversion starts with consent unchecked');
  assert.equal(await backgroundReview.dialog.getByTestId('upload-submit-btn').isDisabled(), true);
  await backgroundOptIn.check();
  assert.equal(backgroundRequests, 0, 'reviewing the quote never sends pages');
  await backgroundReview.dialog.getByTestId('upload-submit-btn').click();
  await backgroundReview.dialog.getByRole('button', { name: 'Retry', exact: true }).waitFor();
  await page.keyboard.press('Escape');
  await backgroundReview.dialog.waitFor({ state: 'detached' });
  const resumedBackground = await openWebUpload(page);
  await resumedBackground.dialog.getByText('Conversion pending', { exact: true }).waitFor();
  await resumedBackground.dialog.getByRole('button', { name: 'Background review', exact: true }).click();
  await resumedBackground.dialog.getByRole('button', { name: 'Retry', exact: true }).click();
  const recoveryOptions = resumedBackground.dialog.getByRole('group', { name: 'How do you want to read it?' });
  const reviewRecovery = recoveryOptions.getByRole('checkbox', { name: 'Check for the finished conversion' });
  assert.equal(await resumedBackground.dialog.getByRole('region', { name: 'Import queue' })
    .getByRole('checkbox', { name: 'Check for the finished conversion' }).count(), 0, 'background recovery is separate from bulk consent');
  assert.equal(await reviewRecovery.isChecked(), false, 'a reloaded background receipt needs explicit recovery');
  await reviewRecovery.check();
  await resumedBackground.dialog.getByTestId('upload-submit-btn').click();
  await resumedBackground.dialog.getByText('Queued. Open Add a comic again to check your background conversion.', { exact: true }).waitFor();
  const remainingPreview = resumedBackground.dialog.getByRole('region', { name: 'Comic import preview' });
  await remainingPreview.getByRole('heading', { name: 'Queued alongside background', exact: true }).waitFor();
  assert.equal(await resumedBackground.dialog.getByRole('button', { name: 'Background review', exact: true }).count(), 0,
    'the background item leaves the import batch while the other comic remains ready');
  await page.keyboard.press('Escape');
  await resumedBackground.dialog.waitFor({ state: 'detached' });
  assert.equal(backgroundRequests, 1, 'recovering a queued paid or free background job never uploads a second copy');
  savedBackgroundJob.phase = 'ready';
  const backgroundSlug = 'private-background-result';
  let acknowledged = false;
  await page.route(`${site}/api/upload/background/${savedBackgroundJob.id}`, (route) => {
    if (route.request().method() === 'DELETE') {
      acknowledged = true;
      return route.fulfill({ status: 204 });
    }
    return route.fulfill({ json: {
      ...processedResult,
      seriesSlug: backgroundSlug,
      manifest: { ...processedResult.manifest, english_title: savedBackgroundJob.title, series_title: savedBackgroundJob.title },
      identification: backgroundIdentification,
    } });
  });
  const readyBackground = await openWebUpload(page);
  await readyBackground.dialog.getByRole('button', { name: 'Save to your comics', exact: true }).click();
  await readyBackground.dialog.waitFor({ state: 'detached' });
  const savedBackground = await fetch(`http://${process.env.FIRESTORE_EMULATOR_HOST}/v1/${database}/documents/users/${uid}/series/${backgroundSlug}`, { headers: auth });
  assert.equal(savedBackground.status, 200, await savedBackground.clone().text());
  const { fields: backgroundFields } = await savedBackground.json();
  assert.deepEqual(backgroundFields.comicFingerprints.arrayValue.values.map((value) => value.stringValue), [backgroundIdentification.fingerprint]);
  assert.equal(acknowledged, true, 'the private background result is acknowledged after the account saves its metadata');
  await page.unroute(`${site}/api/upload/cloud-ocr`);
  await page.unroute(`${site}/api/upload/background`);
  console.log('ok - background conversion needs quote approval, recovers without reupload and saves its private fingerprint');

  async function abortOnAccountChange(ai) {
    const name = ai ? 'cross-account-ai' : 'cross-account-processed';
    const context = await contextFor(name + '-original');
    const tab = await context.newPage();
    await tab.goto(`${site}/app`);
    await tab.getByTestId('gate-sign-in').click();
    await tab.getByTestId('account-btn').waitFor();
    await tab.goto(`${site}/app/comics`);
    await tab.getByTestId('open-upload-pipeline-btn').click();
    const dialog = tab.getByTestId('upload-pipeline-modal');
    // Let the modal's quota check finish before delaying the upload's token lookup.
    await dialog.getByTestId('cloud-quota-summary').getByText('AI conversions left: 1').waitFor();
    const fixture = ai ? makeFile('Account switch.webp', 'image/webp', picture) : processed('Account switch');
    await dialog.getByLabel('Choose comic files').setInputFiles(fixture);
    if (ai) {
      await dialog.getByRole('radio', { name: 'Read with AI', exact: true }).check();
      await dialog.getByRole('checkbox', { name: 'Convert (uses 1 conversion)', exact: true }).check();
    }
    const sent = [];
    tab.on('request', (request) => {
      if (request.method() === 'POST' && /\/api\/(upload\/(processed|cloud-ocr|result)|conversion-progress)/.test(request.url())) {
        sent.push(request.url());
      }
    });
    await tab.evaluate(async () => {
      const { auth } = await import('/src/firebase.ts');
      const original = auth.currentUser;
      const token = await original.getIdToken();
      original.getIdToken = () => {
        window.importTokenWaiting = true;
        return new Promise((resolve) => { window.releaseImportToken = () => resolve(token); });
      };
    });
    const post = dialog.getByTestId('upload-submit-btn');
    await post.click();
    await tab.waitForFunction(() => window.importTokenWaiting === true);
    const switched = await tab.evaluate(async (reader) => {
      const { auth, signInWithGoogle, signOutUser } = await import('/src/firebase.ts');
      const oldUid = auth.currentUser.uid;
      await signOutUser();
      localStorage.setItem('test_reader', reader);
      await signInWithGoogle();
      window.releaseImportToken();
      // Wait until the blocked token continuation can attempt the network call.
      await new Promise((resolve) => setTimeout(resolve, 100));
      return { previous: oldUid, current: auth.currentUser?.uid };
    }, name + '-new');
    assert.ok(switched.current && switched.current !== switched.previous);
    await dialog.waitFor({ state: 'detached' });
    await tab.goto(`${site}/app/comics`);
    await tab.getByTestId('open-upload-pipeline-btn').click();
    await tab.getByTestId('upload-auto-file-btn').waitFor();
    assert.equal(await tab.getByText('Unfinished imports are ready for review.').count(), 0,
      'the new account cannot see the original account’s drafts');
    assert.deepEqual(sent, [], 'the old queue dispatches no comic or receipt request after the account changes');
    await context.close();
  }
  await abortOnAccountChange(false);
  await abortOnAccountChange(true);
  console.log('ok - account changes during token retrieval cancel queued processed and AI uploads');
  const guest = await contextFor('import-consent-guest-transition');
  await serveMobile(guest);
  const guestTab = await guest.newPage();
  await guestTab.goto('https://localhost/');
  await guestTab.getByTestId('empty-add-comic').click();
  const guestQueue = guestTab.getByTestId('add-comic');
  await guestQueue.getByLabel('Choose comic files').setInputFiles(makeFile('Guest pages.webp', 'image/webp', picture));
  await guestQueue.getByRole('radio', { name: 'Read with AI', exact: true }).check();
  const guestRequests = [];
  guestTab.on('request', (request) => {
    if (request.method() === 'POST' && request.url().includes('/api/upload/')) guestRequests.push(request.url());
  });
  await guestQueue.getByRole('button', { name: 'Sign in with Google', exact: true }).click();
  await guestTab.getByTestId('account-btn').waitFor();
  await guestQueue.waitFor({ state: 'detached' });
  assert.deepEqual(guestRequests, [], 'signing in discards the guest queue and sends none of its pages');
  await guest.close();
  console.log('ok - signing in closes a queued guest import');
} catch (error) {
  console.error(log);
  throw error;
} finally {
  await browser.close();
  gemini.close();
  if (server.exitCode === null) process.kill(-server.pid);
}
