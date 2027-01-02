// Run with `npm run test:site`. Opens the built website as a visitor, with its service worker, as in production.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { chromium } from 'playwright-core';

const PORT = 3065;
const site = `http://localhost:${PORT}`;
const step = (text) => console.log(`ok - ${text}`);
const browser = await chromium.launch({
  executablePath: process.env.CHROME ?? '/usr/bin/google-chrome',
  args: ['--use-fake-device-for-media-stream'],
});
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
const isFrontPage = (tab) => tab.getByRole('heading', { name: 'Comics, large enough to read' }).waitFor();

try {
  for (let i = 0; ; i += 1) {
    if (await fetch(`${site}/api/health`).then((r) => r.ok, () => false)) break;
    assert.ok(i < 60, `the server did not start:\n${serverLog}`);
    await new Promise((r) => setTimeout(r, 500));
  }
  assert.equal((await fetch(`${site}/sw.js`)).headers.get('cache-control'), 'no-store');
  for (const path of ['/app', '/app/comics', '/app/library', '/app/island', '/app/guide', '/admin']) {
    assert.equal((await fetch(site + path)).headers.get('permissions-policy'), 'camera=(), microphone=(self), geolocation=()');
  }
  for (const path of ['/', '/th', '/app/privacy/', '/app/account-deletion/', '/api/health']) {
    assert.equal((await fetch(site + path)).headers.get('permissions-policy'), 'camera=(), microphone=(), geolocation=()');
  }

  const context = await browser.newContext({ permissions: ['microphone'] });
  context.setDefaultTimeout(10_000);
  const tab = await context.newPage();
  await tab.goto(site);
  await isFrontPage(tab);
  assert.equal(await tab.evaluate(() => document.featurePolicy.allowsFeature('microphone')), false);
  await tab.getByRole('link', { name: 'Open the reader' }).first().click();
  await isReader(tab);
  assert.equal(await tab.evaluate(async () => {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const hasAudio = stream.getAudioTracks().length > 0;
    stream.getTracks().forEach((track) => track.stop());
    return hasAudio;
  }), true);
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
    assert.equal(await tab.evaluate(() => document.featurePolicy.allowsFeature('microphone')), true);
  }
  await tab.goto(site);
  await isFrontPage(tab);
  step('with the service worker, /app is still the reader and / the front page');

  await context.setOffline(true);
  await tab.goto(`${site}/app`);
  assert.equal(await tab.locator('#root').count(), 1);
  step('/app opens without internet');

  // --- The front page in the visitor's language ---
  const pageFor = (languages) => fetch(site, { headers: languages ? { 'Accept-Language': languages } : {}, redirect: 'manual' });
  for (const [languages, address] of [['th-TH,th;q=0.9,en;q=0.8', '/th'], ['zh-TW', '/zh-Hant'], ['pt-BR,pt', '/pt']]) {
    const res = await pageFor(languages);
    assert.deepEqual([res.status, res.headers.get('location')], [302, address]);
    assert.match(res.headers.get('vary'), /Accept-Language/);
  }
  for (const languages of [null, 'en-GB', 'xx']) assert.equal((await pageFor(languages)).status, 200, 'everybody else gets English');
  const sitemap = await (await fetch(`${site}/sitemap.xml`)).text();
  for (const code of fs.readdirSync('site/text').map((file) => file.slice(0, -5))) {
    assert.ok(sitemap.includes(`<loc>https://kanapanel.com/${code}</loc>`), `${code} is in the sitemap`);
  }

  for (const language of ['th', 'ar', 'ru', 'ta']) {
    const texts = JSON.parse(fs.readFileSync(`site/text/${language}.json`, 'utf8'));
    const visitor = await browser.newContext({ locale: language, viewport: { width: 360, height: 800 } });
    visitor.setDefaultTimeout(10_000);
    const page = await visitor.newPage();
    const mistakes = [];
    page.on('console', (message) => message.type() === 'error' && mistakes.push(message.text()));
    await page.goto(site);
    assert.equal(new URL(page.url()).pathname, `/${language}`);
    await page.getByRole('heading', { name: texts['Comics, large enough to read'] }).waitFor();
    assert.equal(await page.evaluate(() => document.documentElement.dir), language === 'ar' ? 'rtl' : 'ltr');
    const shown = await page.locator('body').innerText();
    const english = Object.entries(texts).filter(([text, own]) => text !== own && text.length > 12 && shown.includes(text));
    assert.deepEqual(english, [], 'texts that stayed English');
    await page.locator('#size').fill('200');
    if (process.env.SCREENSHOTS) await page.screenshot({ path: `${process.env.SCREENSHOTS}/front-${language}.png`, fullPage: true });
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    assert.ok(wide <= 0, `the front page in ${language} at 200% is ${wide}px too wide`);
    assert.deepEqual(mistakes, []);

    // The reader starts in the language of the page, also when the browser has another one
    await page.locator('a[href="/app"]').filter({ visible: true }).first().click();
    await page.locator(`html[lang="${language}"]`).waitFor({ state: 'attached' });
    await page.getByTestId('gate-sign-in').waitFor();
    if (language === 'th') {
      await page.waitForFunction(() => navigator.serviceWorker.controller, null, { timeout: 20_000 });
      await page.reload();
      await page.locator('html[lang="th"]').waitFor({ state: 'attached' });
      await visitor.setOffline(true);
      await page.reload();
      await page.locator('html[lang="th"]').waitFor({ state: 'attached' });
      await page.getByTestId('gate-sign-in').waitFor();
    }
    await visitor.close();
  }
  const chooser = await browser.newContext({ locale: 'en-GB' });
  const choice = await chooser.newPage();
  await choice.goto(site);
  for (const [comic, language, words, tap, meaning] of [
    ['th', 'th', 'อ๊ะ ฝน ตก', 'ฝน', 'fon: Oh, it’s raining.'],
    ['ar', 'ar', 'أوه، إنها تمطر.', 'تمطر.', 'tumtir: Oh, it’s raining.'],
    ['fr', 'fr', 'Oh, il pleut.', 'pleut.', 'Oh, it’s raining.'],
    ['ja', 'ja', 'あ、 あめ だ。', 'あめ', 'ame: rain, written 雨'],
  ]) {
    await choice.locator('#comic').selectOption(comic);
    await choice.locator(`#line[lang="${language}"][dir="${comic === 'ar' ? 'rtl' : 'ltr'}"]`).waitFor();
    assert.equal((await choice.locator('#line').innerText()).trim(), words);
    await choice.locator('#line').getByRole('button', { name: tap, exact: true }).click();
    assert.equal(await choice.locator('#meaning').innerText(), meaning);
    assert.ok(await choice.locator('#picture').evaluate((picture) => picture.decode().then(() => picture.naturalWidth > 0)));
  }
  step('the comic on the front page can be read in other languages');
  await choice.locator('details.languages summary').click();
  await choice.locator('details.languages a[hreflang="ar"]').click();
  await choice.waitForURL(`${site}/ar`);
  await choice.locator('a[href="/app"]').filter({ visible: true }).first().click();
  await choice.locator('html[lang="ar"][dir="rtl"]').waitFor({ state: 'attached' });
  step('the front page and the reader are in the language of the visitor, or in the one that they choose, also offline');
} catch (err) {
  console.error(serverLog.slice(-2000));
  throw err;
} finally {
  await browser.close();
  process.kill(-server.pid);
}
