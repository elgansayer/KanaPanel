// Error reports, usage counts and problem reports, with a pretend PostHog. Run with `npm run test:signed-in improve`.
import { showFreeComics } from './freeComics.mjs';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { chromium } from 'playwright-core';
import { enlargeText, fits } from './largeText.mjs';
import gallery from '../../src/gallery.json' with { type: 'json' };
import { ephemeralTestPort, startedTestServer } from './serverPort.mjs';

const PORT = await ephemeralTestPort();
const site = `http://127.0.0.1:${PORT}`;
const step = (text) => console.log(`ok - ${text}`);

fs.mkdirSync('data/processed', { recursive: true });
fs.writeFileSync('data/processed/library.json', JSON.stringify({ default_series: '', series: [] }));
fs.writeFileSync('.env', 'GEMINI_API_KEY=server-test-key-000000000000\nGOOGLE_GEMINI_BASE_URL=http://127.0.0.1:9\n');
const server = spawn('npx', ['tsx', 'server.ts'], {
  env: {
    ...process.env,
    PORT: String(PORT),
    NODE_ENV: 'development',
    DISABLE_HMR: 'true',
    FIREBASE_AUTH_EMULATOR_HOST: '127.0.0.1:9099',
    VITE_FIREBASE_EMULATORS: 'true',
    VITE_POSTHOG_KEY: 'phc_test',
  },
  stdio: ['ignore', 'pipe', 'pipe'],
  detached: true,
});
let serverLog = '';
for (const stream of [server.stdout, server.stderr]) stream.on('data', (d) => (serverLog += d));
const browser = await chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome' });

/** What a text of the reader, their account or their device would look like in a message. */
const PRIVATE = /example\.com|test-improve|Test Reader|secret|あ|lost.?hat|https?:|127\.0\.0\.1|\$session_id|\$device_id|\$screen|\$referr|\$current_url|\$pathname/i;

/** Opens KanaPanel as a new reader and collects every message to PostHog. */
async function open(name, { privacyControl = false } = {}) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, serviceWorkers: 'block', locale: 'en-GB' });
  context.setDefaultTimeout(20_000);
  await context.addInitScript(
    ([reader, says]) => {
      localStorage.setItem('test_reader', reader);
      if (says) Object.defineProperty(Navigator.prototype, 'globalPrivacyControl', { get: () => true });
    },
    [`improve-${name}`, privacyControl]
  );
  const state = { sent: [], requests: 0, broken: false };
  const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
  await context.route(/posthog\.com/, (route) => {
    const request = route.request();
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 200, headers });
    state.requests += 1;
    if (state.broken) return route.abort();
    const raw = request.postDataBuffer();
    const body = JSON.parse((raw[0] === 0x1f ? gunzipSync(raw) : raw).toString());
    state.sent.push(...(body.batch ?? [body]));
    return route.fulfill({ status: 200, headers, contentType: 'application/json', body: '{"status":1}' });
  });
  const tab = await context.newPage();
  await tab.goto(`${site}/app`);
  await tab.getByTestId('gate-sign-in').click({ timeout: 60_000 });
  await tab.getByTestId('account-btn').waitFor();
  return { context, tab, state };
}

const comics = async (tab, restart = false) => {
  if (restart) await tab.goto(`${site}/app/comics`);
  else if (new URL(tab.url()).pathname !== '/app/comics') await tab.getByRole('button', { name: 'My comics', exact: true }).last().click();
  await tab.getByTestId('open-upload-pipeline-btn').waitFor();
  const filter = tab.getByTestId('comic-filter-toggle');
  if (await filter.getAttribute('aria-expanded') === 'false') await filter.click();
};
const readFreeComic = async (tab) => {
  await comics(tab);
  const picker = tab.getByTestId('comic-language-picker');
  await picker.waitFor({ state: 'attached' });
  if (!(await picker.isVisible())) await tab.getByTestId('comic-filter-toggle').click();
  if (await picker.locator('option[value="*"]').count()) await picker.selectOption('*');
  await picker.selectOption('ja');
  const slug = 'free-lost-hat-ja';
  // Search includes the current comic even if it moved to Continue reading.
  await tab.getByRole('searchbox', { name: 'Search comics by title, author or publisher' })
    .fill(gallery.find((comic) => comic.slug === slug).english);
  await showFreeComics(tab);
  await tab.getByTestId(`gallery-card-${slug}`).getByRole('button').first().click();
  await tab.getByTestId('gallery-guide-read').click();
  await tab.getByTestId('dialogue-text').first().waitFor();
};
const openOptions = (tab) => tab.getByRole('button', { name: 'Options', exact: true }).first().click();
const inWindow = (tab, testId) => tab.getByRole('dialog').getByTestId(testId);
/** Errors that nothing catches, with texts that must not leave the device. */
const breakThings = (tab) =>
  tab.evaluate(() => {
    setTimeout(() => {
      throw new Error('secret.pdf of reader@example.com: あめだ');
    });
    setTimeout(() => {
      const nothing = undefined;
      nothing.panels;
    });
    void Promise.reject(Object.assign(new Error('secret'), { code: 'permission-denied' }));
  });
