// Runs the real store UI in Chrome with local storage and KanaPanel's own sample comic.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { strToU8, unzipSync, zipSync } from 'fflate';
import { sampleComicZip } from '../../mobile/store/sample-comic.mjs';

const local = 'http://127.0.0.1:3085';
const browser = await chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome' });
const server = spawn('npm', ['exec', '--', 'vite', '--mode', 'mobile', '--host', '127.0.0.1', '--port', '3085', '--strictPort', '--bypass-lock'], {
  stdio: ['ignore', 'pipe', 'pipe'],
  detached: true,
});
let log = '';
for (const stream of [server.stdout, server.stderr]) stream.on('data', (chunk) => { log = (log + chunk).slice(-4000); });
const step = (message) => console.log(`ok - ${message}`);
const shots = process.env.SCREENSHOTS;
if (shots) fs.mkdirSync(shots, { recursive: true });
const screenshot = (page, name) => shots && page.screenshot({ path: path.join(shots, `${name}.png`), fullPage: true });
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const archive = await sampleComicZip();
const archiveFiles = unzipSync(archive);
const picture = Object.values(archiveFiles).find((file, index) => /\.webp$/.test(Object.keys(archiveFiles)[index]));
const file = (name, type, contents) => ({ name, mimeType: type, buffer: Buffer.from(contents) });
const pdf = file('Rainy Season.pdf', 'application/pdf', await readFile('examples/rainy-day-cat.pdf'));
const processed = file('Cat on a rainy day.kanapanel.zip', 'application/zip', archive);
const cbz = file('سلسلة المطر v02.cbz', 'application/zip', zipSync({
  '001.webp': picture,
  '002.webp': picture,
  'ComicInfo.xml': strToU8('<ComicInfo><Title>رحلة المطر</Title><Series>سلسلة المطر</Series><Writer>ليلى</Writer><Volume>2</Volume><LanguageISO>ar</LanguageISO><PageCount>2</PageCount><Manga>YesAndRightToLeft</Manga></ComicInfo>'),
}));
const epub = file('ฝน.epub', 'application/epub+zip', zipSync({
  'META-INF/container.xml': strToU8('<container><rootfiles><rootfile full-path="OPS/pack.opf"/></rootfiles></container>'),
  'OPS/pack.opf': strToU8('<package><metadata><dc:title>ฝนที่บ้าน</dc:title><dc:language>th</dc:language></metadata><manifest><item id="cover" href="001.webp" media-type="image/webp"/></manifest><spine><itemref idref="cover"/></spine></package>'),
  'OPS/001.webp': picture,
}));
const loose = file('The last cloud 001.webp', 'image/webp', picture);
const broken = file('damaged.kanapanel.zip', 'application/zip', 'broken archive');

