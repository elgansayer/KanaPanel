// Runs the real store UI in Chrome with local storage and KanaPanel's own sample comic.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { strToU8, unzipSync, zipSync } from 'fflate';
import sharp from 'sharp';
import { sampleComicZip } from '../../mobile/store/sample-comic.mjs';
import { exerciseImportAcceptance } from './acceptance.mjs';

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
const screenshot = async (page, name) => shots && page.screenshot({ path: path.join(shots, `${name}.png`) });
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
const alternatePicture = await sharp(picture).modulate({ brightness: 1.08 }).webp().toBuffer();
const replacement = file('سلسلة المطر v02.cbz', 'application/zip', zipSync({
  '001.webp': alternatePicture,
  '002.webp': picture,
  'ComicInfo.xml': unzipSync(cbz.buffer)['ComicInfo.xml'],
}));
const epub = file('ฝน.epub', 'application/epub+zip', zipSync({
  'META-INF/container.xml': strToU8('<container><rootfiles><rootfile full-path="OPS/pack.opf"/></rootfiles></container>'),
  'OPS/pack.opf': strToU8('<package><metadata><dc:title>ฝนที่บ้าน</dc:title><dc:language>th</dc:language></metadata><manifest><item id="cover" href="001.webp" media-type="image/webp"/></manifest><spine><itemref idref="cover"/></spine></package>'),
  'OPS/001.webp': picture,
}));
const zipped = file('First rain.zip', 'application/zip', zipSync({ 'page_01.webp': picture }));
const mokuro = file('October rain.mokuro', 'application/octet-stream', JSON.stringify({
  title: 'October rain', pages: [{ img_path: 'October rain 001.webp', img_width: 600, img_height: 800, blocks: [] }],
}));
const mokuroPage = file('October rain 001.webp', 'image/webp', picture);
const loose = file('The last cloud 001.webp', 'image/webp', picture);
const broken = file('damaged.kanapanel.zip', 'application/zip', 'broken archive');