const until = async (what, check) => {
  for (let i = 0; !check(); i += 1) {
    assert.ok(i < 150, `did not happen: ${what}`);
    await new Promise((r) => setTimeout(r, 100));
  }
};
const focused = (tab) => tab.evaluate(() => document.activeElement.textContent);
const quiet = () => new Promise((r) => setTimeout(r, 12_000)); // Longer than PostHog waits before it sends

async function saysNo() {
  const { context, tab, state } = await open('no');
  const scripts = [];
  tab.on('request', (request) => scripts.push(request.url()));
  await comics(tab);
  const question = tab.getByTestId('improve-question');
  await question.waitFor();
  const [yes, no] = await Promise.all(['improve-yes', 'improve-no'].map((id) => tab.getByTestId(id).evaluate((el) => [getComputedStyle(el).backgroundColor, getComputedStyle(el).color, el.offsetHeight].join())));
  assert.equal(yes, no, 'Yes and No look the same');
  await enlargeText(tab);
  await fits(tab, 'improve-question');
  await readFreeComic(tab);
  await breakThings(tab);
  await quiet();
  assert.equal(state.requests, 0, 'nothing is sent before an answer');

  await comics(tab);
  await tab.getByTestId('improve-no').click();
  await question.waitFor({ state: 'detached' });
  assert.match(await focused(tab), /^Nothing will be sent/, 'a screen reader says what the answer did');
  await readFreeComic(tab);
  await breakThings(tab);
  await quiet();
  assert.equal(state.requests, 0, 'nothing is sent after No');
  assert.ok(!scripts.some((url) => /improveClient|posthog/.test(url)), 'the code that sends is not even loaded');
  await comics(tab, true);
  await tab.getByTestId('comic-filter-toggle').waitFor();
  await tab.getByTestId('comic-language').waitFor({ state: 'attached' });
  assert.equal(await question.count(), 0, 'KanaPanel does not ask again');
  await context.close();
  step('without a yes nothing is sent, and No is as easy as Yes');
}

async function saysYes() {
  const { context, tab, state } = await open('yes');
  await comics(tab);
  await tab.getByTestId('improve-yes').click();
  await until('the settings are counted', () => state.sent.some((e) => e.event === 'settings'));
  const settings = state.sent.find((e) => e.event === 'settings').properties;
  assert.deepEqual([settings.menu_language, settings.reader_language, settings.edition, settings.signed_in, settings.voice_maker], ['en', 'en', 'website', true, 'kanapanel']);
  await readFreeComic(tab);
  await tab.locator('.reader-word-btn').first().click();
  await tab.getByTestId('inspect-kana').waitFor();
  await tab.keyboard.press('Escape');
  await breakThings(tab);
  await until('the errors arrive', () => state.sent.filter((e) => e.event === '$exception').length === 3);
  await until('the comic is counted', () => state.sent.some((e) => e.event === 'comic opened'));
  assert.deepEqual(state.sent.filter((e) => e.event === 'comic opened').map(({ properties: p }) => [p.kind, p.comic_language]), [['free', 'ja']]);
  assert.ok(state.sent.some((e) => e.event === 'feature used' && e.properties.feature === 'word'));
  const errors = state.sent.filter((e) => e.event === '$exception').map((e) => e.properties);
  assert.deepEqual(errors.map((p) => p.$exception_list[0].value).sort(), ["Cannot read properties of undefined (reading 'panels')", 'unexpected', 'unexpected permission-denied']);
  assert.ok(errors.every((p) => p.version && p.browser === 'Chrome' && p.place === 'unexpected' && p.$exception_fingerprint));
  assert.equal(state.sent.filter((e) => e.event === 'settings').length, 1, 'the settings are counted once a week');
  for (const event of state.sent) assert.doesNotMatch(JSON.stringify(event), PRIVATE, `private: ${JSON.stringify(event)}`);
  const kept = await tab.evaluate(() => [...Object.keys(localStorage), ...Object.keys(sessionStorage), document.cookie].join());
  assert.doesNotMatch(kept, /ph_|posthog/i, 'PostHog keeps nothing on the device');
  step('after a yes, errors, settings and comics are told without anything private');

  // The answer can be taken back in the options, one by one
  await openOptions(tab);
  await inWindow(tab, 'options-improve').click();
  await enlargeText(tab);
  await fits(tab, 'improve-choices');
  for (const id of ['improve-errors', 'improve-usage']) {
    assert.equal(await inWindow(tab, id).getAttribute('aria-checked'), 'true');
    await inWindow(tab, id).click();
    assert.equal(await inWindow(tab, id).getAttribute('aria-checked'), 'false');
  }
  await tab.keyboard.press('Escape');
  await inWindow(tab, 'options-improve').waitFor();
  await tab.keyboard.press('Escape');
  await tab.getByRole('dialog').waitFor({ state: 'hidden' });
  await quiet();
  const before = state.requests;
  await readFreeComic(tab);
  await breakThings(tab);
  await quiet();
  assert.equal(state.requests, before, 'nothing is sent after the yes is taken back');
  await context.close();
  step('the yes can be taken back in the options');
}

