// Reads a new account's first comic from a publisher's link. Run with `npm run test:signed-in link`.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import { chromium } from 'playwright-core';

const PORT = 3057;
const SERVER_PORT = 3059;
const GEMINI_PORT = 3058;
const site = `http://127.0.0.1:${PORT}`;
const step = (text) => console.log(`ok - ${text}`);

// No comics of others come with the site, so the one from the link is the first
fs.mkdirSync('data/processed', { recursive: true });
fs.writeFileSync('data/processed/library.json', JSON.stringify({ default_series: '', series: [] }));

let geminiCalls = 0;
let geminiMs = 1500;
const gemini = http.createServer((req, res) => {
  req.resume();
  geminiCalls += 1;
  const text = JSON.stringify({
    reading_direction: 'rtl',
    panels: [{ box_2d: [0, 0, 1000, 1000] }],
    dialogues: [{ speaker_id: 'A', language: 'ja', text: '猫です。', reading: 'ねこ です。', romanization: 'neko desu', translation: 'It is a cat.', box_2d: [80, 780, 140, 860] }],
  });
  setTimeout(() => {
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ id: 'test', status: 'completed', steps: [{ type: 'model_output', content: [{ type: 'text', text }] }] }));
  }, geminiMs);
});
await new Promise((resolve) => gemini.listen(GEMINI_PORT, '127.0.0.1', resolve));
fs.writeFileSync('.env', `GEMINI_API_KEY=server-test-key-000000000000\nGOOGLE_GEMINI_BASE_URL=http://127.0.0.1:${GEMINI_PORT}\n`);

const server = spawn('npx', ['tsx', '--import', './tests/signed-in/publisher.mjs', 'server.ts'], {
  // An administrator, because a reader has only one free conversion
  env: { ...process.env, ADMIN_EMAILS: 'reader@example.com', PORT: String(SERVER_PORT), NODE_ENV: 'development', DISABLE_HMR: 'true', FIREBASE_AUTH_EMULATOR_HOST: '127.0.0.1:9099', VITE_FIREBASE_EMULATORS: 'true' },
  stdio: ['ignore', 'pipe', 'pipe'],
  detached: true,
});
let serverLog = '';
for (const stream of [server.stdout, server.stderr]) stream.on('data', (d) => (serverLog += d));
const browser = await chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome' });

/** Stands in for Cloudflare, which gives up on a slow answer while the server works on. */
const proxy = http.createServer(async (req, res) => {
  // The app asks for the chapters before the search for them starts, as when saving to the account takes a moment
  if (req.url === '/api/series/auto-scrape') await new Promise((resolve) => setTimeout(resolve, 800));
  const onward = http.request({ port: SERVER_PORT, host: '127.0.0.1', method: req.method, path: req.url, headers: req.headers }, (answer) => {
    clearTimeout(timer);
    res.writeHead(answer.statusCode, answer.headers);
    answer.pipe(res);
  });
  const timer = setTimeout(() => {
    onward.destroy();
    res.writeHead(524, { 'Content-Type': 'text/html' }).end('<html>A timeout occurred</html>');
  }, req.url === '/api/series/convert-chapter' ? 1000 : 60_000);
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
  // Not context.route(): that turns the browser's cache off, which the comic must open with
  const tab = await context.newPage();
  await tab.goto(`${site}/app`);
  await tab.getByTestId('gate-sign-in').click();
  await tab.getByTestId('account-btn').waitFor();
  return tab;
}
async function addLink(tab, episode) {
  await tab.goto(`${site}/app/comics`);
  await tab.getByLabel('Chapter link').fill(`https://tonarinoyj.jp/episode/${episode}`);
  await tab.getByLabel('Chapter link').press('Enter');
}

try {
  for (let i = 0; ; i += 1) {
    if (await fetch(`${site}/api/health`).then((r) => r.ok, () => false)) break;
    assert.ok(i < 60, `the server did not start:\n${serverLog}`);
    await new Promise((r) => setTimeout(r, 500));
  }
  const tab = await newReader();
  const cuts = [];
  tab.on('request', (request) => request.url().includes('/api/panels/split-chapter') && cuts.push(request.url()));

  await addLink(tab, 123);
  await tab.getByTestId('conversion-progress').getByText(/of 6 pages/).waitFor();
  await tab.getByTestId('conversion-progress').getByText('come back later').waitFor();
  step('the first comic from a link opens, and says that it takes a while');

  await tab.getByTestId('action-notice-banner').getByText('Ready to read').waitFor();
  await tab.getByTestId('conversion-progress').waitFor({ state: 'detached' });
  assert.equal(geminiCalls, 6, 'every page is read once');
  assert.equal(await tab.getByRole('alert').count(), 0);
  await tab.getByText('ねこ').first().waitFor();
  assert.deepEqual(cuts, [], 'the cut without AI does not replace the text that was read');
  step('it becomes readable although the connection was cut while the server worked');

  // Another conversion, with the page closed in the middle
  geminiCalls = 0;
  geminiMs = 3000;
  await tab.context().close();
  const second = await newReader();
  await addLink(second, 456);
  await second.getByTestId('conversion-progress').getByText(/of 6 pages/).waitFor();
  await second.close();
  const back = await second.context().newPage();
  await back.goto(`${site}/app`);
  await back.getByTestId('conversion-progress').getByText(/of 6 pages/).waitFor();
  if (process.env.SCREENSHOTS) await back.screenshot({ path: `${process.env.SCREENSHOTS}/link-progress.png` });
  step('coming back while it works shows the progress again');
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
} catch (err) {
  console.error(serverLog.slice(-3000));
  if (process.env.SCREENSHOTS) for (const c of browser.contexts()) for (const t of c.pages()) await t.screenshot({ path: `${process.env.SCREENSHOTS}/link-failure.png` });
  for (const c of browser.contexts()) for (const t of c.pages()) console.error((await t.locator('body').innerText()).slice(0, 800));
  throw err;
} finally {
  await browser.close();
  proxy.close();
  proxy.closeAllConnections();
  gemini.close();
  gemini.closeAllConnections();
  process.kill(-server.pid);
}
