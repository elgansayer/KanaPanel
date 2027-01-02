// Reads a new account's first comic from a publisher's link. Run with `npm run test:signed-in link`.
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import { chromium } from 'playwright-core';

const PORT = 3057;
const SERVER_PORT = 3059;
const GEMINI_PORT = 3058;
const site = `http://127.0.0.1:${PORT}`;
const step = (text) => console.log(`ok - ${text}`);
const { projectId, firestoreDatabaseId } = JSON.parse(fs.readFileSync('firebase-applet-config.json', 'utf8'));
const firestoreDocs = `http://127.0.0.1:8085/v1/projects/${projectId}/databases/${firestoreDatabaseId}/documents`;


// No comics of others come with the site, so the one from the link is the first
fs.mkdirSync('data/processed', { recursive: true });
fs.writeFileSync('data/processed/library.json', JSON.stringify({ default_series: '', series: [] }));

let geminiCalls = 0;
let pendingGemini = Promise.resolve();
let releaseGemini = () => {};
function holdGemini() {
  pendingGemini = new Promise((resolve) => { releaseGemini = resolve; });
}
const gemini = http.createServer((req, res) => {
  req.resume();
  geminiCalls += 1;
  const text = JSON.stringify({
    reading_direction: 'rtl',
    tags: [
      { code: 'cats', confidence: 0.95 },
      { code: 'funny', confidence: 0.65 },
      { code: 'cute', confidence: 0.6 },
      { code: 'school', confidence: 0.94 },
    ],
    panels: [{ box_2d: [0, 0, 1000, 1000] }],
    dialogues: [{ speaker_id: 'A', language: 'ja', text: '猫です。', reading: 'ねこ です。', romanization: 'neko desu', translation: 'It is a cat.', box_2d: [80, 780, 140, 860] }],
  });
  void Promise.all([pendingGemini, new Promise((resolve) => setTimeout(resolve, 1500))]).then(() => {
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ id: 'test', status: 'completed', steps: [{ type: 'model_output', content: [{ type: 'text', text }] }] }));
  });
});
await new Promise((resolve) => gemini.listen(GEMINI_PORT, '127.0.0.1', resolve));
fs.writeFileSync('.env', `GEMINI_API_KEY=server-test-key-000000000000\nGOOGLE_GEMINI_BASE_URL=http://127.0.0.1:${GEMINI_PORT}\n`);

const server = spawn('npx', ['tsx', '--import', './tests/signed-in/publisher.mjs', 'server.ts'], {
  // An administrator, because a reader has only one free conversion
  env: { ...process.env, ADMIN_EMAILS: 'link-reader@example.com', PORT: String(SERVER_PORT), NODE_ENV: 'development', DISABLE_HMR: 'true', FIREBASE_AUTH_EMULATOR_HOST: '127.0.0.1:9099', VITE_FIREBASE_EMULATORS: 'true' },
  stdio: ['ignore', 'pipe', 'pipe'],
  detached: true,
});
let serverLog = '';
for (const stream of [server.stdout, server.stderr]) stream.on('data', (d) => (serverLog += d));
const browser = await chromium.launch({ args: ['--disable-features=LocalNetworkAccessChecks'], executablePath: process.env.CHROME ?? '/usr/bin/google-chrome' });