async function changesMind() {
  const { context, tab, state } = await open('changed');
  await comics(tab);
  await tab.getByTestId('improve-yes').click();
  await breakThings(tab);
  await tab.waitForTimeout(1000);
  await openOptions(tab);
  await inWindow(tab, 'options-improve').click();
  await inWindow(tab, 'improve-usage').click();
  await inWindow(tab, 'improve-errors').click();
  assert.equal(state.requests, 0, 'this test is only of use while the first messages still wait');
  await quiet();
  await tab.goto('about:blank');
  await tab.waitForTimeout(1000);
  assert.equal(state.requests, 0, 'what was waiting is not sent');
  await context.close();
  step('what still waits is not sent after the yes is taken back');
}

async function reports() {
  const { context, tab, state } = await open('report', { privacyControl: true });
  await comics(tab);
  assert.equal(await tab.getByTestId('improve-question').count(), 0, 'a browser that says no to all is not asked');
  await breakThings(tab);
  await openOptions(tab);
  await inWindow(tab, 'report-problem-btn').click();
  await inWindow(tab, 'problem-form').waitFor();
  await enlargeText(tab);
  await fits(tab, 'report-problem');
  assert.equal(await inWindow(tab, 'problem-send').isDisabled(), true, 'an empty report cannot be sent');
  const shown = await inWindow(tab, 'problem-details').locator('li').allTextContents();
  assert.ok(shown.some((line) => /^Error: unexpected, TypeError/.test(line)), shown.join('\n'));
  assert.doesNotMatch(shown.join('\n'), /secret|example\.com|あ/);
  await inWindow(tab, 'problem-form').getByRole('textbox').fill('The picture stays black.');

  state.broken = true;
  await inWindow(tab, 'problem-send').click();
  await tab.getByRole('dialog').getByRole('alert').waitFor({ timeout: 40_000 });
  state.broken = false;
  await inWindow(tab, 'problem-send').click();
  await inWindow(tab, 'problem-sent').waitFor();
  assert.match(await focused(tab), /^Thank you/, 'a screen reader says that it was sent');
  assert.equal(state.sent.length, 1, 'the report arrives once');
  assert.deepEqual(state.sent[0].properties.details, shown, 'what is sent is what was shown');
  assert.equal(state.sent[0].properties.report, 'The picture stays black.');
  assert.deepEqual(Object.keys(state.sent[0].properties).filter((key) => !key.startsWith('$')).sort(), ['details', 'report']);
  step('a report tells what the reader wrote and the details they saw, also without a yes');

  await tab.keyboard.press('Escape');
  await inWindow(tab, 'report-problem-btn').click();
  await inWindow(tab, 'problem-form').getByRole('textbox').fill('No sound.');
  await inWindow(tab, 'problem-send-plain').click();
  await inWindow(tab, 'problem-sent').waitFor();
  assert.deepEqual([state.sent[1].properties.report, state.sent[1].properties.details], ['No sound.', []]);
  await context.close();
  step('the details can be left out');
}

let failed = false;
try {
  await startedTestServer(site, PORT, server, () => serverLog);
  // Background tabs can delay the telemetry timer or flush another scenario's queue.
  for (const scenario of [saysNo, saysYes, changesMind, reports]) {
    try {
      await scenario();
    } catch (err) {
      console.error(err);
      failed = true;
    } finally {
      await Promise.all(browser.contexts().map((context) => context.close()));
    }
  }
} catch (err) {
  console.error(err);
  failed = true;
} finally {
  if (failed) {
    console.error(serverLog.slice(-2500));
    for (const tab of browser.contexts().flatMap((context) => context.pages())) {
      const screen = await tab.locator('body').innerText({ timeout: 5_000 }).catch(() => '');
      console.error(tab.url(), screen.slice(0, 400));
    }
  }
  await browser.close();
  try {
    process.kill(-server.pid);
  } catch (error) {
    if (error.code !== 'ESRCH') throw error;
  }
}
if (failed) process.exit(1);