const context = await browser.newContext({ locale: 'en', viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
context.setDefaultTimeout(15000);
const page = await context.newPage();
const privateRequests = [];
page.on('request', (request) => {
  if (/\/api\/(?:upload\/cloud-ocr|identify-cover)|wikidata\.org/.test(request.url())) privateRequests.push(request.url());
});
const dialog = page.getByRole('dialog', { name: 'Add a comic' });
const picker = dialog.getByLabel('Choose comic files', { exact: true });
async function open() {
  const initial = page.getByTestId('empty-add-comic');
  const add = page.getByRole('button', { name: /^Add (a )?comic/, exact: false }).filter({ visible: true }).first();
  if (await initial.isVisible()) await initial.click();
  else await add.click();
  await dialog.waitFor();
}
const preview = dialog.getByRole('region', { name: 'Comic import preview' });

try {
  for (let n = 0; ; n += 1) {
    if (await fetch(local).then((response) => response.ok, () => false)) break;
    assert.ok(n < 60 && server.exitCode === null, log);
    await wait(500);
  }
  await page.goto(local);
  await page.getByRole('button', { name: 'My comics', exact: true }).filter({ visible: true }).first().click();
  await open();
  assert.equal(await dialog.getByRole('button', { name: 'Choose comic files', exact: true }).count(), 1);
  await picker.setInputFiles(broken);
  await dialog.getByRole('alert').filter({ hasText: /readable .zip file/ }).waitFor();
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'detached' });
  step('malformed archives expose an accessible error');

  await open();
  await picker.setInputFiles([pdf, cbz, epub, processed, loose]);
  await dialog.getByText('ฝนที่บ้าน', { exact: true }).first().waitFor();
  await dialog.getByText('The last cloud 001', { exact: false }).first().waitFor();
  await dialog.getByRole('button', { name: 'رحلة المطر', exact: true }).click();
  await preview.getByRole('heading', { name: 'رحلة المطر' }).waitFor();
  await preview.locator('dd').filter({ hasText: /^Right to left$/ }).waitFor();
  await preview.getByAltText('Comic cover').waitFor();
  assert.ok(await preview.getByAltText('Comic cover').evaluate((image) => image.decode().then(() => image.naturalWidth > 0)));
  await preview.getByText('Edit details', { exact: true }).click();
  await preview.getByLabel('Reading direction').selectOption('vertical');
  await preview.locator('dd').filter({ hasText: /^Vertical scrolling$/ }).waitFor();
  await preview.getByText('Edit details', { exact: true }).click();
  await screenshot(page, 'import-preview');
  step('a batch shows embedded covers and Arabic/Thai metadata with a direction override');

  await dialog.getByRole('button', { name: 'The Cat on a Rainy Day', exact: true }).first().click();
  await preview.getByText('Edit details', { exact: true }).click();
  await preview.getByLabel('Title', { exact: true }).fill('Rainy Season');
  await preview.getByText('Edit details', { exact: true }).click();
  const plain = dialog.getByRole('radio', { name: /^Show the pages/ });
  await plain.waitFor();
  assert.equal(await plain.isChecked(), true);
  await dialog.getByRole('radio', { name: 'Read with AI', exact: true }).check();
  assert.ok(await dialog.getByRole('button', { name: 'Add comic', exact: true }).isDisabled());
  await plain.check();
  assert.deepEqual(privateRequests, [], 'selecting an AI option never sends a file');
  step('PDFs default to local reading and AI controls send no data without approval');

  // Isolate the page from services after the review, but keep developer modules available.
  await context.route((url) => url.origin !== local, (route) => route.abort());
  if (await dialog.getByTestId('import-save-selected').isDisabled()) console.log(await dialog.innerText());
  await dialog.getByTestId('import-save-selected').click();
  await dialog.getByText('Import finished. Added 5, skipped 0, failed 0.').waitFor({ timeout: 60000 });
  await screenshot(page, 'import-finished');
  assert.deepEqual(privateRequests, []);
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'detached' });
  await page.getByTestId('comic-filter-toggle').click().catch(() => {});
  const filter = page.getByTestId('comic-language-picker');
  if (await filter.isVisible()) await filter.selectOption('*');
  await page.getByText('رحلة المطر', { exact: true }).first().waitFor();
  await page.getByText('ฝนที่บ้าน', { exact: true }).first().waitFor();
  await page.getByText('Rainy Season', { exact: true }).first().waitFor();
  step('PDF, CBZ, EPUB, processed ZIP and loose pages are saved without external services');

  await open();
  await picker.setInputFiles(cbz);
  await preview.getByText('This file is already in your library.').waitFor();
  await preview.getByRole('button', { name: 'Skip', exact: true }).click();
  await dialog.getByText('Import finished. Added 0, skipped 1, failed 0.').waitFor();
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'detached' });
  step('exact duplicates are detected and can be skipped');

  await open();
  await picker.setInputFiles([pdf, processed]);
  await dialog.getByRole('button', { name: 'Cancel remaining imports' }).click();
  await dialog.getByText('Import finished. Added 0, skipped 2, failed 0.').waitFor();
  assert.deepEqual(privateRequests, []);
  step('cancelling pending imports keeps previously saved comics and makes no AI or catalogue requests');
} catch (error) {
  if (shots) await screenshot(page, 'import-test-failure');
  console.error(log);
  throw error;
} finally {
  await browser.close();
  try { process.kill(-server.pid); } catch (error) {
    if (error.code !== 'ESRCH') throw error;
  }
}