/** Stands in for Cloudflare, which gives up on a slow answer while the server works on. */
const proxy = http.createServer(async (req, res) => {
  // The app asks for the chapters before the search for them starts, as when saving to the account takes a moment
  if (req.url === '/api/series/auto-scrape') await new Promise((resolve) => setTimeout(resolve, 800));
  const onward = http.request({ port: SERVER_PORT, host: '127.0.0.1', method: req.method, path: req.url, headers: req.headers }, (answer) => {
    clearTimeout(timer);
    res.writeHead(answer.statusCode, answer.headers);
    answer.pipe(res);
  });
  // The website cases exercise a proxy cut. The app checks normal cross-origin requests.
  const cut = req.url === '/api/series/convert-chapter' && req.headers.origin === site;
  const timer = setTimeout(() => {
    onward.destroy();
    res.writeHead(524, { 'Content-Type': 'text/html' }).end('<html>A timeout occurred</html>');
  }, cut ? 1000 : 60_000);
  onward.on('error', () => {
    clearTimeout(timer);
    if (!res.headersSent) res.writeHead(502).end();
  });
  req.pipe(onward);
});
await new Promise((resolve) => proxy.listen(PORT, '127.0.0.1', resolve));
async function newReader() {
  const context = await browser.newContext({ viewport: { width: 1100, height: 800 }, serviceWorkers: 'block' });
  context.setDefaultTimeout(15_000);
  context.setDefaultNavigationTimeout(60_000);
  // Other suites use the default reader in this same Firestore emulator.
  await context.addInitScript(() => localStorage.setItem('test_reader', 'link-reader'));
  // Not context.route(): that turns the browser's cache off, which the comic must open with
  const tab = await context.newPage();
  await tab.goto(`${site}/app`);
  await tab.getByTestId('gate-sign-in').click({ timeout: 30_000 });
  await tab.getByTestId('account-btn').waitFor();
  return tab;
}
async function addLink(tab, episode) {
  await tab.getByRole('button', { name: 'My comics' }).last().click();
  await tab.getByLabel('Chapter link').fill(`${episode === 123 ? 'v' : ''}https://tonarinoyj.jp/episode/${episode}`);
  await tab.getByLabel('Chapter link').press('Enter');
}
async function showAllComicLanguages(tab) {
  await tab.getByTestId('comic-filter-toggle').click();
  const sheet = tab.getByTestId('comic-filter-sheet');
  await sheet.waitFor();
  const picker = tab.getByTestId('comic-language-picker');
  if (await picker.locator('option[value="*"]').count()) await picker.selectOption('*');
  await tab.getByTestId('comic-filter-done').click();
  await sheet.waitFor({ state: 'detached' });
}

const progressOfSix = (tab) => tab.getByTestId('conversion-progress')
  .getByRole('progressbar', { name: 'Pages read' })
  .and(tab.locator('[aria-valuemax="6"][aria-valuenow="0"]'));