const context = await browser.newContext({ locale: 'en', viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
context.setDefaultTimeout(15000);
const page = await context.newPage();
// The mobile development build omits the public directory. These bundled assets
// are otherwise copied in during the mobile build.
await page.route(`${local}/gallery/**`, (route) => {
  const relative = new URL(route.request().url()).pathname;
  const galleryFile = path.join(process.cwd(), 'public', relative);
  return fs.existsSync(galleryFile) ? route.fulfill({ path: galleryFile }) : route.fulfill({ status: 404 });
});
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
  await page.goto(local, { timeout: 60000 });
  await page.getByRole('button', { name: 'My comics', exact: true }).filter({ visible: true }).first().click();
  await open();
  assert.equal(await dialog.getByRole('button', { name: 'Choose comic files', exact: true }).count(), 1);
  await picker.setInputFiles(broken);
  await dialog.getByRole('alert').filter({ hasText: /readable .zip file/ }).waitFor();
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'detached' });
  const linkedComic = 'https://comics.example/a-reading-day.cbz';
  const linkedPage = await sharp(picture).flip().webp().toBuffer();
  await page.route(linkedComic, (route) => route.fulfill({
    contentType: 'application/zip', headers: { 'Access-Control-Allow-Origin': '*' },
    body: Buffer.from(zipSync({ 'page_001.webp': linkedPage })),
  }));
  await open();
  await dialog.getByText('Unfinished imports are ready for review.').waitFor();
  await dialog.getByText('Add from a link').click();
  await dialog.locator('input[type=url]').fill(linkedComic);
  await dialog.getByRole('button', { name: 'Read this link' }).click();
  await dialog.getByText('1 chapter found').waitFor();
  await dialog.getByRole('button', { name: 'Add comic', exact: true }).click();
  await dialog.waitFor({ state: 'detached' });
  await page.getByTestId('open-chapters-btn').waitFor();
  await page.getByRole('button', { name: 'My comics', exact: true }).filter({ visible: true }).first().click();
  await open();
  await dialog.getByRole('alert').filter({ hasText: /readable .zip file/ }).waitFor();
  await dialog.getByRole('button', { name: 'Skip', exact: true }).click();
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'detached' });
  step('a direct link opens the single ready comic and keeps a failed draft with its accessible error');

  await open();
  await picker.setInputFiles([pdf, cbz, epub, processed, loose, zipped]);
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
  await preview.scrollIntoViewIfNeeded();
  await screenshot(page, 'import-preview');
  const add = dialog.getByRole('button', { name: 'Add comic', exact: true });
  async function footerFits() {
    const bounds = await add.boundingBox();
    const viewport = page.viewportSize();
    assert.ok(bounds && bounds.x >= 0 && bounds.x + bounds.width <= viewport.width);
    assert.ok(bounds.y >= 0 && bounds.y + bounds.height <= viewport.height);
    assert.equal(await add.evaluate((button) => {
      const box = button.getBoundingClientRect();
      return button.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
    }), true, 'the button is unobstructed even while the sheet body scrolls');
  }
  await footerFits();
  await page.evaluate(() => {
    document.documentElement.style.fontSize = '32px';
    document.documentElement.dir = 'rtl';
  });
  await footerFits();
  await screenshot(page, 'import-rtl-200');
  await page.evaluate(() => {
    document.documentElement.style.fontSize = '';
    document.documentElement.dir = 'ltr';
  });
  step('Arabic and Thai metadata, direction override and a reachable footer at 200% RTL text');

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
  await dialog.getByRole('button', { name: 'رحلة المطر', exact: true }).click();
  await preview.getByText('Edit details', { exact: true }).click();
  await dialog.locator('[data-testid="import-save-selected"]:enabled').waitFor();
  await preview.getByText('More comic details', { exact: true }).click();
  await preview.getByRole('textbox', { name: 'Publication date', exact: true }).fill('2025-02-29');
  await preview.getByRole('textbox', { name: 'Publication date', exact: true }).press('Tab');
  assert.equal(await dialog.getByRole('button', { name: 'Add comic', exact: true }).isDisabled(), true);
  assert.equal(await dialog.getByTestId('import-save-selected').isDisabled(), true);
  await dialog.getByRole('button', { name: 'ฝนที่บ้าน', exact: true }).click();
  assert.equal(await dialog.getByTestId('import-save-selected').isDisabled(), true, 'another active row does not bypass validation');
  await dialog.getByRole('button', { name: 'رحلة المطر', exact: true }).click();
  await preview.getByText('Edit details', { exact: true }).click();
  await preview.getByText('More comic details', { exact: true }).click();
  const importDate = preview.getByRole('textbox', { name: 'Publication date', exact: true });
  assert.equal(await importDate.inputValue(), '2025-02-29', 'switching rows retains publication text for correction');
  await importDate.fill('2025-02');
  await importDate.press('Tab');
  await dialog.locator('[data-testid="import-save-selected"]:enabled').waitFor();
  await preview.getByText('Edit details', { exact: true }).click();
  assert.deepEqual(privateRequests, [], 'selecting an AI option never sends a file');
  step('PDFs default to local reading and AI controls send no data without approval');

  // Isolate the page from services after the review, but keep developer modules available.
  await context.route((url) => url.origin !== local, (route) => route.abort());
  if (await dialog.getByTestId('import-save-selected').isDisabled()) console.log(await dialog.innerText());
  await dialog.getByRole('region', { name: 'Import queue' }).getByRole('heading').scrollIntoViewIfNeeded();
  await screenshot(page, 'import-queue');
  await dialog.getByTestId('import-save-selected').click();
  await dialog.getByText('Import finished. Added 6, skipped 0, failed 0.').waitFor({ timeout: 60000 });
  await dialog.getByText('Import finished. Added 6, skipped 0, failed 0.').scrollIntoViewIfNeeded();
  await screenshot(page, 'import-finished');
  assert.deepEqual(privateRequests, []);
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'detached' });
  await page.getByTestId('comic-filter-toggle').click();
  await page.getByTestId('comic-filter-sheet').waitFor();
  const filter = page.getByTestId('comic-language-picker');
  if (await filter.isVisible()) await filter.selectOption('*');
  await page.getByTestId('comic-filter-done').click();
  await page.getByTestId('comic-filter-sheet').waitFor({ state: 'detached' });
  await page.getByText('رحلة المطر', { exact: true }).first().waitFor();
  await page.getByText('ฝนที่บ้าน', { exact: true }).first().waitFor();
  await page.getByText('Rainy Season', { exact: true }).first().waitFor();
  step('PDF, CBZ, EPUB, image ZIP, processed ZIP and loose pages are saved without external services');

  const filterToggle = page.getByTestId('comic-filter-toggle');
  const filterSheet = page.getByTestId('comic-filter-sheet');
  assert.equal(await filter.isVisible(), false, 'filters stay closed until requested');
  await filterToggle.click();
  await filterSheet.waitFor();
  const titleSearch = page.getByRole('searchbox', { name: 'Search comics by title, author or publisher' });
  const clearSearch = page.getByTestId('clear-comic-search');
  assert.equal(await clearSearch.count(), 0, 'an empty search does not show Clear');
  await titleSearch.fill('Rainy Season');
  await page.getByTestId('comic-filter-done').click();
  await filterSheet.waitFor({ state: 'detached' });
  await page.getByText('Rainy Season', { exact: true }).first().waitFor();
  await page.getByText('ฝนที่บ้าน', { exact: true }).first().waitFor({ state: 'detached' });
  await filterToggle.click();
  await filterSheet.waitFor();
  assert.equal(await clearSearch.evaluate((button) => button.parentElement.querySelector('input[type=search]') !== null), true);
  await clearSearch.press('Enter');
  assert.equal(await titleSearch.inputValue(), '');
  assert.equal(await titleSearch.evaluate((element) => element === document.activeElement), true);
  await page.getByTestId('comic-filter-done').click();
  await filterSheet.waitFor({ state: 'detached' });
  await page.getByText('ฝนที่บ้าน', { exact: true }).first().waitFor();
  step('the compact library search clears inside the field and restores keyboard focus');

  await open();
  await picker.setInputFiles(cbz);
  await preview.getByText('This file is already in your library.').waitFor();
  await preview.getByRole('button', { name: 'Skip', exact: true }).click();
  await dialog.getByText('Import finished. Added 0, skipped 1, failed 0.').waitFor();
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'detached' });
  step('exact duplicates are detected and can be skipped');

  await open();
  await picker.setInputFiles(replacement);
  await preview.getByText('Possible duplicate', { exact: true }).waitFor();
  await preview.getByRole('checkbox', { name: 'Replace comic and keep the earlier version' }).check();
  await dialog.getByRole('button', { name: 'Add comic', exact: true }).click();
  await dialog.getByRole('button', { name: 'Undo replacement' }).click();
  await dialog.getByText('Restored previous pages', { exact: true }).waitFor();
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'detached' });
  await page.getByText('رحلة المطر', { exact: true }).filter({ visible: true }).first().click();
  await page.getByTestId('open-chapters-btn').waitFor();
  await page.locator('main img').filter({ visible: true }).first().waitFor();
  await page.waitForFunction(() => Array.from(document.querySelectorAll('main img')).some((img) => img.naturalWidth > 0));
  await page.getByRole('button', { name: 'My comics', exact: true }).filter({ visible: true }).first().click();
  await page.getByText('رحلة المطر', { exact: true }).filter({ visible: true }).first().waitFor();
  step('confirmed replacement can be undone and the earlier edition still has usable reader images');

  await open();
  await picker.setInputFiles([mokuro, mokuroPage]);
  await preview.getByRole('heading', { name: 'October rain' }).waitFor();
  await dialog.getByRole('button', { name: 'Add comic', exact: true }).click();
  await dialog.waitFor({ state: 'detached' });
  await page.getByTestId('open-chapters-btn').waitFor();
  await page.getByRole('button', { name: 'My comics', exact: true }).filter({ visible: true }).first().click();
  step('Mokuro and its matching page image remain readable locally');

  await open();
  await page.evaluate(() => {
    const digest = crypto.subtle.digest.bind(crypto.subtle);
    crypto.subtle.digest = async (...args) => {
      await new Promise((resolve) => setTimeout(resolve, 1200));
      return digest(...args);
    };
  });
  await picker.setInputFiles([pdf, processed]);
  const pause = dialog.getByRole('button', { name: 'Pause', exact: true });
  await pause.click();
  await dialog.getByRole('button', { name: 'Resume', exact: true }).click();
  await dialog.getByRole('button', { name: 'Cancel remaining imports' }).click();
  await dialog.getByText('Import finished. Added 0, skipped 2, failed 0.').waitFor();
  assert.deepEqual(privateRequests, []);
  step('cancelling pending imports keeps previously saved comics and makes no AI or catalogue requests');
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'detached' });
  await open();
  const draftPage = await sharp(picture).rotate(180).webp().toBuffer();
  await picker.setInputFiles(file('Restorable pages 001.webp', 'image/webp', draftPage));
  await preview.getByText('Edit details', { exact: true }).click();
  await preview.getByLabel('Title', { exact: true }).fill('Saved draft title');
  await preview.getByText('More comic details', { exact: true }).click();
  const draftYear = preview.getByRole('textbox', { name: 'Publication year', exact: true });
  await draftYear.fill('9999');
  await draftYear.press('Tab');
  assert.equal(await dialog.getByRole('button', { name: 'Add comic', exact: true }).isDisabled(), true);
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'detached' });
  await page.reload();
  await page.getByRole('button', { name: 'My comics', exact: true }).filter({ visible: true }).first().click();
  await open();
  await dialog.getByText('Unfinished imports are ready for review.').waitFor();
  await preview.getByRole('heading', { name: 'Saved draft title' }).waitFor();
  assert.deepEqual(privateRequests, [], 'reopening the queue kept local pages and sent no provider or AI request');
  assert.equal(await dialog.getByRole('button', { name: 'Add comic', exact: true }).isDisabled(), true);
  await preview.getByText('Edit details', { exact: true }).click();
  await preview.getByText('More comic details', { exact: true }).click();
  assert.equal(await draftYear.inputValue(), '9999', 'the restored draft retains invalid publication text');
  await draftYear.fill('2025');
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'detached' });
  await open();
  await preview.getByRole('heading', { name: 'Saved draft title' }).waitFor();
  await dialog.getByRole('button', { name: 'Add comic', exact: true }).click();
  await dialog.waitFor({ state: 'detached' });
  await page.getByTestId('open-chapters-btn').waitFor();
  await page.waitForFunction(() => Array.from(document.querySelectorAll('main img')).some((image) => image.naturalWidth > 0));
  const savedDraft = await page.evaluate(async () => {
    const { findDeviceComics } = await import('/src/native/comicStore.ts');
    const { GUEST_PROFILE_ID } = await import('/src/utils/profileStorage.ts');
    const { series } = await findDeviceComics(GUEST_PROFILE_ID);
    return series.find((entry) => entry.english_title === 'Saved draft title');
  });
  assert.equal(savedDraft?.identification?.metadata.publicationYear, 2025, 'a correction survives closing before blur');
  await page.getByRole('button', { name: 'My comics', exact: true }).filter({ visible: true }).first().click();
  await page.getByTestId('comic-filter-toggle').click();
  await page.getByTestId('comic-filter-sheet').waitFor();
  if (await filter.isVisible()) await filter.selectOption('*');
  await page.getByTestId('comic-filter-done').click();
  await page.getByTestId('comic-filter-sheet').waitFor({ state: 'detached' });
  await page.getByTestId(`comic-more-${savedDraft.series_slug}`).click();
  await page.getByTestId('edit-comic-btn').click();
  const editor = page.getByTestId('edit-comic');
  await editor.getByText('Advanced options', { exact: true }).click();
  await editor.getByText('More comic details', { exact: true }).click();
  const editedDate = editor.getByRole('textbox', { name: 'Publication date', exact: true });
  const saveDetails = editor.getByRole('button', { name: 'Save', exact: true });
  await editedDate.fill('2023-02-29');
  await editedDate.press('Tab');
  assert.equal(await saveDetails.isDisabled(), true, 'library editing cannot submit an impossible date');
  await editor.getByText('More comic details', { exact: true }).click();
  assert.equal(await saveDetails.isDisabled(), true, 'collapsing details cannot bypass library validation');
  await editor.getByText('More comic details', { exact: true }).click();
  assert.equal(await editedDate.inputValue(), '2023-02-29');
  await editedDate.fill('2023-02');
  await editedDate.press('Enter');
  await editor.waitFor({ state: 'detached' });
  const publication = await page.evaluate(async () => {
    const { findDeviceComics } = await import('/src/native/comicStore.ts');
    const { GUEST_PROFILE_ID } = await import('/src/utils/profileStorage.ts');
    const { series } = await findDeviceComics(GUEST_PROFILE_ID);
    return series.find((entry) => entry.english_title === 'Saved draft title')?.identification?.metadata;
  });
  assert.equal(publication?.publicationYear, 2025);
  assert.equal(publication?.publicationDate, '2023-02', 'saving from the library preserves year-and-month precision');
  const details = page.getByTestId('comic-details');
  if (await details.isVisible()) {
    await page.keyboard.press('Escape');
    await details.waitFor({ state: 'detached' });
  }
  await open();
  const chooser = dialog.getByRole('button', { name: 'Choose comic files', exact: true });
  await chooser.and(dialog.locator(':enabled')).waitFor();
  assert.equal(await dialog.getByText('Unfinished imports are ready for review.').count(), 0, 'successfully opened comics leave no interrupted draft');
  step('reopening the queue preserves the pages and manual edits without restarting the import');

  const groupedComic = file('Collected Days volume 2.cbz', 'application/zip', zipSync({
    'Collected Days volume 2/chapter 1/page_001.webp': picture,
    'Collected Days volume 2/chapter 2/page_001.webp': alternatePicture,
  }));
  await picker.setInputFiles(groupedComic);
  await dialog.getByRole('button', { name: 'Add comic', exact: true }).click();
  await dialog.waitFor({ state: 'detached' });
  await page.getByTestId('open-chapters-btn').waitFor();
  const chapterIds = await page.evaluate(async () => {
    const { findDeviceComics } = await import('/src/native/comicStore.ts');
    const { GUEST_PROFILE_ID } = await import('/src/utils/profileStorage.ts');
    const { series, manifests } = await findDeviceComics(GUEST_PROFILE_ID);
    const saved = series.find((entry) => entry.english_title.startsWith('Collected Days'));
    return manifests.get(saved?.series_slug)?.chapters.map(({ chapter_id }) => chapter_id);
  });
  assert.deepEqual(chapterIds, ['chapter_0001_v0002', 'chapter_0002_v0002']);
  step('a comic archive with named volumes and chapters opens with both original chapter identities');

  const storage = await page.evaluate(async () => {
    const { createImportDraftStore, clearImportDrafts, DRAFT_LIFETIME, MAX_DRAFT_BYTES } = await import('/src/utils/importDrafts.ts');
    const owner = createImportDraftStore('draft-test-a');
    const other = createImportDraftStore('draft-test-b');
    const page = new File(['page bytes'], 'page_001.webp', { type: 'image/webp' });
    Object.defineProperty(page, 'webkitRelativePath', { value: 'Collected/Chapter 2/page_001.webp' });
    const draft = {
      id: 1, name: 'Chapter 2', kind: 'pages', uploadSlug: 'import-test-draft',
      operationToken: 'b'.repeat(32), state: 'ready', ai: false, selected: true,
    };
    await owner.load();
    await owner.save(draft, [page]);
    const peerCount = (await other.load()).length;
    const restored = (await owner.load())[0].files[0];
    const relativePath = restored.webkitRelativePath;
    const sourceText = await restored.text();
    const originalClock = Date.now;
    Date.now = () => originalClock() + DRAFT_LIFETIME + 1000;
    let expired;
    try { expired = (await owner.load()).length; } finally { Date.now = originalClock; }
    await owner.save(draft, [page]);
    await clearImportDrafts('draft-test-a');
    const oldOwnerCanWrite = await owner.save(draft, [page]);
    const afterClearCount = (await createImportDraftStore('draft-test-a').load()).length;
    const largePage = new File(['page bytes'], 'large.webp', { type: 'image/webp' });
    Object.defineProperty(largePage, 'size', { value: MAX_DRAFT_BYTES + 1 });
    const overflow = createImportDraftStore('draft-test-overflow');
    const paid = { ...draft, ai: true, state: 'saving', attempted: ['ai'] };
    const allFilesKept = await overflow.save(paid, [largePage]);
    const partial = (await overflow.load())[0];
    return { peerCount, relativePath, sourceText, expired, oldOwnerCanWrite, afterClearCount,
      allFilesKept, overflowFiles: partial.files.length, overflowAttempt: partial.draft.attempted };
  });
  assert.deepEqual(storage, {
    peerCount: 0, relativePath: 'Collected/Chapter 2/page_001.webp', sourceText: 'page bytes',
    expired: 0, oldOwnerCanWrite: false, afterClearCount: 0,
    allFilesKept: false, overflowFiles: 0, overflowAttempt: ['ai'],
  });
  step('queue storage preserves paths and receipts, enforces its file limit and expiry, and rejects stale writes after cleanup');

  for (const [language, direction] of [['ar', 'rtl'], ['th', 'ltr']]) {
    const localized = await context.newPage();
    const menuFile = `public/menus/${language}.json`;
    const messages = JSON.parse(await readFile(menuFile, 'utf8'));
    await localized.route(`${local}/menus/${language}.json`, (route) => route.fulfill({ path: menuFile }));
    await localized.goto(local);
    await localized.getByRole('button', { name: 'My comics', exact: true }).filter({ visible: true }).first().waitFor();
    await localized.evaluate(async (language) => {
      const { showImportAccessibility } = await import('/tests/import/accessibility-fixture.tsx');
      await showImportAccessibility(language);
    }, language);
    const fixture = localized.getByTestId('import-accessibility');
    assert.deepEqual(await localized.evaluate(() => [document.documentElement.lang, document.documentElement.dir,
      getComputedStyle(document.documentElement).fontSize]), [language, direction, '32px']);
    await fixture.getByRole('progressbar', { name: messages['Overall import progress'], exact: true }).waitFor();
    for (const index of [1, 2]) {
      const rowProgress = fixture.getByRole('progressbar', { name: `${messages['Comic import progress']} رحلة المطر ${index}`, exact: true });
      await rowProgress.waitFor();
      assert.equal(await rowProgress.getAttribute('value'), String(index));
    }
    await fixture.locator('summary').filter({ hasText: messages['More comic details'] }).press('Enter');
    const year = fixture.getByRole('textbox', { name: messages['Publication year'], exact: true });
    const date = fixture.getByRole('textbox', { name: messages['Publication date'], exact: true });
    async function typeAndLeave(field, text) {
      await field.press('Control+A');
      await field.pressSequentially(text);
      await field.press('Tab');
    }
    for (const [field, value, stored, before, correct, after] of [
      [year, '2300', 'data-year', '2024', '2025', '2025'],
      [date, '2025-02-29', 'data-date', '2024-02', '2025-03', '2025-03'],
    ]) {
      await typeAndLeave(field, value);
      await fixture.getByRole('alert').getByText(messages['Invalid edition details'], { exact: true }).waitFor();
      assert.equal(await field.inputValue(), value, 'invalid text remains available for keyboard correction');
      assert.equal(await field.getAttribute('aria-invalid'), 'true');
      assert.equal(await field.evaluate((input) => input.validity.valid), false);
      assert.equal(await field.evaluate((input) => input.getAttribute('aria-describedby').split(' ')
        .some((id) => document.getElementById(id)?.getAttribute('role') === 'alert')), true);
      assert.equal(await fixture.getAttribute(stored), before, 'invalid text does not overwrite saved metadata');
      await typeAndLeave(field, correct);
      await fixture.getByRole('alert').waitFor({ state: 'detached' });
      assert.equal(await fixture.getAttribute(stored), after);
    }
    for (const dateValue of ['2024', '2024-02-29']) {
      await typeAndLeave(date, dateValue);
      assert.equal(await fixture.getAttribute('data-date'), dateValue, 'valid date precision is preserved');
    }
    await localized.close();
  }
  step('localized queue progress names and publication-date correction work in Arabic and Thai at 200% text');
  await exerciseImportAcceptance(browser, local, step, screenshot);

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
