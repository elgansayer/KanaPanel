// Real Firebase emulator sign-in and upload storage, with no external AI service.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { chromium } from 'playwright-core';
import { zipSync, strToU8 } from 'fflate';
import sharp from 'sharp';

const port = 3067;
const site = `http://127.0.0.1:${port}`;
const env = {
  ...process.env, PORT: String(port), NODE_ENV: 'development', DISABLE_HMR: 'true',
  FIREBASE_AUTH_EMULATOR_HOST: '127.0.0.1:9099', VITE_FIREBASE_EMULATORS: 'true',
  GEMINI_API_KEY: 'server-test-key-000000000000', GOOGLE_GEMINI_BASE_URL: 'http://127.0.0.1:9',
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

try {
  for (let attempt = 0; !(await fetch(`${site}/api/health`).then((response) => response.ok, () => false)); attempt += 1) {
    assert.ok(attempt < 80 && server.exitCode === null, log);
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  assert.equal(await built, 0, 'mobile app must build');
  const phone = await contextFor('import-consent-phone');
  await phone.route('https://localhost/**', (route) => {
    const file = `dist-mobile${new URL(route.request().url()).pathname.replace(/\/$/, '/index.html')}`;
    return fs.existsSync(file) ? route.fulfill({ path: file }) : route.fulfill({ status: 404, body: '' });
  });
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
  await reviewed.dialog.getByRole('radio', { name: 'Read with AI', exact: true }).check();
  const aiApproval = reviewed.dialog.getByRole('checkbox', { name: /^Send the selected pages to KanaPanel/ });
  await aiApproval.check();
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

  const web = await contextFor('import-consent-web');
  const page = await web.newPage();
  await page.goto(`${site}/app`);
  await page.getByTestId('gate-sign-in').click();
  await page.getByTestId('account-btn').waitFor();
  const auth = await page.evaluate(async () => {
    const { getFirebaseAuthHeaders } = await import('/src/firebase.ts');
    return getFirebaseAuthHeaders();
  });

  function send(slug, title, createOnly) {
    const form = new FormData();
    form.append('seriesSlug', slug);
    form.append('englishTitle', title);
    if (createOnly) form.append('createOnly', '1');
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

  const otherTab = await web.newPage();
  async function prepareWebUpload(tab) {
    await tab.goto(`${site}/app/comics`);
    await tab.getByTestId('open-upload-pipeline-btn').click();
    const dialog = tab.getByTestId('upload-pipeline-modal');
    await dialog.getByLabel('Choose comic files').setInputFiles(processed('Same name, two tabs'));
    await dialog.locator('[data-testid="upload-submit-btn"]:enabled').waitFor();
    return { tab, dialog };
  }
  const prepared = await Promise.all([prepareWebUpload(page), prepareWebUpload(otherTab)]);
  const ids = await Promise.all(prepared.map(async ({ tab, dialog }) => {
    const uploaded = tab.waitForResponse((response) => response.request().method() === 'POST' && response.url() === `${site}/api/upload/processed`);
    await dialog.getByTestId('upload-submit-btn').click();
    const response = await uploaded;
    assert.equal(response.status(), 200, await response.text());
    const { seriesSlug: slug } = await response.json();
    assert.match(slug, /^import-[a-f0-9]{32}$/, 'ordinary imports use an opaque per-item ID');
    await dialog.waitFor({ state: 'detached' });
    return slug;
  }));
  assert.notEqual(ids[0], ids[1], 'same titles in different tabs never share a storage destination');
  console.log('ok - concurrent ordinary web imports use different IDs and both finish');
} catch (error) {
  console.error(log);
  throw error;
} finally {
  await browser.close();
  if (server.exitCode === null) process.kill(-server.pid);
}
