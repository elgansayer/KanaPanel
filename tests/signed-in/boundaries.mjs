// Run with npm run test:signed-in boundaries.
import { closeComicFilters, openComicFilters, showFreeComics } from './freeComics.mjs';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { chromium } from 'playwright-core';
import gallery from '../../src/gallery.json' with { type: 'json' };

const PORT = 3067;
const site = `http://127.0.0.1:${PORT}`;
fs.mkdirSync('data/processed', { recursive: true });
fs.writeFileSync('data/processed/library.json', JSON.stringify({ default_series: '', series: [] }));
fs.writeFileSync('.env', 'GEMINI_API_KEY=server-test-key-000000000000\nGOOGLE_GEMINI_BASE_URL=http://127.0.0.1:9\n');
const server = spawn('npx', ['tsx', 'server.ts'], {
  env: { ...process.env, PORT: String(PORT), NODE_ENV: 'development', DISABLE_HMR: 'true', FIREBASE_AUTH_EMULATOR_HOST: '127.0.0.1:9099', VITE_FIREBASE_EMULATORS: 'true' },
  stdio: ['ignore', 'pipe', 'pipe'],
  detached: true,
});
let serverLog = '';
for (const stream of [server.stdout, server.stderr]) stream.on('data', (data) => (serverLog += data));
const browser = await chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome' });
const slug = 'free-rainy-day-cat-ja';
const browserErrors = [];
const line = (tab) => tab.locator(`[data-panel-id="${slug}_p3"]`).getByTestId('dialogue-text');

async function openChapter(storageState) {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    locale: 'en-GB',
    serviceWorkers: 'block',
    ...(storageState && { storageState }),
  });
  context.setDefaultTimeout(45_000);
  const tab = await context.newPage();
  tab.on('pageerror', (error) => browserErrors.push(error.message));
  tab.on('console', (message) => {
    if (message.type() === 'error') browserErrors.push(message.text());
  });
  await tab.goto(`${site}/app`);
  const gate = tab.getByTestId('gate-sign-in');
  const account = tab.getByTestId('account-btn');
  await gate.or(account).waitFor();
  if (await gate.isVisible()) await gate.click();
  await account.waitFor();
  const improve = tab.getByTestId('improve-no');
  if (await improve.isVisible()) await improve.click();
  await tab.goto(`${site}/app/library`);
  await showFreeComics(tab);
  await openComicFilters(tab);
  const languages = tab.getByTestId('comic-language-picker');
  if (await languages.locator('option[value="*"]').count()) await languages.selectOption('*');
  await languages.selectOption('ja');
  await tab.getByRole('searchbox', { name: 'Search comics by title, author or publisher' })
    .fill(gallery.find((comic) => comic.slug === slug).english);
  await closeComicFilters(tab);
  await tab.getByTestId(`gallery-card-${slug}`).getByRole('button').first().click();
  await tab.getByTestId('gallery-guide-read').click();
  await line(tab).waitFor();
  return tab;
}

const readerWords = (tab) => line(tab).locator('.reader-word-btn');
const editorWords = (tab) => tab.getByTestId('word-boundary-word');
async function editBoundaries(tab) {
  await readerWords(tab).first().click();
  await tab.getByTestId('word-boundary-editor').click();
  await editorWords(tab).first().waitFor();
}
const save = (tab) => tab.getByRole('group', { name: 'Fix word boundaries' }).getByRole('button', { name: 'Save', exact: true }).click();

try {
  for (let attempt = 0; attempt < 100; attempt++) {
    if (await fetch(site).then((response) => response.ok).catch(() => false)) break;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  const tab = await openChapter();
  assert.deepEqual(await readerWords(tab).allTextContents(), ['さむい', 'でしょう']);
  await editBoundaries(tab);
  assert.deepEqual(await editorWords(tab).allTextContents(), ['寒い', 'でしょう']);
  await editorWords(tab).first().click();
  await tab.getByRole('button', { name: 'Join with next word', exact: true }).click();
  assert.deepEqual(await editorWords(tab).allTextContents(), ['寒いでしょう']);
  await save(tab);
  await readerWords(tab).filter({ hasText: 'さむいでしょう' }).waitFor();

  const storage = await tab.context().storageState();
  for (const origin of storage.origins) {
    origin.localStorage = origin.localStorage.filter(({ name }) => !name.startsWith('kanapanel_boot_snapshot_v1'));
  }
  await tab.context().close();
  const reopened = await openChapter(storage);
  assert.deepEqual(await readerWords(reopened).allTextContents(), ['さむいでしょう']);
  console.log('ok - a joined word in a Japanese gallery comic survives a fresh browser context without a chapter cache');

  await editBoundaries(reopened);
  await editorWords(reopened).first().click();
  await reopened.getByTestId('word-boundary-split').selectOption('1');
  assert.deepEqual(await editorWords(reopened).allTextContents(), ['寒', 'いでしょう']);
  await save(reopened);
  assert.deepEqual(await readerWords(reopened).allTextContents(), ['寒', 'いでしょう']);

  await editBoundaries(reopened);
  await reopened.getByRole('button', { name: 'Use automatic word boundaries', exact: true }).click();
  await save(reopened);
  assert.deepEqual(await readerWords(reopened).allTextContents(), ['さむい', 'でしょう']);
  console.log('ok - a reader can split at a character boundary and return to automatic word boundaries');
} catch (error) {
  console.error(serverLog.slice(-3000), browserErrors.slice(-10));
  for (const context of browser.contexts()) {
    for (const tab of context.pages()) console.error(tab.url(), (await tab.locator('body').innerText()).slice(0, 500));
  }
  throw error;
} finally {
  await browser.close();
  process.kill(-server.pid);
}
