import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { strToU8, zipSync } from 'fflate';
import sharp from 'sharp';

const file = (name, mimeType, contents) => ({ name, mimeType, buffer: Buffer.from(contents) });
const archive = (name, entries) => file(name, 'application/zip', zipSync(entries));
const opf = (name, metadata) => file(name, 'application/oebps-package+xml',
  `<package xmlns:dc="http://purl.org/dc/elements/1.1/"><metadata>${metadata}</metadata></package>`);
const comicInfo = (title) => strToU8(`<ComicInfo><Title>${title}</Title></ComicInfo>`);
const panel = (width, height, background) =>
  sharp({ create: { width, height, channels: 3, background } }).png().toBuffer();

const lockedPdf = new URL('./locked-page.pdf', import.meta.url);
// A generated blank rectangle with a test password. Generated with Ghostscript pdfwrite.
const firebase = JSON.parse(await readFile(new URL('../../firebase-applet-config.json', import.meta.url), 'utf8'));
const database = `projects/${firebase.projectId}/databases/${firebase.firestoreDatabaseId || '(default)'}`;
const privateFixtureValues = ['Garden Almanac', 'Reader correction', 'Local Editor', 'Greenhouse.opf', 'Private cover.png'];

function singleParameters(parameters, keys) {
  assert.deepEqual([...parameters.keys()].sort(), keys.sort());
  return Object.fromEntries(parameters);
}

function assertFirebaseStartup(target, method, body) {
  assert.equal(method, 'POST');
  const query = singleParameters(target.searchParams, ['VER', 'database', 'RID', 'CVER', 'X-HTTP-Session-Id', 'zx', 't']);
  assert.equal(query.database, database);
  assert.equal(query['X-HTTP-Session-Id'], 'gsessionid');
  for (const key of ['VER', 'RID', 'CVER', 't']) assert.ok(/^\d{1,12}$/.test(query[key]));
  assert.ok(/^[a-z0-9]{1,32}$/.test(query.zx));
  assert.ok(typeof body === 'string' && body.length < 4096);
  const form = singleParameters(new URLSearchParams(body), ['headers', 'count', 'ofs', 'req0___data__']);
  assert.equal(form.count, '1');
  assert.ok(/^\d{1,12}$/.test(form.ofs));
  for (const privateValue of privateFixtureValues) {
    const escaped = encodeURIComponent(privateValue);
    assert.ok(![privateValue, escaped, encodeURIComponent(escaped), privateValue.replaceAll(' ', '+')]
      .some((value) => form.headers.includes(value)), 'blocked Firebase startup headers must omit private comic details');
  }
  const headerEntries = form.headers.trim().split(/\r?\n/).map((line) => {
    const separator = line.indexOf(':');
    assert.ok(separator > 0, 'Firebase startup headers must have a name and a value');
    return [line.slice(0, separator).toLowerCase(), line.slice(separator + 1).trim()];
  });
  assert.deepEqual(headerEntries.map(([name]) => name).sort(),
    ['content-type', 'x-firebase-gmpid', 'x-goog-api-client', 'x-goog-api-key']);
  const headers = new Map(headerEntries);
  assert.equal(headers.get('content-type'), 'text/plain');
  assert.ok(headers.get('x-firebase-gmpid') === firebase.appId);
  assert.match(headers.get('x-goog-api-client'), /^gl-js\/\s+fire\/\d+\.\d+\.\d+$/);
  assert.ok(headers.get('x-goog-api-key') === firebase.apiKey);
  const request = JSON.parse(form.req0___data__);
  assert.ok(Number.isSafeInteger(request.addTarget?.targetId));
  assert.deepEqual(request, {
    database,
    addTarget: { documents: { documents: [`${database}/documents/test/connection`] }, targetId: request.addTarget.targetId },
  });
}

