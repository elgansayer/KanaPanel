// An uploaded comic is private unless its reader shares it. Run with `npm run test:signed-in share`.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { zipSync } from 'fflate';
import { chromium } from 'playwright-core';
import sharp from 'sharp';

const PORT = 3064;
const site = `http://127.0.0.1:${PORT}`;
const step = (text) => console.log(`ok - ${text}`);

fs.mkdirSync('data/processed', { recursive: true });
fs.writeFileSync('data/processed/library.json', JSON.stringify({ default_series: '', series: [] }));
fs.writeFileSync('.env', 'GEMINI_API_KEY=server-test-key-000000000000\nGOOGLE_GEMINI_BASE_URL=http://127.0.0.1:9\n');
const server = spawn('npx', ['tsx', 'server.ts'], {
  env: { ...process.env, ADMIN_EMAILS: '', PORT: String(PORT), NODE_ENV: 'development', DISABLE_HMR: 'true', FIREBASE_AUTH_EMULATOR_HOST: '127.0.0.1:9099', VITE_FIREBASE_EMULATORS: 'true' },
  stdio: ['ignore', 'pipe', 'pipe'],
  detached: true,
});
let serverLog = '';
for (const stream of [server.stdout, server.stderr]) stream.on('data', (d) => (serverLog += d));
const browser = await chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome' });

/** A comic with one empty panel, as the pipeline makes it. */
async function comic(slug, title) {
  const image = await sharp({ create: { width: 300, height: 400, channels: 3, background: '#ddd' } }).webp().toBuffer();
  const chapter = { chapter_id: 'chapter_0001', chapter_number: 1, title: 'Chapter 1' };
  const json = (value) => Buffer.from(JSON.stringify({ format_version: 1, ...value }));
  const panel = { panel_id: `${slug}_p001`, page_number: 1, panel_index: 1, is_panel_cut: true, image_url: 'panel_001.webp', dialogues: [] };
  const files = {
    [`${slug}/chapter_0001/panel_001.webp`]: image,
    [`${slug}/chapter_0001/data.json`]: json({ ...chapter, source_uri: '', panels: [panel] }),
    [`${slug}/manifest.json`]: json({ series_slug: slug, series_title: title, original_author: 'KanaPanel', source_url: '', chapters: [{ ...chapter, panel_count: 1 }] }),
  };
  return { name: `${slug}.kanapanel.zip`, mimeType: 'application/zip', buffer: Buffer.from(zipSync(files)) };
}

