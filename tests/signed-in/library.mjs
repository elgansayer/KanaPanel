// Run with npm run test:signed-in library. Catalogue responses and comic artwork are fixtures.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { zipSync } from 'fflate';
import { chromium } from 'playwright-core';
import sharp from 'sharp';

const port = 3066;
const site = `http://127.0.0.1:${port}`;
const { projectId, firestoreDatabaseId } = JSON.parse(await readFile('firebase-applet-config.json', 'utf8'));
const database = `projects/${projectId}/databases/${firestoreDatabaseId}`;
const server = spawn('npx', ['tsx', 'server.ts'], {
  env: {
    ...process.env,
    PORT: String(port), NODE_ENV: 'development', DISABLE_HMR: 'true',
    FIREBASE_AUTH_EMULATOR_HOST: '127.0.0.1:9099', VITE_FIREBASE_EMULATORS: 'true',
    GEMINI_API_KEY: 'server-test-key-000000000000', GOOGLE_GEMINI_BASE_URL: 'http://127.0.0.1:9',
  },
  stdio: ['ignore', 'pipe', 'pipe'], detached: true,
});
let log = '';
for (const stream of [server.stdout, server.stderr]) stream.on('data', (chunk) => { log = `${log}${chunk}`.slice(-20000); });
const browser = await chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome' });
const catalogues = [];
const uploads = [];
const screenshots = process.env.SCREENSHOTS;
async function capture(page, name) {
  if (!screenshots) return;
  await mkdir(screenshots, { recursive: true });
  await page.screenshot({ path: join(screenshots, `library-${name}.png`), animations: 'disabled' });
}
const pageImage = await sharp({ create: { width: 300, height: 400, channels: 3, background: '#f2dca8' } }).webp().toBuffer();
const titleOf = (number) => `River Cats ${number}`;
const archive = (number, anotherPage = false) => ({
  name: `River Cats Vol ${number}.cbz`, mimeType: 'application/vnd.comicbook+zip',
  buffer: Buffer.from(zipSync({
    'ComicInfo.xml': new TextEncoder().encode(`<ComicInfo><Title>${titleOf(number)}</Title><Series>River Cats</Series><Volume>${number}</Volume><Writer>Neighbour Studio</Writer><LanguageISO>en</LanguageISO></ComicInfo>`),
    '001.webp': pageImage,
    ...(anotherPage && { '002.webp': pageImage }),
  })),
});
const synopsis = 'Two neighbours find a cat by the river.';
const claim = (value) => [{ mainsnak: { datavalue: { value } } }];

async function open(name) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block', locale: 'en-GB' });
  context.setDefaultTimeout(20000);
  await context.addInitScript((reader) => localStorage.setItem('test_reader', reader), name);
  await context.route('https://www.wikidata.org/w/api.php?*', async (route) => {
    const parameters = new URL(route.request().url()).searchParams;
    catalogues.push(String(parameters));
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'Api-User-Agent' };
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const action = parameters.get('action');
    const ids = parameters.get('ids');
    const resultId = parameters.get('search') === titleOf(10) ? 'Q93' : 'Q91';
    const body = action === 'wbsearchentities' ? { search: [{ id: resultId }] }
      : ids === 'Q93' ? { entities: { Q93: {
        labels: { en: { value: titleOf(10) } }, descriptions: { en: { value: 'A new kitten arrives.' } },
        claims: { P31: claim({ id: 'Q1004' }) },
      } } }
      : ids === 'Q91' ? { entities: { Q91: {
        labels: { en: { value: titleOf(2) } }, descriptions: { en: { value: synopsis } },
        claims: { P31: claim({ id: 'Q1004' }), P50: claim({ id: 'Q92' }), P577: claim({ time: '+2026-12-01T00:00:00Z', precision: 11 }) },
      } } } : { entities: { Q92: { labels: { en: { value: 'Different Studio' } } } } };
    await route.fulfill({ json: body, headers: cors });
  });
  const page = await context.newPage();
  page.on('request', (request) => { if (request.method() === 'POST' && request.url().includes('/api/upload/')) uploads.push(request.url()); });
  await page.goto(`${site}/app/comics`, { waitUntil: 'domcontentloaded', timeout: 60_000 });
  const signIn = page.getByTestId('gate-sign-in');
  await signIn.click({ timeout: 60_000 });
  await page.getByTestId('account-btn').waitFor();
  await page.getByTestId('open-upload-pipeline-btn').waitFor();
  assert.equal(new URL(page.url()).pathname, '/app/comics');
  return { page, context };
}