export async function exerciseImportAcceptance(browser, local, step, screenshot) {
  const context = await browser.newContext({
    locale: 'en', viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block',
  });
  context.setDefaultTimeout(15000);
  const attempted = [];
  await context.route('**/*', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin === local && !url.pathname.startsWith('/api/')) {
      // The store edition reads bundled resources locally. Playwright supplies our development
      // modules over loopback even while the WebView's simulated network is offline.
      const response = await route.fetch({ maxRedirects: 0 });
      if (response.headers().location) return route.abort();
      return route.fulfill({ response });
    }
    attempted.push({ url: request.url(), method: request.method(), body: request.postData() });
    return route.abort();
  });
  function assertExternalRequests(expected) {
    const applicationRequests = [];
    for (const { url, method, body } of attempted) {
      const target = new URL(url);
      if (target.origin === local) continue;
      const endpoint = target.origin + target.pathname;
      if (endpoint === 'https://firestore.googleapis.com/google.firestore.v1.Firestore/Listen/channel') {
        assertFirebaseStartup(target, method, body);
        continue;
      }
      if (endpoint === 'https://www.google.com/images/cleardot.gif') {
        assert.equal(method, 'GET');
        assert.equal(body, null);
        assert.ok(/^[a-z0-9]{1,32}$/.test(singleParameters(target.searchParams, ['zx']).zx));
        continue;
      }
      applicationRequests.push({ endpoint, parameters: [...target.searchParams].sort(), method, body });
    }
    assert.deepEqual(applicationRequests.map(({ endpoint, method }) => [endpoint, method]),
      expected.map(({ endpoint, method }) => [endpoint, method]));
    assert.deepEqual(applicationRequests, expected);
  }
  const page = await context.newPage();
  const library = page.getByRole('button', { name: 'My comics', exact: true }).filter({ visible: true }).first();
  const dialog = page.getByRole('dialog', { name: 'Add a comic' });
  const picker = dialog.getByLabel('Choose comic files', { exact: true });
  const preview = dialog.getByRole('region', { name: 'Comic import preview' });
  const add = dialog.getByRole('button', { name: 'Add comic', exact: true });
  const inspectSaved = () => page.evaluate(async () => (
    await import('/tests/import/acceptance-fixture.ts')
  ).inspectSavedComics());
  const openImporter = async () => {
    await library.click();
    await page.getByRole('button', { name: /^Add (a )?comic/ }).filter({ visible: true }).first().click();
    await dialog.waitFor();
  };
  const inspectCover = (cover) => cover.evaluate(async (img) => {
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 1;
    const drawing = canvas.getContext('2d');
    drawing.drawImage(img, 0, 0, 1, 1);
    return { width: img.naturalWidth, height: img.naturalHeight, pixel: [...drawing.getImageData(0, 0, 1, 1).data] };
  });
  try {
    await page.goto(local, { timeout: 60000 });
    await openImporter();
    await picker.setInputFiles(file('Locked test.pdf', 'application/pdf', await readFile(lockedPdf)));
    await add.click();
    await dialog.getByRole('alert').getByText('This PDF is locked with a password.', { exact: true }).waitFor();
    await dialog.getByRole('button', { name: 'Skip', exact: true }).click();

    const first = await panel(120, 200, '#a02323');
    const second = await panel(200, 100, '#23a023');
    const custom = await panel(960, 360, '#2424c0');
    const internalOpf = '<dc:title>Garden Almanac</dc:title><dc:creator>Local Editor</dc:creator>';
    await picker.setInputFiles([
      opf('Greenhouse.opf', internalOpf),
      archive('Greenhouse.cbz', { '001.png': first, '002.png': second }),
      archive('Twin.cbz', { '001.png': first, 'ComicInfo.xml': comicInfo('Morning Amber') }),
      archive('Twin.zip', { '001.png': second, 'ComicInfo.xml': comicInfo('Ocean Beacon') }),
      opf('Twin.opf', '<dc:publisher>Ambiguous choice</dc:publisher>'),
      archive('No external references.cbz', { '001.png': custom }),
      file('No external references.opf', 'application/oebps-package+xml', '<!DOCTYPE package>'
        + '<package xmlns:dc="http://purl.org/dc/elements/1.1/"><metadata><dc:title>Ignore declared metadata</dc:title></metadata></package>'),
      file('Sidecar for PDF.pdf', 'application/pdf', await readFile('examples/rainy-day-cat.pdf')),
      opf('Sidecar for PDF.opf', '<dc:publisher>Local PDF Press</dc:publisher>'),
    ]);
    const queue = dialog.getByRole('region', { name: 'Import queue' });
    await queue.getByRole('button', { name: 'Add 5 selected comics', exact: true }).waitFor();
    await queue.getByRole('button', { name: 'Garden Almanac', exact: true }).click();
    await preview.getByRole('heading', { name: 'Garden Almanac', exact: true }).waitFor();
    await preview.getByText('Local Editor', { exact: true }).waitFor();
    const persistedDrafts = await page.waitForFunction(async () => {
      const drafts = await (await import('/tests/import/acceptance-fixture.ts')).inspectPickerDrafts();
      return drafts.length === 5 && drafts.every(({ details }) => details?.metadata.title) ? drafts : null;
    }, undefined, { polling: 250 });
    const drafts = await persistedDrafts.jsonValue();
    await persistedDrafts.dispose();
    const draft = (name) => drafts.find((entry) => entry.name === name);
    assert.equal(drafts.length, 5, 'no OPF file is its own comic');
    assert.deepEqual(draft('Greenhouse.cbz').details.provenance.title, { source: 'epub', confidence: 0.88, provider: 'OPF' });
    assert.equal(draft('Twin.cbz').details.metadata.publisher, undefined);
    assert.equal(draft('Twin.zip').details.metadata.publisher, undefined);
    assert.equal(draft('No external references.cbz').details.provenance.title.source, 'filename');
    assert.deepEqual(draft('Sidecar for PDF.pdf').sources, ['Sidecar for PDF.pdf', 'Sidecar for PDF.opf']);
    assert.deepEqual(draft('Sidecar for PDF.pdf').conversionInputs, ['Sidecar for PDF.pdf']);
    assert.equal(draft('Sidecar for PDF.pdf').details.metadata.publisher, 'Local PDF Press');
    assertExternalRequests([]);
    step('the locked PDF shows a warning and the picker recovers with valid comics and unambiguous local OPF metadata');

    await preview.getByText('Edit details', { exact: true }).click();
    await preview.getByLabel('Author (optional)').fill('Reader correction');
    await preview.getByText('Edit details', { exact: true }).click();
    await preview.getByText('Other matches', { exact: true }).click();
    await preview.getByRole('button', { name: 'Send title to Open Library and search', exact: true }).click();
    await preview.getByRole('status').getByText('Search failed. Try again.', { exact: true }).waitFor();
    await preview.getByText('Reader correction', { exact: true }).waitFor();
    const approvedLookup = {
      endpoint: 'https://openlibrary.org/search.json',
      parameters: [['fields', 'key,title,author_name,first_publish_year'], ['limit', '12'], ['title', 'Garden Almanac']],
      method: 'GET',
      body: null,
    };
    assertExternalRequests([approvedLookup]);
    await preview.getByText('Other matches', { exact: true }).click();

    await preview.getByText('Change cover', { exact: true }).click();
    const previewCover = preview.getByAltText('Comic cover', { exact: true });
    await preview.getByRole('spinbutton', { name: 'Page number', exact: true }).fill('2');
    await preview.getByRole('button', { name: 'Use this page', exact: true }).click();
    await preview.locator('fieldset').filter({ hasText: 'Your cover is saved with the comic.' }).and(page.locator(':enabled')).waitFor();
    const pageCover = await inspectCover(previewCover);
    assert.deepEqual([pageCover.width, pageCover.height], [200, 100]);
    assert.ok(pageCover.pixel[1] > 100 && pageCover.pixel[0] < 50, 'the selected second page supplied the cover');
    await preview.getByLabel('Choose a cover image', { exact: true }).setInputFiles(file('Private cover.png', 'image/png', custom));
    await preview.locator('fieldset').filter({ hasText: 'Your cover is saved with the comic.' }).and(page.locator(':enabled')).waitFor();
    const customCover = await inspectCover(previewCover);
    assert.deepEqual([customCover.width, customCover.height], [480, 180]);
    assert.ok(customCover.pixel[2] > 140 && customCover.pixel[0] < 50, 'the custom image replaced the chosen page');
    await screenshot(page, 'local-custom-cover');

    await context.setOffline(true);
    await queue.getByRole('button', { name: 'Add 5 selected comics', exact: true }).click();
    await dialog.getByText('Import finished. Added 5, skipped 0, failed 0.', { exact: true }).waitFor({ timeout: 60000 });
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'detached' });
    assert.equal(await page.evaluate(() => navigator.onLine), false);
    const beforeReload = await inspectSaved();
    const garden = beforeReload.comics.find(({ title }) => title === 'Garden Almanac');
    assert.equal(garden.author, 'Reader correction');
    assert.equal(garden.details.provenance.author.source, 'manual');
    assert.equal(garden.details.provenance.title.provider, 'OPF');
    assert.equal(beforeReload.files.some((name) => name.endsWith('.opf')), false);
    step('explicit unavailable catalogue lookup is recoverable and offline save retains the manual edit and OPF provenance');

    await page.reload();
    await library.click();
    // The default English filter hides a comic whose language was left unspecified.
    const filterToggle = page.getByTestId('comic-filter-toggle');
    if (await filterToggle.getAttribute('aria-expanded') === 'false') await filterToggle.click();
    await page.getByTestId('comic-filter-sheet').waitFor();
    const comicLanguages = page.getByTestId('comic-language-picker');
    if (await comicLanguages.locator('option[value="*"]').count()) await comicLanguages.selectOption('*');
    await page.getByRole('searchbox', { name: 'Search comics by title, author or publisher' }).fill('Garden Almanac');
    await page.getByTestId('comic-filter-done').click();
    await page.getByTestId('comic-filter-sheet').waitFor({ state: 'detached' });
    const card = page.locator('[data-testid^="comic-"]').filter({ has: page.getByText('Garden Almanac', { exact: true }) });
    const savedCover = card.locator('img[src^="blob:"]');
    await card.scrollIntoViewIfNeeded();
    await savedCover.waitFor();
    assert.deepEqual(await inspectCover(savedCover), customCover);
    assert.equal(await page.evaluate(() => navigator.onLine), false);
    await screenshot(page, 'offline-saved-cover');
    const afterReload = await inspectSaved();
    assert.equal(afterReload.comics.find(({ title }) => title === 'Garden Almanac').cover, garden.cover);
    step('a chosen page and a custom cover preserve their proportions and the custom cover reopens offline');

    const count = await page.evaluate(async () => (await import('/tests/import/acceptance-fixture.ts')).exerciseDraftCountLimit());
    assert.deepEqual(count, { count: 500, allAccepted: true, overflow: false, attempted: ['ai'], originalFile: 'test page' });
    assert.deepEqual(await inspectSaved(), afterReload, 'the draft limit leaves saved comics alone');
    assertExternalRequests([approvedLookup]);
    assert.equal(attempted.filter(({ url }) => /\/api\/(?:upload\/|identify-cover)/.test(new URL(url).pathname)).length, 0);
    step('the 501st draft is refused while existing files, paid receipts and saved comics stay intact');
  } catch (error) {
    try { await screenshot(page, 'acceptance-failure'); } catch { /* Keep the original test error. */ }
    throw error;
  } finally {
    await context.close();
  }
}