async function open(name) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block', locale: 'en-GB' });
  context.setDefaultTimeout(20_000);
  await context.addInitScript((reader) => localStorage.setItem('test_reader', reader), `share-${name}`);
  const tab = await context.newPage();
  await tab.goto(`${site}/app`);
  await tab.getByTestId('gate-sign-in').click();
  await tab.getByTestId('account-btn').waitFor();
  return tab;
}
const comics = async (tab, titleFilter = '') => {
  await tab.goto(`${site}/app/comics`);
  await tab.getByTestId('open-upload-pipeline-btn').waitFor();
  // The fixtures have no dialogue, so a single-language filter hides them.
  await tab.getByTestId('comic-filter-toggle').click();
  await tab.getByTestId('comic-language-picker').selectOption('*');
  if (titleFilter) await tab.getByRole('searchbox', { name: 'Search comics by title, author or publisher' }).fill(titleFilter);
};
const shareBox = (tab) => tab.getByRole('checkbox', { name: /^Share with other readers/ });
let checkedSmartConsent = false;
async function checkSmartConsentReset(tab) {
  await tab.getByTestId('open-upload-pipeline-btn').click();
  const smart = tab.getByTestId('upload-tab-local-ocr');
  await smart.waitFor();
  assert.equal(await tab.getByTestId('upload-tab-cloud-pdf').getAttribute('aria-selected'), 'true', 'existing AI upload remains the initial choice');
  const rawPage = await sharp({ create: { width: 300, height: 400, channels: 3, background: '#ddd' } }).png().toBuffer();
  await tab.getByLabel('Choose comic files').setInputFiles({ name: 'local-page.png', mimeType: 'image/png', buffer: rawPage });
  await tab.waitForFunction(() => document.querySelector('[data-testid="upload-tab-local-ocr"]')?.getAttribute('aria-selected') === 'true');
  assert.equal(await tab.getByTestId('smart-fallback-empty-pages').isChecked(), false, 'paid fallback is opt-in');
  assert.equal(await tab.getByTestId('smart-fallback-uncertain-pages').isChecked(), false, 'uncertain-page fallback is opt-in');
  await tab.getByTestId('local-account-save-consent').check();
  await tab.getByTestId('smart-fallback-empty-pages').check();
  await tab.getByTestId('smart-fallback-uncertain-pages').check();
  await tab.getByTestId('smart-fallback-text-correction').check();
  await tab.getByTestId('upload-tab-offline').click();
  assert.equal(await tab.getByTestId('local-ocr-notice').getByText('Offline mode never sends page images to AI. Browser language data must be available on this device.').count(), 1);
  assert.equal(await tab.getByTestId('smart-fallback-empty-pages').count(), 0, 'offline mode has no cloud fallback control');
  assert.equal(await tab.getByTestId('local-account-save-consent').count(), 0, 'offline export has no account upload consent');
  await smart.click();
  assert.equal(await tab.getByTestId('local-account-save-consent').isChecked(), false, 'account consent resets when leaving Smart');
  assert.equal(await tab.getByTestId('smart-fallback-empty-pages').isChecked(), false, 'blank-page AI consent resets when leaving Smart');
  assert.equal(await tab.getByTestId('smart-fallback-uncertain-pages').isChecked(), false, 'unclear-page AI consent resets when leaving Smart');
  assert.equal(await tab.getByTestId('smart-fallback-text-correction').isChecked(), false, 'text-only correction consent resets when leaving Smart');
  await tab.getByRole('button', { name: 'Close' }).click();
  await tab.getByTestId('upload-pipeline-modal').waitFor({ state: 'detached' });
}
async function upload(tab, file, title, share) {
  if (!checkedSmartConsent) {
    await checkSmartConsentReset(tab);
    checkedSmartConsent = true;
  }
  await tab.getByTestId('open-upload-pipeline-btn').click();
  await tab.getByLabel('Choose comic files').setInputFiles(file);
  await tab.waitForFunction((expected) => {
    const input = document.querySelector('#upload-en-title');
    return input?.value === expected && document.querySelector('[data-testid="upload-tab-python-folder"]')?.getAttribute('aria-selected') === 'true';
  }, title);
  assert.equal(await shareBox(tab).isChecked(), false, 'sharing is the choice of the reader each time');
  if (share) await shareBox(tab).check();
  await tab.getByTestId('upload-submit-btn').click();
  await tab.getByTestId('upload-submit-btn').waitFor({ state: 'detached' });
  await tab.getByText(title).first().waitFor();
}