async function upload(page, file, account) {
  await page.goto(`${site}/app/comics`);
  await page.getByTestId('open-upload-pipeline-btn').click();
  await page.getByLabel('Choose comic files').setInputFiles(file);
  await page.getByTestId('upload-submit-btn').waitFor();
  const accountBox = page.getByRole('checkbox', { name: /^Save a copy to my account/ });
  await accountBox.setChecked(account);
  await page.getByTestId('upload-submit-btn').click();
  await page.getByTestId('upload-submit-btn').waitFor({ state: 'detached' });
  await page.getByTestId('upload-pipeline-modal').waitFor({ state: 'detached' });
}

async function checkSeriesChanges(page, shelf) {
  const cover = shelf.locator('summary img');
  await cover.scrollIntoViewIfNeeded();
  await page.waitForFunction((image) => image.naturalWidth === 300 && image.naturalHeight === 400, await cover.elementHandle());

  const more = page.getByRole('button', { name: 'More', exact: true });
  const menu = page.getByRole('menu');
  const identify = menu.getByRole('menuitem', { name: 'Find information for several comics' });
  const retag = menu.getByRole('menuitem', { name: 'Update tags in my library' });
  const focused = page.locator(':focus');
  assert.equal(await page.getByTestId('identify-selection-btn').count(), 0);
  assert.equal(await page.getByTestId('retag-library').count(), 0);
  await more.press('ArrowDown');
  await identify.and(focused).waitFor();
  await page.keyboard.press('ArrowDown');
  await retag.and(focused).waitFor();
  await page.keyboard.press('Escape');
  await menu.waitFor({ state: 'detached' });
  await more.and(focused).waitFor();
  await page.waitForFunction(() => !history.state?.over);
  await more.press('ArrowDown');
  await identify.and(focused).waitFor();
  await page.goBack();
  await menu.waitFor({ state: 'detached' });
  await more.and(focused).waitFor();
  assert.equal(new URL(page.url()).pathname, '/app/comics');
  await more.press('ArrowDown');
  await identify.and(focused).waitFor();
  assert.equal(await menu.evaluate((element) => Boolean(element.closest('[role="dialog"]'))), true,
    'the popover is detected by the app’s Android Back handler');
  await page.evaluate(async () => (await import('/src/utils/backButton.ts')).pressEscape());
  await menu.waitFor({ state: 'detached' });
  await more.and(focused).waitFor();
  await page.waitForFunction(() => !history.state?.over);
  await more.press('ArrowDown');
  await identify.and(focused).waitFor();
  await page.keyboard.press('Enter');
  const review = page.getByTestId('identify-library-selection');
  const button = (name) => review.getByRole('button', { name, exact: true });
  await button('Close').and(focused).waitFor();
  assert.equal(await page.locator('#root').evaluate((root) => root.inert), true);
  await button('Send titles to Wikidata and search').click();
  const save = button('Save selected changes');
  await save.waitFor();
  assert.equal(await review.getByRole('combobox').count(), 2);
  assert.ok(await save.isDisabled());
  const row = review.locator('section').filter({ has: page.getByRole('heading', { name: titleOf(2), exact: true }) }).last();
  await row.getByRole('combobox').selectOption('0');
  await row.getByText(synopsis, { exact: true }).waitFor();
  assert.equal(await shelf.locator('details > p').count(), 0);
  await save.click();
  await review.getByText('Details saved.', { exact: true }).waitFor();
  await shelf.locator('details > p').getByText(synopsis, { exact: true }).waitFor();
  assert.equal(await review.getByRole('combobox').inputValue(), '');
  await button('Undo changes to 1 comic').click();
  await review.getByText('Previous details restored.').waitFor();
  await shelf.locator('details > p').waitFor({ state: 'detached' });

  const searches = catalogues.length;
  await review.getByText('Change series for selected comics').click();
  await review.getByRole('textbox', { name: 'Series' }).fill('Riverside stories');
  await button('Preview series changes').click();
  await save.waitFor();
  assert.equal(await shelf.locator('summary bdi').innerText(), 'River Cats');
  await save.click();
  await review.getByText('Details saved.', { exact: true }).waitFor();
  await shelf.locator('summary').getByText('Riverside stories', { exact: true }).waitFor();
  await button('Undo changes to 2 comics').click();
  await review.getByText('Previous details restored.').waitFor();
  assert.equal(catalogues.length, searches);
  await page.keyboard.press('Escape');
  await review.waitFor({ state: 'detached' });
  await more.and(focused).waitFor();
  assert.equal(await page.locator('#root').evaluate((root) => root.inert), false);
  await page.reload();
  await shelf.getByText('River Cats', { exact: true }).click();
  await shelf.getByRole('button', { name: /Read next.*River Cats 2/ }).waitFor();
  assert.equal(await shelf.locator('details > p').count(), 0);
  console.log('ok - series cover, selective enrichment, description, manual regrouping and undo');
}

