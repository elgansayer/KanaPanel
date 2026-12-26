// Run with `npm run test:site`. Opens the built website as a visitor, with its service worker, as in production.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chromium } from 'playwright-core';

const PORT = 3065;
const site = `http://localhost:${PORT}`;
const step = (text) => console.log(`ok - ${text}`);
const browser = await chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome' });
const server = spawn('npx', ['tsx', 'server.ts'], {
  env: { ...process.env, PORT: String(PORT), NODE_ENV: 'production' },
  stdio: ['ignore', 'pipe', 'pipe'],
  detached: true,
});
let serverLog = '';
for (const stream of [server.stdout, server.stderr]) stream.on('data', (d) => (serverLog += d));

const isReader = async (tab) => {
  await tab.getByTestId('gate-sign-in').waitFor();
  assert.equal(await tab.locator('#root').count(), 1);
};
const isFrontPage = (tab) => tab.getByRole('heading', { name: 'Japanese comics, large enough to read' }).waitFor();

try {
  for (let i = 0; ; i += 1) {
    if (await fetch(`${site}/api/health`).then((r) => r.ok, () => false)) break;
    assert.ok(i < 60, `the server did not start:\n${serverLog}`);
    await new Promise((r) => setTimeout(r, 500));
  }
  assert.equal((await fetch(`${site}/sw.js`)).headers.get('cache-control'), 'no-store');

  const context = await browser.newContext();
  context.setDefaultTimeout(10_000);
  const tab = await context.newPage();
  await tab.goto(site);
  await isFrontPage(tab);
  await tab.getByRole('link', { name: 'Open the reader' }).first().click();
  await isReader(tab);
  step('the front page leads to the reader');

  // The service worker answers from here on
  await tab.waitForFunction(() => navigator.serviceWorker.controller, null, { timeout: 20_000 });
  // The front page repairs itself when it is shown at /app, which would hide the mistake
  await context.route('**/site/reader.js*', (route) => route.fulfill({ contentType: 'text/javascript', body: '' }));
  for (const path of ['/app', '/app?open=account-deletion']) {
    const answer = await tab.goto(site + path);
    assert.ok(answer.fromServiceWorker(), `the service worker answers ${path}`);
    assert.match(await answer.text(), /id="root"/, `${path} is the reader`);
    await isReader(tab);
  }
  await tab.goto(site);
  await isFrontPage(tab);
  step('with the service worker, /app is still the reader and / the front page');

  await context.setOffline(true);
  await tab.goto(`${site}/app`);
  assert.equal(await tab.locator('#root').count(), 1);
  step('/app opens without internet');
} catch (err) {
  console.error(serverLog.slice(-2000));
  throw err;
} finally {
  await browser.close();
  process.kill(-server.pid);
}