try {
  for (let i = 0; ; i += 1) {
    if (await fetch(`${site}/api/health`).then((r) => r.ok, () => false)) break;
    assert.ok(i < 60, `the server did not start:\n${serverLog}`);
    await new Promise((r) => setTimeout(r, 500));
  }
  const tab = await newReader();
  const cuts = [];
  tab.on('request', (request) => request.url().includes('/api/panels/split-chapter') && cuts.push(request.url()));

  holdGemini();
  const proxyCut = tab.waitForResponse((res) => res.url().endsWith('/api/series/convert-chapter') && res.status() === 524);
  await addLink(tab, 123);
  await progressOfSix(tab).waitFor();
  await tab.getByTestId('conversion-progress').getByText('come back later').waitFor();
  await proxyCut;
  releaseGemini();
  step('the first comic from a link opens, and says that it takes a while');

  await tab.getByTestId('action-notice-banner').getByText('Ready to read').waitFor();
  await tab.getByTestId('conversion-progress').waitFor({ state: 'detached' });
  assert.equal(geminiCalls, 6, 'every page is read once');
  assert.equal(await tab.getByRole('alert').count(), 0);
  await tab.getByText('ねこ').first().waitFor();
  assert.deepEqual(cuts, [], 'the cut without AI does not replace the text that was read');
  step('it becomes readable although the connection was cut while the server worked');

  const { uid, auth } = await tab.evaluate(async () => {
    const { auth, getFirebaseAuthHeaders } = await import('/src/firebase.ts');
    return { uid: auth.currentUser.uid, auth: await getFirebaseAuthHeaders() };
  });
  for (let attempt = 0; ; attempt++) {
    const profile = await fetch(`${firestoreDocs}/users/${uid}`, { headers: auth });
    if (profile.ok) break;
    assert.equal(profile.status, 404, 'only wait while the owned profile is being created');
    assert.ok(attempt < 40, 'the signed-in profile was created');
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  const slug = 'language-tags-fixture';
  const doc = `projects/${projectId}/databases/${firestoreDatabaseId}/documents/users/${uid}/series/${slug}`;
  const commit = (write) => fetch(`${firestoreDocs}:commit`, {
    method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' },
    body: JSON.stringify({ writes: [write] }),
  });
  const tagField = (tags) => ({
    arrayValue: { values: tags.map((tag) => typeof tag === 'string' ? { stringValue: tag } : { integerValue: String(tag) }) },
  });
  const serverTime = (fieldPath) => ({ fieldPath, setToServerValue: 'REQUEST_TIME' });
  const fields = Object.fromEntries(Object.entries({
    ownerId: uid, seriesSlug: slug, englishTitle: 'Language tags', japaneseTitle: 'Language tags',
    titleKana: 'Language tags', coverImageUrl: '', sourceSite: 'KanaPanel', startUrl: 'https://kanapanel.com/',
    lastEpisodeUrl: '', manifestUrl: '', sourceType: 'uploaded',
  }).map(([key, stringValue]) => [key, { stringValue }]));
  assert.equal((await commit({
    update: { name: doc, fields: { ...fields, chapterCount: { integerValue: '0' }, tagSuggestions: tagField(['cats', 'language:zh-Hant']) } },
    updateTransforms: ['createdAt', 'updatedAt'].map(serverTime),
    currentDocument: { exists: false },
  })).status, 200);
  const changeSuggestedTags = (tags) => commit({
    update: { name: doc, fields: { tagSuggestions: tagField(tags) } },
    updateMask: { fieldPaths: ['tagSuggestions'] },
    updateTransforms: [serverTime('updatedAt')],
    currentDocument: { exists: true },
  });
  assert.equal((await changeSuggestedTags(['cats', 'language:ja|language:th'])).status, 403);
  assert.equal((await changeSuggestedTags(['language:und'])).status, 403);
  assert.equal((await changeSuggestedTags(['language:ja', 42])).status, 403);
  assert.equal((await changeSuggestedTags(Array(51).fill('cats'))).status, 403);
  step('account rules accept language tags and reject malformed or oversized tag lists');

  // Another conversion, with the page closed in the middle
  geminiCalls = 0;
  holdGemini();
  await tab.context().close();
  const second = await newReader();
  await addLink(second, 456);
  await progressOfSix(second).waitFor();
  await second.close();
  const back = await second.context().newPage();
  await back.goto(`${site}/app`);
  await progressOfSix(back).waitFor();
  if (process.env.SCREENSHOTS) await back.screenshot({ path: `${process.env.SCREENSHOTS}/link-progress.png` });
  step('coming back while it works shows the progress again');
  releaseGemini();
  await back.getByTestId('action-notice-banner').getByText('Ready to read').waitFor({ timeout: 25_000 });
  assert.equal(geminiCalls, 6, 'coming back does not start it again');
  step('and the comic opens when it is ready');

  // A link that finds nothing says so
  await back.route('**/api/series/auto-scrape', (route) =>
    route.fulfill({ status: 429, json: { error: 'Hourly auto-scrape limit reached. Please try again later.' } }));
  await back.route('**/api/series/scrape-status/**', (route) => route.fulfill({ json: { status: 'idle', chapters: [], discoveredCount: 0 } }));
  await addLink(back, 789);
  await back.getByRole('alert').filter({ hasText: 'limit reached' }).waitFor();
  assert.equal(await back.getByText('Loading panels').count(), 0);
  step('a link that cannot be opened says why, instead of loading for ever');
  await back.context().close();

  const retryTab = await newReader();
  const ocrFailure = 'AI could not read the selected pages.';
  const ocrResponse = { status: 502, json: { error: `Cloud Gemini OCR failed: ${ocrFailure}` } };
  const conversionPath = '**/api/series/convert-chapter';
  await retryTab.route(conversionPath, (route) => route.fulfill(ocrResponse), { times: 1 });
  await addLink(retryTab, 321);
  const notice = retryTab.getByTestId('action-notice-banner');
  await notice.getByText(ocrFailure, { exact: true }).waitFor();
  const status = retryTab.getByTestId('action-notice-status');
  assert.equal(await status.getAttribute('role'), 'status');
  assert.equal(await status.textContent(), ocrFailure);
  assert.equal(await retryTab.getByRole('alert').filter({ hasText: ocrFailure }).count(), 0);

  assert.equal(await retryTab.getByTestId('convert-chapter-cloud-btn').count(), 0);
  await retryTab.getByTestId('chapter-more-btn').click();
  const menu = retryTab.getByTestId('chapter-more');
  const readWithAi = menu.getByRole('button', { name: 'Read with AI', exact: true });
  const { promise: retried, resolve: holdRetry } = Promise.withResolvers();
  await retryTab.route(conversionPath, holdRetry, { times: 1 });
  await readWithAi.click();
  const retry = await retried;
  await menu.waitFor({ state: 'detached' });
  await notice.waitFor({ state: 'detached' });
  await retry.fulfill(ocrResponse);
  await notice.getByText(ocrFailure, { exact: true }).waitFor();
  await notice.getByRole('button', { name: 'Close message' }).click();
  await notice.waitFor({ state: 'detached' });
  await retryTab.context().close();
  step('the chapter menu retries Read with AI and OCR failures appear as dismissible notices');

  // A regular reader, on the store build's own origin with no website cookie.
  execFileSync('npx', ['vite', 'build', '--mode', 'mobile', '--logLevel', 'error'], {
    env: { ...process.env, VITE_API_BASE_URL: site, VITE_FIREBASE_EMULATORS: 'true' },
  });
  const app = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  app.setDefaultTimeout(30_000);
  await app.addInitScript(() => localStorage.setItem('test_reader', 'tonari-reader'));
  await app.route('https://localhost/**', (route) => {
    const file = `dist-mobile${new URL(route.request().url()).pathname.replace(/\/$/, '/index.html')}`;
    return fs.existsSync(file) ? route.fulfill({ path: file }) : route.fulfill({ status: 404 });
  });
  geminiCalls = 0;
  await app.goto('https://localhost/');
  await app.getByRole('button', { name: /^Sign in with Google/ }).first().click();
  await app.getByTestId('account-btn').waitFor();
  await app.getByRole('button', { name: 'My comics' }).last().click();
  await app.getByRole('button', { name: 'Add a comic' }).first().click();
  await app.getByText('Add from a link').click();
  const episode = 'https://tonarinoyj.jp/episode/13932016480028985383';
  await app.locator('input[type=url]').fill('v' + episode);
  const lookup = app.waitForRequest((r) => r.method() === 'POST' && r.url().endsWith('/api/series/lookup'));
  const conversion = app.waitForResponse((res) =>
    res.request().method() === 'POST' && res.url().endsWith('/api/series/convert-chapter'));
  await app.getByRole('button', { name: 'Read this link' }).click();
  assert.equal((await lookup).postDataJSON().url, episode);
  await app.getByTestId('action-notice-banner').getByText('Ready to read').waitFor();
  assert.equal(geminiCalls, 6);
  const response = await conversion;
  assert.equal(response.status(), 200);
  const converted = await response.json();
  assert.equal(converted.tag_confidence.school, 0.94, 'the uploader receives the confidence used for tagging');
  assert.deepEqual(converted.tag_suggestions, ['cats', 'cute', 'funny', 'school']);
  const seriesSlug = 'tonarinoyj-jp-13932016480028985383';
  const chapterUrl = `${site}/data/processed/${seriesSlug}/${converted.chapter_id}/data.json`;
  const authorization = await response.request().headerValue('authorization');
  assert.ok(authorization);
  const cached = await fetch(chapterUrl, { headers: { authorization } });
  assert.equal(cached.status, 200);
  const cachedChapter = await cached.json();
  assert.equal(Object.hasOwn(cachedChapter, 'tag_confidence'), false);
  assert.equal(Object.hasOwn(cachedChapter, 'tag_suggestions'), false);
  step('only the conversion response carries confidence and suggestions');
  // The chapter can open before the account library has received its suggestions.
  await app.waitForFunction(({ slug, pending, applied }) => Object.keys(localStorage).some((key) =>
    key.startsWith('kanapanel.account_series.v1::') &&
    JSON.parse(localStorage.getItem(key)).some(({ series_slug, tags, tag_suggestions }) =>
      series_slug === slug &&
      pending.every((tag) => tag_suggestions?.includes(tag)) &&
      applied.every((tag) => tags?.includes(tag)))),
  { slug: seriesSlug, pending: ['cute', 'funny'], applied: ['cats', 'school'] });
  await app.reload();
  await app.getByRole('button', { name: 'My comics' }).last().click();
  await showAllComicLanguages(app);
  await app.getByTestId('comic-tonarinoyj-jp-13932016480028985383').waitFor();
  step('a non-admin adds a Tonari episode in the store app and finds it again after restart');
  await app.getByTestId('comic-more-tonarinoyj-jp-13932016480028985383').click();
  await app.getByTestId('edit-comic-btn').click();
  const edit = app.getByTestId('edit-comic');
  const suggestions = edit.getByRole('group', { name: 'AI suggestions' });
  const applied = edit.getByRole('group', { name: 'Tags', exact: true });
  assert.equal(await applied.getByLabel('Cats', { exact: true }).isChecked(), true);
  assert.equal(await applied.getByLabel('School', { exact: true }).isChecked(), true);
  await suggestions.getByLabel('Funny', { exact: true }).check();
  assert.equal(await suggestions.getByLabel('Cute', { exact: true }).isChecked(), false);
  await edit.getByRole('button', { name: 'Save', exact: true }).click();
  await edit.waitFor({ state: 'detached' });
  await app.reload();
  await app.getByRole('button', { name: 'My comics' }).last().click();
  await showAllComicLanguages(app);
  await app.getByTestId('comic-filter-toggle').click();
  await app.getByTestId('comic-filter-sheet').waitFor();
  const tags = app.getByTestId('comic-tag-picker');
  await tags.selectOption('funny');
  await app.getByTestId('comic-filter-done').click();
  await app.getByTestId('comic-filter-sheet').waitFor({ state: 'detached' });
  const saved = app.getByTestId('comic-tonarinoyj-jp-13932016480028985383');
  await saved.waitFor();
  await app.getByTestId('comic-filter-toggle').click();
  await app.getByTestId('comic-filter-sheet').waitFor();
  await tags.selectOption('cute');
  await app.getByTestId('comic-filter-done').click();
  await app.getByTestId('comic-filter-sheet').waitFor({ state: 'detached' });
  await saved.waitFor({ state: 'detached' });
  step('AI tag suggestions survive restart and only accepted tags become filters');
} catch (err) {
  console.error(serverLog.slice(-3000));
  if (process.env.SCREENSHOTS) for (const c of browser.contexts()) for (const t of c.pages()) await t.screenshot({ path: `${process.env.SCREENSHOTS}/link-failure.png` });
  for (const c of browser.contexts()) for (const t of c.pages()) console.error((await t.locator('body').innerText()).slice(0, 800));
  throw err;
} finally {
  releaseGemini();
  await browser.close();
  proxy.close();
  proxy.closeAllConnections();
  gemini.close();
  gemini.closeAllConnections();
  process.kill(-server.pid);
}
