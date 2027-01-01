// Discovery, vocabulary and advanced filters work with real bundled comics and a private reader account.
import { showFreeComics } from './freeComics.mjs';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { chromium } from 'playwright-core';

const PORT = 3069;
const site = 'http://127.0.0.1:' + PORT;
fs.mkdirSync('data/processed', { recursive: true });
fs.writeFileSync('data/processed/library.json', JSON.stringify({ default_series: '', series: [] }));
fs.writeFileSync('.env', 'GEMINI_API_KEY=server-test-key-000000000000\nGOOGLE_GEMINI_BASE_URL=http://127.0.0.1:9\n');
const server = spawn('npx', ['tsx', 'server.ts'], {
  env: { ...process.env, PORT: String(PORT), NODE_ENV: 'development', DISABLE_HMR: 'true', FIREBASE_AUTH_EMULATOR_HOST: '127.0.0.1:9099', VITE_FIREBASE_EMULATORS: 'true' },
  stdio: ['ignore', 'pipe', 'pipe'],
  detached: true,
});
let serverLog = '';
for (const stream of [server.stdout, server.stderr]) stream.on('data', (data) => { serverLog += data; });
const browser = await chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome' });

async function openLibrary(tab) {
  await tab.goto(site + '/app/comics');
  const recommendations = tab.getByTestId('library-recommendations');
  await recommendations.waitFor({ state: 'attached' });
  assert.equal(await recommendations.isVisible(), false, 'discovery tools stay closed on the library');
  await tab.getByTestId('comic-filter-toggle').click();
  const messages = await tab.evaluate(() => fetch('/menus/' + document.documentElement.lang + '.json').then(response => response.json()));
  await tab.getByText(messages['Advanced search'], { exact: true }).press('Enter');
  await recommendations.waitFor();
  await tab.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
}

