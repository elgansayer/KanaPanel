// An uploaded comic is private unless its reader shares it. Run with `npm run test:signed-in share`.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { zipSync } from 'fflate';
import { chromium } from 'playwright-core';
import sharp from 'sharp';

const PORT = 3064;
const site = `http://127.0.0.1:${PORT}`;
const { projectId, firestoreDatabaseId } = JSON.parse(fs.readFileSync('firebase-applet-config.json', 'utf8'));
const database = `projects/${projectId}/databases/${firestoreDatabaseId}`;
const documents = `http://127.0.0.1:8085/v1/${database}/documents`;
const sharedTitle = 'Shared School Cat';
const customLabel = 'مدرستي';
const renamedLabel = 'حصتي';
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
async function comic(slug, title, chapterNumber = 1, panelOrder) {
  const image = await sharp({ create: { width: 300, height: 400, channels: 3, background: '#ddd' } }).webp().toBuffer();
  const chapter = {
    chapter_id: 'chapter_' + String(chapterNumber).padStart(4, '0'),
    chapter_number: chapterNumber,
    title: 'Chapter ' + chapterNumber,
  };
  const json = (value) => Buffer.from(JSON.stringify({ format_version: 1, ...value }));
  const panel = { panel_id: `${slug}_p001`, page_number: 1, panel_index: 1, is_panel_cut: true, image_url: 'panel_001.webp', dialogues: [] };
  const files = {
    [`${slug}/${chapter.chapter_id}/panel_001.webp`]: image,
    [`${slug}/${chapter.chapter_id}/data.json`]: json({ ...chapter, source_uri: '', panel_order: panelOrder, panels: [panel] }),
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
  const gallery = tab.waitForResponse((res) => new URL(res.url()).pathname === '/api/gallery');
  await tab.getByTestId('gate-sign-in').click();
  await tab.getByTestId('account-btn').waitFor();
  return { tab, gallery: await gallery };
}

async function galleryAuth(gallery) {
  const authorization = await gallery.request().headerValue('authorization');
  assert.ok(authorization, 'the published gallery request carries the signed-in reader token');
  const { sub: uid } = JSON.parse(Buffer.from(authorization.split('.')[1], 'base64url'));
  return { uid, authorization };
}

async function checkPageSettings({ uid, authorization }) {
  const save = (pageLayout, pageFit) => fetch(`${documents}:commit`, {
    method: 'POST',
    headers: { authorization, 'Content-Type': 'application/json' },
    body: JSON.stringify({ writes: [{
      update: {
        name: `${database}/documents/users/${uid}`,
        fields: { settings: { mapValue: { fields: {
          pageLayout: { stringValue: pageLayout }, pageFit: { stringValue: pageFit },
        } } } },
      },
      updateMask: { fieldPaths: ['settings.pageLayout', 'settings.pageFit'] },
      updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
    }] }),
  });
  for (const [layout, fit, status] of [['spread', 'width', 200], ['invalid', 'width', 403], ['spread', 'invalid', 403]]) {
    const response = await save(layout, fit);
    assert.equal(response.status, status, `saving ${layout}/${fit}: ${await response.text()}`);
  }
}
const comics = async (tab) => {
  await tab.goto(`${site}/app/comics`);
  await tab.getByTestId('open-upload-pipeline-btn').waitFor();
  // The fixtures have no dialogue, so a single-language filter hides them.
  await tab.getByTestId('comic-filter-toggle').click();
  await tab.getByTestId('comic-language-picker').selectOption('*');
};
const shareBox = (tab) => tab.getByRole('checkbox', { name: /^Share with other readers/ });
const more = (tab, title) => tab.getByRole('button', { name: 'More about ' + title, exact: true }).first();
async function upload(tab, file, share) {
  await tab.getByTestId('open-upload-pipeline-btn').click();
  await tab.getByLabel('Choose comic files').setInputFiles(file);
  assert.equal(await shareBox(tab).isChecked(), false, 'sharing is the choice of the reader each time');
  if (share) await shareBox(tab).check();
  await tab.getByTestId('upload-submit-btn').click();
  await tab.getByTestId('upload-submit-btn').waitFor({ state: 'detached' });
}

async function verifySmartConsentReset(tab) {
  await tab.getByTestId('open-upload-pipeline-btn').click();
  const smart = tab.getByTestId('upload-tab-local-ocr');
  await smart.waitFor();
  assert.equal(await tab.getByTestId('upload-tab-cloud-pdf').getAttribute('aria-selected'), 'true', 'Enhanced AI remains the initial upload choice');
  const rawPage = await sharp({ create: { width: 300, height: 400, channels: 3, background: '#ddd' } }).png().toBuffer();
  await tab.getByLabel('Choose comic files').setInputFiles({ name: 'local-page.png', mimeType: 'image/png', buffer: rawPage });
  await tab.waitForFunction(() => document.querySelector('[data-testid="upload-tab-local-ocr"]')?.getAttribute('aria-selected') === 'true');
  assert.equal(await tab.getByTestId('smart-fallback-empty-pages').isChecked(), false, 'blank-page fallback is opt-in');
  assert.equal(await tab.getByTestId('smart-fallback-uncertain-pages').isChecked(), false, 'image fallback is opt-in');
  await tab.getByTestId('local-account-save-consent').check();
  await tab.getByTestId('smart-fallback-empty-pages').check();
  await tab.getByTestId('smart-fallback-uncertain-pages').check();
  await tab.getByTestId('smart-fallback-text-correction').check();
  await tab.getByTestId('upload-tab-offline').click();
  assert.equal(await tab.getByTestId('smart-fallback-empty-pages').count(), 0, 'offline mode has no cloud fallback control');
  assert.equal(await tab.getByTestId('local-account-save-consent').count(), 0, 'offline mode has no account upload consent');
  await smart.click();
  assert.equal(await tab.getByTestId('local-account-save-consent').isChecked(), false, 'account consent resets after leaving Smart');
  assert.equal(await tab.getByTestId('smart-fallback-empty-pages').isChecked(), false, 'blank-page consent resets after leaving Smart');
  assert.equal(await tab.getByTestId('smart-fallback-uncertain-pages').isChecked(), false, 'image consent resets after leaving Smart');
  assert.equal(await tab.getByTestId('smart-fallback-text-correction').isChecked(), false, 'text-only consent resets after leaving Smart');
  await tab.getByRole('button', { name: 'Close' }).click();
  await tab.getByTestId('upload-pipeline-modal').waitFor({ state: 'detached' });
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
  const [{ tab: writer, gallery }, { tab: other, gallery: otherGallery }] = await Promise.all([open('writer'), open('other')]);
  assert.equal(gallery.status(), 200, 'a signed-in reader can fetch newly published comics');
  assert.ok((await gallery.json()).some((story) => story.editions.some((edition) => edition.slug === slug)));
  const writerAuth = await galleryAuth(gallery);
  const otherAuth = await galleryAuth(otherGallery);
  await checkPageSettings(writerAuth);
  step('a new account saves supported page settings and rejects invalid values');

  await comics(writer);
  const collections = writer.getByTestId('comic-collection-picker');
  await writer.getByTestId('comic-language-picker').selectOption('th');
  await writer.getByTestId(`gallery-card-${slug}`).getByRole('button').first().click();
  const guide = writer.getByTestId(`gallery-guide-${slug}`);
  await guide.getByRole('heading', { name: 'A gentle first read' }).waitFor();
  await writer.waitForFunction(({ testId, src }) => {
    const img = document.querySelector(`[data-testid="${testId}"] figure img`);
    return img?.src.endsWith(src) && img.naturalWidth > 0 && Boolean(img.alt);
  }, { testId: `gallery-guide-${slug}`, src: `${base}/panel_1.webp` });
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
  await upload(writer, await comic('shared-cat', sharedTitle, 1, 'ltr'), true);
  await comics(writer);
  await upload(writer, await comic('private-cat', 'Private Cat'), false);
  await comics(writer);
  await writer.getByText('Private Cat').first().waitFor();
  // The wordless fixture supplies no evidence for tags, so assign the tag before filtering.
  await more(writer, 'Private Cat').click();
  await writer.getByTestId('edit-comic-btn').click();
  const privateForm = writer.getByTestId('edit-comic');
  await privateForm.getByLabel('Cats', { exact: true }).check();
  await privateForm.getByRole('button', { name: 'Save', exact: true }).click();
  await privateForm.waitFor({ state: 'detached' });
  await writer.keyboard.press('Escape');
  await writer.waitForFunction(() => !history.state?.over && !document.querySelector('[role="dialog"]'));
  await comics(writer);
  await writer.getByTestId('comic-tag-picker').selectOption('cats');
  await writer.getByText('Private Cat', { exact: true }).first().waitFor();
  await writer.getByRole('button', { name: 'Remove tag Cats' }).click();
  step('the share box is empty for each upload, also after a shared one');

  await comics(other);
  // Shared comics arrive together, so a second one would be there too
  const sharedRegion = other.getByRole('region', { name: 'Shared by other readers' });
  await sharedRegion.getByText(sharedTitle).first().waitFor();
  assert.equal(await other.getByText('Private Cat').count(), 0, 'nobody else sees a comic that is not shared');
  step('another reader sees the shared comic and not the private one');

  // Open and prepare an append on a second device before the first device edits this comic.
  const { tab: stale } = await open('writer');
  await comics(stale);
  await more(stale, sharedTitle).waitFor();
  await stale.getByTestId('open-upload-pipeline-btn').click();
  await stale.getByLabel('Choose comic files').setInputFiles(await comic('shared-cat', sharedTitle, 2));
  await stale.getByTestId('upload-submit-btn').waitFor();
  for (const title of ['Private Cat', sharedTitle]) {
    await more(writer, title).click();
    await writer.getByTestId('edit-comic-btn').click();
    const form = writer.getByTestId('edit-comic');
    await form.getByLabel('Title', { exact: true }).fill(title + ' edited');
    await form.getByLabel('Description').fill('A very sleepy cat');
    await form.getByLabel('Cats', { exact: true }).check();
    if (title === sharedTitle) {
      assert.equal(await form.getByLabel('Left-to-right page progression', { exact: true }).isChecked(), true,
        'processed archives preserve validated reading direction for tagging');
      const school = form.getByLabel('School', { exact: true });
      assert.equal(await school.isChecked(), true, 'the import worker applies the school tag from the title');
      await school.uncheck();
      await form.getByLabel(/Add a custom tag/).fill(customLabel);
      await form.getByRole('button', { name: 'Add tag', exact: true }).click();
      assert.equal(await form.getByLabel(customLabel, { exact: true }).isChecked(), true);
    }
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
  await writer.getByTestId('retag-library').click();
  await writer.getByText('Tags updated', { exact: true }).waitFor();
  const { tab: restored } = await open('writer');
  await comics(restored);
  await more(restored, sharedTitle + ' edited').click();
  await restored.getByTestId('edit-comic-btn').click();
  const restoredForm = restored.getByTestId('edit-comic');
  assert.equal(await restoredForm.getByLabel('School', { exact: true }).isChecked(), false, 'the account remembers the removed tag after retagging');
  assert.equal(await restoredForm.getByLabel(customLabel, { exact: true }).isChecked(), true, 'the account restores the owner’s custom tag on a new device');
  await comics(restored);
  await restored.getByTestId('comic-tag-picker').selectOption('custom:' + customLabel);
  await restored.getByLabel('Name this smart collection').fill('School finds');
  await restored.getByTestId('save-smart-collection').click();
  await more(restored, sharedTitle + ' edited').click();
  await restored.getByTestId('edit-comic-btn').click();
  await restoredForm.getByRole('button', { name: 'Rename tag ' + customLabel }).click();
  await restoredForm.getByLabel('New tag name').fill(renamedLabel);
  await restoredForm.getByRole('button', { name: 'Done', exact: true }).click();
  assert.equal(await restoredForm.getByLabel(renamedLabel, { exact: true }).isChecked(), true);
  assert.equal(await restoredForm.getByLabel(customLabel, { exact: true }).count(), 0);
  await restoredForm.getByRole('button', { name: 'Save', exact: true }).click();
  await restoredForm.waitFor({ state: 'detached' });
  await comics(restored);
  await restored.getByTestId('smart-collection-picker').selectOption({ label: 'School finds' });
  await restored.getByText('No comics found.', { exact: true }).waitFor();
  step('renaming a saved custom tag updates membership in a smart collection');
  await stale.getByTestId('upload-submit-btn').click();
  await stale.getByText(/You already have this comic/).waitFor();
  await stale.getByTestId('upload-submit-btn').click();
  await stale.getByTestId('upload-submit-btn').waitFor({ state: 'detached' });

  await comics(other);
  await more(other, sharedTitle + ' edited').waitFor();
  await other.getByTestId('comic-tag-picker').selectOption('cats');
  const sharedCard = sharedRegion.getByRole('listitem').filter({ hasText: sharedTitle + ' edited' });
  const sharedId = (await sharedCard.getAttribute('data-testid')).replace(/^gallery-card-/, '');
  await more(other, sharedTitle + ' edited').click();
  await other.getByText('A very sleepy cat').waitFor();
  assert.equal(await other.getByTestId('edit-comic-btn').count(), 0);
  assert.equal(await other.getByText('Private Cat edited').count(), 0);
  assert.equal(await other.getByText(renamedLabel, { exact: true }).count(), 0);
  const publicComic = await fetch(`${documents}/communitySeries/${sharedId}`, { headers: { authorization: otherAuth.authorization } });
  assert.equal(publicComic.status, 200);
  const { fields } = await publicComic.json();
  for (const key of ['customTags', 'tagCorrections', 'languageTags', 'removedLanguageTags', 'tagSuggestions', 'tagConfidence']) {
    assert.equal(Object.hasOwn(fields, key), false, `the public document omits ${key}`);
  }
  assert.ok(fields.tags.arrayValue.values.some((entry) => entry.stringValue === 'cats'));
  assert.ok(!fields.tags.arrayValue.values.some((entry) => ['school', `custom:${renamedLabel}`].includes(entry.stringValue)));
  const privateComicUrl = `${documents}/users/${writerAuth.uid}/series/shared-cat`;
  const ownComic = await fetch(privateComicUrl, { headers: { authorization: writerAuth.authorization } });
  assert.equal(ownComic.status, 200, 'the owner can read the private document');
  const ownFields = (await ownComic.json()).fields;
  assert.equal(ownFields.englishTitle.stringValue, sharedTitle + ' edited');
  assert.equal(ownFields.chapterCount.integerValue, '2', 'the second device appended a chapter');
  assert.ok(!ownFields.tags.arrayValue.values.some((entry) => entry.stringValue === 'school'));
  assert.deepEqual(ownFields.customTags.arrayValue.values.map((entry) => entry.stringValue), [renamedLabel]);
  assert.ok(ownFields.tagCorrections.arrayValue.values.some((entry) => entry.stringValue === 'school'));
  const forbidden = await fetch(privateComicUrl, { headers: { authorization: otherAuth.authorization } });
  assert.equal(forbidden.status, 403, 'another reader cannot download the private metadata');
  step('the owner edits private and shared comics, and other readers can filter only the shared submission');
  const { tab: smartConsentTab } = await open('smart-consent');
  await comics(smartConsentTab);
  await verifySmartConsentReset(smartConsentTab);
  step('Smart consent choices reset after leaving Smart mode');

  const { tab: grouped, gallery: groupedGallery } = await open('grouping');
  const groupedAuth = await galleryAuth(groupedGallery);
  const image = await sharp({ create: { width: 300, height: 400, channels: 3, background: '#ddd' } }).webp().toBuffer();
  const groupedArchive = {
    name: 'แมวทดสอบ เล่ม ๒ ตอน ๓.cbz',
    mimeType: 'application/vnd.comicbook+zip',
    buffer: Buffer.from(zipSync({ 'page_1.webp': image })),
  };
  const chooseGroupedArchive = async (tab) => {
    await tab.getByTestId('open-upload-pipeline-btn').click();
    await tab.getByLabel('Choose comic files').setInputFiles(groupedArchive);
    await tab.waitForFunction(() => document.querySelector('#upload-en-title')?.value === 'แมวทดสอบ');
    assert.equal(await tab.getByLabel('Chapter #', { exact: true }).inputValue(), '3');
    assert.equal(await tab.getByLabel('Volume (optional)', { exact: true }).inputValue(), '2');
    await tab.getByLabel('Chapter #', { exact: true }).fill('4');
    await tab.getByLabel('Volume (optional)', { exact: true }).fill('7');
  };
  let processedRequests = 0;
  const isProcessedUpload = (request) =>
    request.method() === 'POST' && new URL(request.url()).pathname === '/api/upload/processed';
  const countUploads = (request) => { if (isProcessedUpload(request)) processedRequests += 1; };
  grouped.on('request', countUploads);
  await comics(grouped);
  await chooseGroupedArchive(grouped);
  const groupedResponse = grouped.waitForResponse((response) => isProcessedUpload(response.request()));
  await grouped.getByTestId('upload-submit-btn').click();
  const raw = await groupedResponse;
  assert.equal(raw.status(), 200);
  const imported = await raw.json();
  assert.equal(imported.chapters[0].chapter_id, 'chapter_0004_v0007');
  await grouped.getByTestId('upload-submit-btn').waitFor({ state: 'detached' });
  const chapterUrl = `${documents}/users/${groupedAuth.uid}/series/${imported.seriesSlug}/chapters/chapter_0004_v0007`;
  const savedChapter = await fetch(chapterUrl, { headers: { authorization: groupedAuth.authorization } });
  assert.equal(savedChapter.status, 200);
  assert.equal((await savedChapter.json()).fields.chapterNumber.integerValue, '4');
  const seriesPath = `${database}/documents/users/${groupedAuth.uid}/series`;
  const savedSeries = await fetch(`${documents}/users/${groupedAuth.uid}/series/${imported.seriesSlug}`, {
    headers: { authorization: groupedAuth.authorization },
  });
  assert.equal(savedSeries.status, 200);
  const { fields: savedSeriesFields } = await savedSeries.json();
  // Move the duplicate past the first account page before reopening on a fresh device.
  const moreRecent = await fetch(`${documents}:commit`, {
    method: 'POST', headers: { authorization: 'Bearer owner', 'Content-Type': 'application/json' },
    body: JSON.stringify({ writes: Array.from({ length: 25 }, (_, i) => {
      const slug = `recent-import-${i}`;
      return {
        update: { name: `${seriesPath}/${slug}`, fields: {
          ...savedSeriesFields,
          seriesSlug: { stringValue: slug },
          englishTitle: { stringValue: `Recent import ${i}` },
          japaneseTitle: { stringValue: `Recent import ${i}` },
          updatedAt: { timestampValue: new Date(Date.now() + 60_000 + i).toISOString() },
        } },
      };
    }) }),
  });
  assert.equal(moreRecent.status, 200);
  const { tab: reopened, gallery: reopenedGallery } = await open('grouping');
  assert.equal((await galleryAuth(reopenedGallery)).uid, groupedAuth.uid);
  reopened.on('request', countUploads);
  await comics(reopened);
  await reopened.getByText('Recent import 24', { exact: true }).first().waitFor();
  assert.equal(await reopened.getByText('แมวทดสอบ', { exact: true }).count(), 0);
  await chooseGroupedArchive(reopened);
  await reopened.getByTestId('upload-submit-btn').click();
  await reopened.getByText(/You already have this comic/).waitFor();
  assert.equal(processedRequests, 1, 'a suspected duplicate is held before it sends files');
  step('a raw Thai CBZ suggests editable grouping and protects an existing chapter from replacement');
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