async function interruptFirstDraftDeletion(page) {
  const saved = await page.evaluate(async () => {
    const { auth } = await import('/src/firebase.ts');
    const { createImportDraftStore } = await import('/src/utils/importDrafts.ts');
    return createImportDraftStore(auth.currentUser.uid).save({
      id: 1, operationToken: '8'.repeat(32), uploadSlug: 'draft-clear-probe',
      kind: 'pages', name: 'Unfinished import', state: 'ready', ai: false, selected: true,
    }, [new File(['unfinished page'], 'pending.webp', { type: 'image/webp' })]);
  });
  assert.equal(saved, true, 'the account has a local draft and file to delete');
  await page.goto(`${site}/app/comics`);
  await page.getByTestId('account-btn').waitFor();
  await page.evaluate(() => {
    const open = IDBFactory.prototype.open;
    IDBFactory.prototype.open = function (name, ...options) {
      if (name === 'kanapanel-import-queue-v1') {
        IDBFactory.prototype.open = open;
        throw new DOMException('Injected import storage interruption', 'UnknownError');
      }
      return open.call(this, name, ...options);
    };
  });
}

try {
  for (let attempt = 0; !(await fetch(`${site}/api/health`).then((response) => response.ok, () => false)); attempt += 1) {
    assert.ok(attempt < 120, log);
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  const { page } = await open('library-owner');
  assert.equal(await page.getByTestId('library-more-btn').count(), 0, 'no More menu when neither action is available');
  await upload(page, archive(10), true);
  await upload(page, archive(2), true);
  assert.equal(catalogues.length, 0, 'identification is local until the reader requests a search');
  assert.ok(uploads.every((url) => url.endsWith('/api/upload/processed')), 'none of the comics uses AI');

  await page.goto(`${site}/app/comics`);
  const shelf = page.getByTestId('library-series');
  await shelf.getByText('River Cats', { exact: true }).click();
  await shelf.getByRole('button', { name: /Read next.*River Cats 2/ }).waitFor();
  const cards = await shelf.locator('[data-testid^="gallery-card-"]').allTextContents();
  assert.equal(cards.length, 2);
  assert.match(cards[0], /River Cats 2/);
  assert.match(cards[1], /River Cats 10/);
  await capture(page, 'series');
  await checkSeriesChanges(page, shelf);

  const two = shelf.locator('[data-testid^="gallery-card-"]').filter({ hasText: titleOf(2) });
  const slug = (await two.getAttribute('data-testid')).slice('gallery-card-'.length);
  const credentials = await page.evaluate(async () => {
    const { auth } = await import('/src/firebase.ts');
    return { uid: auth.currentUser.uid, token: await auth.currentUser.getIdToken() };
  });
  const checkRejectedTags = async (field, array) => {
    const response = await fetch(`http://127.0.0.1:8085/v1/${database}/documents:commit`, {
      method: 'POST', headers: { Authorization: `Bearer ${credentials.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ writes: [{
        update: { name: `${database}/documents/users/${credentials.uid}/series/${slug}`, fields: { [field]: {
          arrayValue: { values: array.map((stringValue) => ({ stringValue })) },
        } } }, updateMask: { fieldPaths: [field] }, updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
      }] }),
    });
    assert.equal(response.status, 403, await response.text());
  };
  await checkRejectedTags('tagSuggestions', ['custom:unrecognised']);
  await checkRejectedTags('tagCorrections', Array.from({ length: 51 }, () => 'cats'));
  await two.getByRole('button', { name: /^More about/ }).click();
  const details = page.getByTestId('comic-details');
  await details.getByTestId('edit-comic-btn').click();
  await page.getByTestId('edit-comic').getByLabel('Author (optional)').fill('Reader correction');
  await page.getByTestId('edit-comic').getByRole('button', { name: 'Save', exact: true }).click();
  await page.getByTestId('edit-comic').waitFor({ state: 'detached' });
  await details.getByTestId('identify-comic-btn').click();
  const identification = page.getByTestId('identify-library-comic');
  await identification.getByRole('button', { name: 'Send title to Wikidata and search' }).click();
  await identification.getByRole('button', { name: 'Use match 1' }).click();
  await capture(page, 'review');
  await identification.getByRole('button', { name: 'Save details' }).click();
  await identification.getByText('Details saved.', { exact: true }).waitFor();
  assert.ok(catalogues.some((request) => request.includes('search=River+Cats+2')));
  assert.ok(catalogues.every((request) => !request.includes('Reader+correction')), 'protected private fields stay local');
  await page.keyboard.press('Escape');
  await details.getByText(/^Author: Reader correction$/).waitFor();
  const refreshed = await open('library-owner');
  const otherShelf = refreshed.page.getByTestId('library-series');
  await otherShelf.getByText('River Cats', { exact: true }).click();
  await otherShelf.locator('[data-testid^="gallery-card-"]').filter({ hasText: titleOf(2) }).getByRole('button', { name: /^More about/ }).click();
  const synced = refreshed.page.getByTestId('comic-details');
  await synced.getByText(/^Author: Reader correction$/).waitFor();
  await synced.getByText('Comic information', { exact: true }).click();
  await synced.getByText('2026', { exact: true }).waitFor();
  console.log('ok - volumes sort naturally, paid processing stays optional, manual metadata survives lookup and sync');

  async function accountSeries(id) {
    const response = await fetch(`http://127.0.0.1:8085/v1/${database}/documents/users/${credentials.uid}/series/${id}`, {
      headers: { Authorization: `Bearer ${credentials.token}` },
    });
    assert.equal(response.status, 200);
    return (await response.json()).fields;
  }
  const unchanged = await accountSeries(slug);
  await refreshed.page.keyboard.press('Escape');
  await synced.waitFor({ state: 'detached' });
  await refreshed.page.getByTestId('open-upload-pipeline-btn').click();
  await refreshed.page.getByLabel('Choose comic files').setInputFiles(archive(2, true));
  const replacementChoice = refreshed.page.getByRole('checkbox', { name: 'Replace comic and keep the earlier version' });
  await replacementChoice.check();
  await refreshed.page.getByRole('checkbox', { name: /^Save a copy to my account/ }).setChecked(true);
  await refreshed.page.getByTestId('upload-submit-btn').click();
  await refreshed.page.getByRole('button', { name: 'Undo replacement' }).waitFor();
  await refreshed.page.getByText('Import finished. Added 1, skipped 0, failed 0.', { exact: true }).waitFor();
  await refreshed.page.keyboard.press('Escape');
  await refreshed.page.getByTestId('upload-pipeline-modal').waitFor({ state: 'detached' });

  const accountCopy = await open('library-owner');
  const history = accountCopy.page.getByTestId('library-edition-history');
  await history.getByText('Earlier versions', { exact: true }).click();
  await history.getByTestId(`open-edition-${slug}`).waitFor();
  const newShelf = accountCopy.page.getByTestId('library-series');
  await newShelf.getByText('River Cats', { exact: true }).click();
  const activeVersion = newShelf.locator('[data-testid^="gallery-card-"]').filter({ hasText: titleOf(2) });
  const replacementSlug = (await activeVersion.getAttribute('data-testid')).slice('gallery-card-'.length);
  assert.notEqual(replacementSlug, slug);
  const replacement = await accountSeries(replacementSlug);
  assert.deepEqual(await accountSeries(slug), unchanged, 'the original cloud comic, cover and metadata stay untouched');
  assert.equal(JSON.parse(replacement.identification.stringValue).editionPreference.previousSlug, slug);
  assert.equal(replacement.originalAuthor.stringValue, 'Reader correction');
  assert.notEqual(replacement.manifestUrl.stringValue, unchanged.manifestUrl.stringValue);
  await history.scrollIntoViewIfNeeded();
  await capture(accountCopy.page, 'earlier-editions');
  await history.getByTestId('restore-earlier-edition').click();
  await history.getByTestId('restore-earlier-edition').waitFor({ state: 'detached' });
  assert.equal(JSON.parse((await accountSeries(replacementSlug)).identification.stringValue).editionPreference.preferred, false);
  assert.deepEqual(await accountSeries(slug), unchanged);
  await accountCopy.page.reload();
  await history.getByText('Earlier versions', { exact: true }).click();
  await history.getByTestId(`open-edition-${replacementSlug}`).waitFor();
  assert.equal(await history.getByTestId('restore-earlier-edition').count(), 0);
  console.log('ok - a cloud-only comic can be replaced with a different layout and restored after restart without altering either original');

  const changed = await open('library-other');
  assert.equal(await changed.page.getByTestId('library-series').count(), 0, 'a different account cannot see private metadata');
  await upload(changed.page, archive(8), true);
  const before = uploads.length;
  await upload(changed.page, archive(7), false);
  assert.equal(uploads.length, before, 'storing in this browser does not upload the comic');
  await changed.page.goto(`${site}/app/comics`);
  await changed.page.getByTestId('continue-reading').getByText(titleOf(7), { exact: true }).waitFor();
  // Preload the reader modules before disconnecting the development server.
  await changed.page.getByTestId('continue-reading-btn').click();
  await changed.page.locator('img[src^="blob:"]').first().waitFor();
  await changed.page.getByRole('button', { name: 'My comics', exact: true }).last().click();
  await changed.context.setOffline(true);
  await changed.page.getByTestId('continue-reading-btn').click();
  await changed.page.locator('img[src^="blob:"]').first().waitFor();
  await changed.page.waitForFunction(() => [...document.querySelectorAll('img[src^="blob:"]')]
    .some((image) => image.complete && image.naturalWidth > 0));
  assert.equal(await changed.page.locator('img[src^="blob:"]').first().evaluate((image) => image.complete && image.naturalWidth > 0), true);
  await capture(changed.page, 'offline');
  console.log('ok - a comic saved in this browser opens from disk after reload');
  await changed.context.setOffline(false);
  const localFiles = await changed.page.evaluate(async (title) => {
    const { auth } = await import('/src/firebase.ts');
    const { findDeviceComics } = await import('/src/native/comicStore.ts');
    const { readBrowserComicFile } = await import('/src/native/browserComicFiles.ts');
    const { series, manifests } = await findDeviceComics(auth.currentUser.uid);
    const comic = series.find((entry) => entry.english_title === title);
    const chapterUrl = manifests.get(comic.series_slug).chapters[0].data_url;
    const chapter = JSON.parse(await (await readBrowserComicFile(chapterUrl)).text());
    return [comic.manifest_url, chapterUrl, chapter.panels[0].image_url];
  }, titleOf(7));
  assert.ok(localFiles.every((url) => url.startsWith('/device/')));
  await interruptFirstDraftDeletion(changed.page);
  await changed.page.getByTestId('account-btn').click();
  await changed.page.getByRole('button', { name: 'Account and privacy' }).click();
  const privacy = changed.page.getByTestId('account-legal-modal');
  await privacy.getByTestId('clear-local-profile-btn').click();
  await privacy.getByTestId('clear-local-profile-btn-yes').click();
  const draftError = 'Saved import files could not be removed. Please try again.';
  await privacy.getByTestId('clear-local-status').getByText(draftError, { exact: true }).waitFor();
  assert.equal(await changed.page.evaluate(async (pageUrl) => {
    const { readBrowserComicFile } = await import('/src/native/browserComicFiles.ts');
    return (await readBrowserComicFile(pageUrl)).size > 0;
  }, localFiles[2]), true, 'a failed clear leaves the comic files intact');
  await privacy.getByTestId('clear-local-profile-btn').click();
  await privacy.getByTestId('clear-local-profile-btn-yes').click();
  await privacy.getByTestId('clear-local-status').getByText('This device is cleared.').waitFor();
  await changed.page.goto(`${site}/app/comics`);
  await changed.page.getByTestId('open-upload-pipeline-btn').waitFor();
  await changed.page.getByText(titleOf(8), { exact: true }).first().waitFor();
  assert.equal(await changed.page.getByText(titleOf(7), { exact: true }).count(), 0);
  const cleared = await changed.page.evaluate(async (previousUrls) => {
    const { auth } = await import('/src/firebase.ts');
    const { findDeviceComics } = await import('/src/native/comicStore.ts');
    const { readBrowserComicFile } = await import('/src/native/browserComicFiles.ts');
    const { createImportDraftStore } = await import('/src/utils/importDrafts.ts');
    const { series } = await findDeviceComics(auth.currentUser.uid);
    const drafts = await createImportDraftStore(auth.currentUser.uid).load();
    const filesPresent = await Promise.all(previousUrls.map((url) => readBrowserComicFile(url).then(() => true, () => false)));
    return { manifestCount: series.length, draftCount: drafts.length, filesPresent };
  }, localFiles);
  assert.deepEqual(cleared, { manifestCount: 0, draftCount: 0, filesPresent: [false, false, false] });
  console.log('ok - clearing this browser removes local comics and files across reloads, and keeps the account library');

  await interruptFirstDraftDeletion(changed.page);
  let remoteDeletes = 0;
  changed.page.on('request', (request) => {
    if (request.method() === 'DELETE' && new URL(request.url()).pathname === '/api/uploads') remoteDeletes += 1;
  });
  await changed.page.getByTestId('account-btn').click();
  await changed.page.getByRole('button', { name: 'Account and privacy' }).click();
  await privacy.getByTestId('start-delete-account-btn').click();
  await privacy.getByLabel(/^Type DELETE/).fill('DELETE');
  await privacy.getByTestId('confirm-delete-account-btn').click();
  await privacy.getByRole('alert').getByText(draftError, { exact: true }).waitFor();
  assert.equal(remoteDeletes, 0, 'failed local draft deletion never starts remote deletion');
  assert.equal(await changed.page.getByTestId('account-btn').count(), 1);
  await privacy.getByTestId('confirm-delete-account-btn').click();
  await changed.page.getByText('Your account and its data have been deleted.').waitFor();
  assert.equal(remoteDeletes, 1, 'retry starts cloud deletion only after the import files are removed');
  console.log('ok - temporary draft storage failures leave files and the account intact, and a retry clears them');

  const originalReader = 'library-delayed-upload';
  const delayed = await open(originalReader);
  const uploadFinished = Promise.withResolvers();
  const allowDelivery = Promise.withResolvers();
  const responseDelivered = Promise.withResolvers();
  let uploadCount = 0;
  await delayed.context.route(`${site}/api/upload/processed`, async (route) => {
    uploadCount++;
    try {
      const request = route.request();
      const form = await new Request(request.url(), {
        method: 'POST', headers: request.headers(), body: request.postDataBuffer(),
      }).formData();
      const response = await route.fetch();
      assert.equal(response.status(), 200);
      uploadFinished.resolve({
        seriesSlug: form.get('seriesSlug'), operationToken: form.get('operationToken'), kind: 'processed',
      });
      await allowDelivery.promise;
      await route.fulfill({ response }).catch(() => {}); // Signing out may have aborted this response.
    } catch (error) {
      uploadFinished.reject(error);
    } finally {
      responseDelivered.resolve();
    }
  });
  const account = () => delayed.page.evaluate(async () => {
    const { auth } = await import('/src/firebase.ts');
    return { uid: auth.currentUser.uid, token: await auth.currentUser.getIdToken() };
  });
  const switchReader = (name) => delayed.page.evaluate(async (reader) => {
    const { signInWithGoogle, signOutUser } = await import('/src/firebase.ts');
    await signOutUser();
    localStorage.setItem('test_reader', reader);
    await signInWithGoogle();
  }, name);
  const original = await account();
  const openDelayedUpload = async () => {
    await delayed.page.getByTestId('open-upload-pipeline-btn').click();
    return delayed.page.getByTestId('upload-pipeline-modal');
  };
  const delayedModal = await openDelayedUpload();
  await delayedModal.getByLabel('Choose comic files').setInputFiles(archive(18));
  await delayedModal.getByRole('checkbox', { name: /^Save a copy to my account/ }).check();
  let operation;
  let timeout;
  try {
    [operation] = await Promise.all([
      Promise.race([uploadFinished.promise, new Promise((_, reject) => {
        timeout = setTimeout(() => reject(new Error('The comic upload never reached the account')), 30_000);
      })]),
      delayedModal.getByTestId('upload-submit-btn').click(),
    ]);
    await switchReader(originalReader + '-another');
    await delayedModal.waitFor({ state: 'detached' });
  } finally {
    clearTimeout(timeout);
    allowDelivery.resolve();
  }
  await responseDelivered.promise;
  const another = await account();
  assert.notEqual(another.uid, original.uid);
  const readSaved = ({ uid, token }) => fetch(
    `http://127.0.0.1:8085/v1/${database}/documents/users/${uid}/series/${operation.seriesSlug}`,
    { headers: { Authorization: `Bearer ${token}` } },
  );
  const recover = ({ token }) => fetch(`${site}/api/upload/result`, {
    method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(operation),
  });
  assert.equal((await readSaved(another)).status, 404);
  assert.equal((await readSaved(original)).status, 404);
  assert.equal((await recover(another)).status, 404);
  assert.equal((await recover(original)).status, 200);
  await switchReader(originalReader);
  await delayed.page.getByTestId('open-upload-pipeline-btn').waitFor();
  assert.equal((await account()).uid, original.uid);
  const recoveredModal = await openDelayedUpload();
  await recoveredModal.getByText('This import was interrupted. Choose Retry to check for the result.', { exact: true }).waitFor();
  await recoveredModal.getByRole('button', { name: 'Retry', exact: true }).click();
  await recoveredModal.getByRole('button', { name: 'Recover this upload', exact: true }).click();
  await recoveredModal.waitFor({ state: 'detached' });
  assert.equal((await readSaved(original)).status, 200);
  assert.equal(uploadCount, 1, 'the original reader recovers the saved upload without sending the comic again');
  await delayed.context.close();
  console.log('ok - a saved upload survives an account switch and only the original reader can finish it');

} catch (error) {
  console.error(log);
  for (const context of browser.contexts()) for (const page of context.pages()) {
    console.error(page.url(), (await page.locator('body').innerText()).slice(-6000));
  }
  throw error;
} finally {
  await browser.close();
  try { process.kill(-server.pid, 'SIGTERM'); } catch { /* The server already closed. */ }
}