async function verify(language, dir) {
  const messages = JSON.parse(fs.readFileSync('public/menus/' + language + '.json', 'utf8'));
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block', locale: language });
  context.setDefaultTimeout(20_000);
  await context.addInitScript((code) => localStorage.setItem('test_reader', 'discovery-' + code), language);
  const tab = await context.newPage();
  await tab.goto(site + '/app');
  await tab.getByTestId('gate-sign-in').click();
  await tab.getByTestId('account-btn').waitFor();

  const setup = tab.getByTestId('setup-wizard');
  await setup.waitFor();
  const root = tab.locator('html');
  assert.equal(await root.getAttribute('data-density'), 'standard');
  assert.equal(await root.evaluate(el => el.style.getPropertyValue('--app-text-scale')), '', 'device text size has no app override');
  const defaultFontSize = await root.evaluate(el => parseFloat(getComputedStyle(el).fontSize));
  await setup.getByTestId('study-language').selectOption(language);
  await setup.getByTestId('setup-study-plan').locator('summary').click();
  await setup.getByTestId('study-level').selectOption('beginner');
  await setup.getByTestId('study-goal').selectOption('habit');
  await setup.getByTestId('study-minutes').fill('15');
  await setup.getByRole('button', { name: messages.Next, exact: true }).click();
  const density = setup.getByTestId('app-density');
  assert.equal(await density.inputValue(), 'standard');
  await setup.getByTestId('appearance-preset-easy-reading').click();
  assert.equal(await root.evaluate(el => el.style.getPropertyValue('--app-study-scale')), '1.5');
  await setup.getByTestId('appearance-preset-comfortable').click();
  assert.equal(await root.evaluate(el => el.style.getPropertyValue('--app-study-scale')), '');
  await density.selectOption('compact');
  const compactHeight = (await density.boundingBox()).height;
  assert.ok(compactHeight >= 48, 'compact controls keep a 48px touch target');
  await density.selectOption('large');
  assert.ok((await density.boundingBox()).height > compactHeight, 'large controls take up more space');
  await setup.getByTestId('app-text-scale').selectOption('200');
  assert.equal(await root.evaluate(el => parseFloat(getComputedStyle(el).fontSize)), defaultFontSize * 2);
  await setup.getByTestId('setup-theme').selectOption('light-hc');
  await setup.getByTestId('app-accent').selectOption('blue');
  assert.equal(await tab.locator('html').getAttribute('data-theme'), 'light-hc');
  assert.equal(await tab.locator('html').getAttribute('data-accent'), 'blue');
  assert.ok(await setup.evaluate(form => form.scrollWidth <= form.offsetWidth), 'setup fits at 200% text');
  await setup.getByTestId('app-text-scale').selectOption('100');
  assert.equal(await root.evaluate(el => el.style.getPropertyValue('--app-text-scale')), '');
  await setup.getByRole('button', { name: messages.Done, exact: true }).click();
  await setup.waitFor({ state: 'detached' });
  await tab.reload();
  await tab.waitForFunction(() => document.documentElement.dataset.accent === 'blue');
  assert.equal(await setup.count(), 0, 'finished setup does not reopen on reload');
  assert.equal(await root.getAttribute('data-density'), 'large', 'the selected density survives reload');
  await tab.getByRole('button', { name: messages.Options, exact: true }).click();
  await tab.getByTestId('options-display').click();
  await tab.getByTestId('app-density').selectOption('compact');
  const options = tab.getByTestId('options-window');
  const layout = options.getByTestId('appearance-details-layout');
  await layout.locator('summary').click();
  await layout.getByTestId('appearance-library-layout').selectOption('list');
  await tab.keyboard.press('Escape');
  await tab.keyboard.press('Escape');
  await tab.getByTestId('options-window').waitFor({ state: 'detached' });
  await tab.waitForFunction(() => !history.state?.over);
  console.log('ok - ' + language + ' setup, live preview, persistence and display options');

  await openLibrary(tab);
  assert.equal(await tab.locator('html').getAttribute('data-theme'), 'light-hc', 'setup theme survives reload and account hydration');
  assert.equal(await tab.locator('html').getAttribute('dir'), dir);

  const recommendations = tab.getByTestId('library-recommendations');
  await recommendations.getByText(messages['Recommended for you'], { exact: true }).press('Enter');
  await recommendations.getByRole('button').first().waitFor();
  const level = tab.getByTestId('library-reading-level');
  await level.getByText(messages['Reading level and next reads'], { exact: true }).press('Enter');
  await level.getByRole('button').first().waitFor();

  assert.equal(await tab.getByTestId('free-comics').count(), 0);
  await showFreeComics(tab);
  await tab.getByTestId('advanced-comic-difficulty').selectOption('beginner');
  const card = tab.getByTestId('gallery-card-free-hello-cat-' + language);
  await card.waitFor();
  assert.equal(await card.locator('..').getAttribute('data-layout'), 'list');
  assert.deepEqual(await tab.evaluate(() => {
    const id = localStorage.getItem('kanapanel.active_profile.v1');
    return JSON.parse(localStorage.getItem('kanapanel.study_plan.v1::' + id));
  }), { level: 'beginner', goal: 'habit', minutes: 15 });
  await tab.getByTestId('advanced-comic-format').selectOption('webtoon');
  await tab.getByText(messages['No comics found.'], { exact: true }).waitFor();
  await tab.getByRole('button', { name: messages['Remove tag {tag}'].replace('{tag}', messages.Webtoon) }).click();
  await card.getByRole('button').last().click();
  const details = tab.getByTestId('comic-details');
  await details.getByText(messages['Similar comics'], { exact: true }).press('Enter');
  await details.locator('ol').getByRole('button').first().waitFor();
  await tab.keyboard.press('Escape');
  await details.waitFor({ state: 'detached' });
  await card.getByRole('button').first().click();
  await tab.getByTestId('gallery-guide-read').click();
  const printed = JSON.parse(fs.readFileSync('public/gallery/free-hello-cat-' + language + '/chapter.json', 'utf8'))
    .panels.flatMap((panel) => panel.dialogues).find((line) => line.original_jp)?.original_jp;
  await tab.getByTestId('dialogue-text').filter({ hasText: printed }).first().waitFor();
  await tab.getByTestId('reader-quick-text').click();
  const quick = tab.getByTestId('options-window');
  await quick.getByTestId('appearance-studyScale').fill('175');
  assert.equal(await root.evaluate(el => el.style.getPropertyValue('--app-study-scale')), '1.75');
  assert.equal(await root.evaluate(el => el.style.getPropertyValue('--app-translation-scale')), '');
  await quick.getByTestId('reset-appearance-text').click();
  assert.equal(await root.evaluate(el => el.style.getPropertyValue('--app-study-scale')), '');
  await tab.keyboard.press('Escape');
  await quick.waitFor({ state: 'detached' });
  await tab.waitForFunction(() => !history.state?.over);
  await tab.setViewportSize({ width: 820, height: 460 });
  await tab.getByRole('navigation', { name: messages['Mobile navigation'], exact: true }).waitFor();
  assert.ok(await tab.getByTestId('account-btn').evaluate(el => {
    const rect = el.getBoundingClientRect();
    return rect.left >= 0 && rect.right <= innerWidth;
  }), 'the account menu stays reachable at 200% text in landscape');
  await tab.getByRole('button', { name: messages.Options, exact: true }).click();
  await options.getByTestId('options-display').click();
  assert.equal(await options.getByTestId('appearance-details-layout').getAttribute('open'), '');
  await options.getByTestId('appearance-desktop-sidebar').click();
  await options.getByTestId('appearance-tablet-split').click();
  await tab.keyboard.press('Escape');
  await tab.keyboard.press('Escape');
  await options.waitFor({ state: 'detached' });
  await tab.waitForFunction(() => !history.state?.over);
  const sidebar = tab.getByRole('complementary', { name: messages['Options beside the comic'] });
  await sidebar.waitFor();
  await tab.setViewportSize({ width: 1200, height: 800 });
  await sidebar.waitFor({ state: 'hidden' });
  await tab.setViewportSize({ width: 390, height: 844 });
  await tab.waitForFunction((code) => new Promise((resolve) => {
    const open = indexedDB.open('kanapanel-cache-v1');
    open.onerror = () => resolve(false);
    open.onsuccess = () => {
      const db = open.result;
      const request = db.transaction('chapters', 'readonly').objectStore('chapters').getAllKeys();
      request.onsuccess = () => {
        db.close();
        resolve(request.result.some((key) => String(key).includes('::free-hello-cat-' + code + '::')));
      };
      request.onerror = () => resolve(false);
    };
  }), language);
  await openLibrary(tab);

  const vocabulary = tab.getByTestId('library-vocabulary');
  const summary = vocabulary.getByText(messages['Vocabulary across comics'], { exact: true });
  await summary.press('Enter');
  const first = vocabulary.getByRole('listitem').first();
  const languagePicker = vocabulary.getByRole('combobox').first();
  await languagePicker.selectOption(language);
  await first.waitFor();
  const term = await first.locator('bdi').innerText();
  assert.equal(await first.locator('bdi').getAttribute('lang'), language);
  await first.getByRole('combobox').selectOption('learned');
  assert.equal(await first.getByRole('combobox').inputValue(), 'learned');
  assert.equal(await tab.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, language + ' fits at 200%');
  await openLibrary(tab);
  await summary.press('Enter');
  await languagePicker.selectOption(language);
  await vocabulary.getByRole('searchbox').fill(term);
  await vocabulary.getByRole('listitem').filter({ has: tab.getByText(term, { exact: true }) }).getByRole('combobox').locator('option:checked[value=learned]').waitFor({ state: 'attached' });
  await context.close();
  console.log('ok - ' + language + ' discovery, advanced filters, similar comics, private study marks and 200% layout');
}

try {
  for (let attempt = 0; ; attempt += 1) {
    if (await fetch(site + '/api/health').then((response) => response.ok, () => false)) break;
    assert.ok(attempt < 120, 'the test server did not start');
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  await verify('th', 'ltr');
  await verify('ar', 'rtl');
} catch (error) {
  console.error(serverLog.slice(-2000));
  for (const context of browser.contexts()) for (const tab of context.pages()) {
    const section = tab.getByTestId('library-vocabulary');
    if (await section.count()) console.error(tab.url(), await section.innerText());
  }
  throw error;
} finally {
  await browser.close();
  process.kill(-server.pid);
}