let failed = false;
try {
  for (let i = 0; ; i += 1) {
    if (await fetch(`${site}/api/health`).then((r) => r.ok, () => false)) break;
    assert.ok(i < 120, `the server did not start:\n${serverLog}`);
    await new Promise((r) => setTimeout(r, 500));
  }
  const slug = 'free-visit-th';
  const folder = `data/gallery/visit/${slug}`;
  const base = `/${folder}`;
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync('data/gallery/visit/story.json', JSON.stringify({
    published: Date.now(), translations: {},
    editions: [{ slug, title: 'แมว', english: 'A Visit', language: 'th' }],
  }));
  for (const file of ['manifest.json', 'chapter.json']) {
    const contents = fs.readFileSync(`public/gallery/free-lost-hat-th/${file}`, 'utf8');
    fs.writeFileSync(`${folder}/${file}`, contents.replaceAll('/gallery/free-lost-hat-th', base).replaceAll('free-lost-hat-th', slug));
  }
  for (let i = 1; i <= 5; i++) fs.copyFileSync(`public/gallery/free-lost-hat-th/panel_${i}.webp`, `${folder}/panel_${i}.webp`);
  for (const url of ['/api/gallery', `${base}/manifest.json`, `${base}/panel_1.webp`]) {
    assert.equal((await fetch(site + url)).status, 401);
  }
  const [writer, other] = await Promise.all([open('writer'), open('other')]);

  await comics(writer);
  const collections = writer.getByTestId('comic-collection-picker');
  await writer.getByTestId('comic-language-picker').selectOption('th');
  const published = await writer.evaluate(async () => (await fetch('/api/gallery?language=th').then((response) => response.json())));
  assert.ok(published.some((story) => story.editions.some((edition) => edition.slug === slug)), 'the signed-in gallery API returns the newly published Thai edition');
  await writer.getByTestId(`gallery-card-${slug}`).getByRole('button').first().click();
  await writer.getByTestId('gallery-guide-read').click();
  await writer.getByText('Panel 1 / 5').first().waitFor();
  await writer.waitForFunction(src => [...document.images].some(img => img.src.endsWith(src) && img.naturalWidth > 0), `${base}/panel_1.webp`);
  step('a newly published Thai story opens with its panels after sign-in');
  await comics(writer);
  await writer.getByTestId('comic-language-picker').selectOption('th');
  await collections.selectOption({ label: 'Start with cats' });
  const lessons = writer.getByTestId('free-comics').getByRole('listitem');
  await writer.getByTestId('gallery-card-free-hello-cat-th').waitFor();
  assert.equal(await lessons.count(), 6);
  await writer.getByTestId('more-free-comics').click();
  assert.equal(await lessons.count(), 4);
  await writer.getByTestId('free-comics').getByRole('combobox').first().selectOption('0');
  assert.equal(await writer.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  assert.equal(await lessons.first().getAttribute('data-testid'), 'gallery-card-free-hello-cat-th');
  await writer.getByTestId('comic-tag-picker').selectOption('food');
  await writer.getByTestId('gallery-card-free-three-fish-th').waitFor();
  assert.equal(await writer.getByTestId('gallery-card-free-hello-cat-th').count(), 0);
  await writer.getByRole('button', { name: 'Remove tag Food' }).click();
  await writer.getByRole('button', { name: 'Clear collection filter' }).click();
  await upload(writer, await comic('shared-cat', 'Shared Cat'), 'Shared Cat', true);
  await comics(writer);
  await upload(writer, await comic('private-cat', 'Private Cat'), 'Private Cat', false);
  await comics(writer, 'Private Cat');
  await writer.getByTestId('gallery-card-private-cat').waitFor();
  await writer.getByTestId('comic-tag-picker').selectOption('cats');
  await writer.getByTestId('gallery-card-private-cat').waitFor();
  await writer.getByRole('button', { name: 'Remove tag Cats' }).click();
  step('the share box is empty for each upload, also after a shared one');

  await comics(other);
  // Shared comics arrive together, so a second one would be there too
  await other.getByRole('region', { name: 'Shared by other readers' }).getByText('Shared Cat').first().waitFor();
  assert.equal(await other.getByText('Private Cat').count(), 0, 'nobody else sees a comic that is not shared');
  step('another reader sees the shared comic and not the private one');

  const more = (tab, title) => tab.getByRole('button', { name: 'More about ' + title, exact: true }).first();
  for (const title of ['Private Cat', 'Shared Cat']) {
    await more(writer, title).click();
    await writer.getByTestId('edit-comic-btn').click();
    const form = writer.getByTestId('edit-comic');
    await form.getByLabel('Title', { exact: true }).fill(title + ' edited');
    await form.getByLabel('Description').fill('A very sleepy cat');
    await form.getByLabel('Cats', { exact: true }).check();
    await form.getByLabel('Collection', { exact: true }).fill('My stories');
    await form.getByLabel('Position in collection').fill('2');
    await form.getByRole('button', { name: 'Save', exact: true }).click();
    await form.waitFor({ state: 'detached' });
    await writer.keyboard.press('Escape');
    // Closing the sheet goes back one history entry. Wait for that navigation before reloading.
    await writer.waitForFunction(() => !history.state?.over && !document.querySelector('[role="dialog"]'));
    await comics(writer);
    await more(writer, title + ' edited').waitFor();
  }
  await comics(other);
  await more(other, 'Shared Cat edited').waitFor();
  await other.getByTestId('comic-tag-picker').selectOption('cats');
  await more(other, 'Shared Cat edited').click();
  await other.getByText('A very sleepy cat').waitFor();
  assert.equal(await other.getByTestId('edit-comic-btn').count(), 0);
  assert.equal(await other.getByText('Private Cat edited').count(), 0);
  step('the owner edits private and shared comics, and other readers can filter only the shared submission');
} catch (err) {
  console.error(err);
  console.error(serverLog.slice(-2000));
  for (const c of browser.contexts()) for (const t of c.pages()) console.error(t.url(), (await t.locator('body').innerText()).slice(0, 1500));
  failed = true;
} finally {
  await browser.close();
  process.kill(-server.pid);
}
if (failed) process.exit(1);
