// An uploaded comic is private unless its reader shares it. Run with `npm run test:signed-in share`.
import { closeComicFilters, openComicFilters, showFreeComics } from './freeComics.mjs';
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

async function checkPersistedSession() {
  const { tab, gallery } = await open('renew-session');
  const { uid } = await galleryAuth(gallery);
  const tokenRefresh = (url) => url.pathname.endsWith('/securetoken.googleapis.com/v1/token');
  await tab.route(tokenRefresh, (route) => route.abort('internetdisconnected'));
  await tab.evaluate(async () => {
    const { auth } = await import('/src/firebase.ts');
    const user = auth.currentUser;
    user.stsTokenManager.expirationTime = Date.now() - 60_000;
    await auth.updateCurrentUser(user);
    localStorage.removeItem('kanapanel.session.v1');
  });
  let unauthenticatedSessions = 0;
  tab.on('request', (request) => {
    if (new URL(request.url()).pathname === '/api/session' && request.method() === 'POST' && !request.headers().authorization) {
      unauthenticatedSessions++;
    }
  });
  const refresh = tab.waitForRequest((request) => tokenRefresh(new URL(request.url())));
  await tab.goto(`${site}/app/comics`, { waitUntil: 'domcontentloaded' });
  await refresh;
  await tab.getByTestId('account-btn').or(tab.getByTestId('gate-sign-in')).waitFor();
  assert.equal(await tab.getByTestId('account-btn').count(), 1, 'a temporary token refresh failure preserves the signed-in reader');
  assert.equal(unauthenticatedSessions, 0, 'the reader never starts a session without their token');
  await tab.unroute(tokenRefresh);

  const renewed = tab.waitForResponse((response) =>
    new URL(response.url()).pathname === '/api/session' && response.request().method() === 'POST' && response.status() === 200);
  await tab.evaluate(() => window.dispatchEvent(new Event('online')));
  await renewed;
  await tab.reload({ waitUntil: 'domcontentloaded' });
  await tab.getByTestId('open-upload-pipeline-btn').waitFor();
  const rememberedUid = await tab.evaluate(async () => (await import('/src/firebase.ts')).auth.currentUser.uid);
  assert.equal(rememberedUid, uid, 'the same authenticated account survives a direct address and reload');
  await tab.context().close();
}

async function checkDelayedSession(switchAccount) {
  const context = await browser.newContext({ serviceWorkers: 'block', locale: 'en-GB' });
  const name = switchAccount ? 'share-delayed-switch' : 'share-delayed-sign-out';
  await context.addInitScript((reader) => localStorage.setItem('test_reader', reader), name);
  const prepared = Promise.withResolvers();
  const release = Promise.withResolvers();
  const delivered = Promise.withResolvers();
  let firstSession = true;
  await context.route(`${site}/api/session`, async (route) => {
    if (route.request().method() !== 'POST' || !firstSession) return route.continue();
    firstSession = false;
    try {
      // Hold the verified response before Chromium can apply its cookie.
      const authorization = await route.request().headerValue('authorization');
      const response = await fetch(`${site}/api/session`, { method: 'POST', headers: { authorization } });
      assert.equal(response.status, 200);
      prepared.resolve();
      await release.promise;
      await route.fulfill({
        status: response.status, headers: Object.fromEntries(response.headers), body: await response.text(),
      }).catch(() => {}); // Changing accounts may have cancelled this response.
    } catch (error) {
      prepared.reject(error);
      await route.abort().catch(() => {});
    } finally {
      delivered.resolve();
    }
  });
  const tab = await context.newPage();
  const cookie = async () => (await context.cookies(site)).find(({ name }) => name === 'kanapanel_session')?.value;
  let timeout;
  let nextCookie;
  try {
    await tab.goto(`${site}/app/comics`, { waitUntil: 'domcontentloaded' });
    await Promise.all([
      tab.getByTestId('gate-sign-in').click(),
      Promise.race([prepared.promise, new Promise((_, reject) => {
        timeout = setTimeout(() => reject(new Error('The first browser session was never requested')), 20_000);
      })]),
    ]);
    await tab.evaluate(async ({ name, switchAccount }) => {
      const { signOutUser, signInWithGoogle } = await import('/src/firebase.ts');
      if (switchAccount) {
        localStorage.setItem('test_reader', name + '-other');
        await signInWithGoogle();
      } else {
        await signOutUser();
      }
    }, { name, switchAccount });
    if (switchAccount) {
      await tab.getByTestId('account-btn').waitFor();
      nextCookie = await cookie();
      assert.ok(nextCookie, 'the new account has its own session cookie');
    } else {
      await tab.getByTestId('gate-sign-in').waitFor();
    }
  } finally {
    clearTimeout(timeout);
    release.resolve();
  }
  await delivered.promise;
  if (switchAccount) {
    assert.ok((await cookie()) === nextCookie, 'a late response cannot replace the new account’s cookie');
  } else {
    assert.equal(await tab.evaluate(() => fetch('/data/processed/library.json', { cache: 'no-store' }).then(({ status }) => status)), 401,
      'a late response cannot reopen the library after sign-out');
  }
  await context.close();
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
  await openComicFilters(tab);
  await tab.getByTestId('comic-language-picker').selectOption('*');
  await closeComicFilters(tab);
};
/** The Library shows comics other readers shared; the reader's own comics stay in My comics. */
const library = async (tab) => {
  await tab.goto(`${site}/app/library`);
  await tab.getByRole('heading', { name: 'Library', exact: true }).waitFor();
  await showFreeComics(tab);
  await openComicFilters(tab);
  await tab.getByTestId('comic-language-picker').selectOption('*');
  await closeComicFilters(tab);
};
const shareBox = (tab) => tab.getByRole('checkbox', { name: /^Share with other readers/ });
const more = (tab, title) => tab.getByRole('button', { name: 'More about ' + title, exact: true }).first();
async function upload(tab, file, share) {
  await tab.getByTestId('open-upload-pipeline-btn').click();
  await tab.getByLabel('Choose comic files').setInputFiles(file);
  await tab.getByRole('checkbox', { name: /^Save a copy to my account/ }).check();
  assert.equal(await shareBox(tab).isChecked(), false, 'sharing is the choice of the reader each time');
  if (share) await shareBox(tab).check();
  await tab.getByTestId('upload-submit-btn').click();
  await tab.getByTestId('upload-submit-btn').waitFor({ state: 'detached' });
  // Saving replaces the submit button before the account write finishes.
  await tab.getByTestId('upload-pipeline-modal').waitFor({ state: 'detached' });
}

async function verifySmartConsentReset(tab) {
  await tab.getByTestId('open-upload-pipeline-btn').click();
  const smart = tab.getByTestId('upload-tab-local-ocr');
  const rawPage = await sharp({ create: { width: 300, height: 400, channels: 3, background: '#ddd' } }).png().toBuffer();
  await tab.getByLabel('Choose comic files').setInputFiles({ name: 'local-page.png', mimeType: 'image/png', buffer: rawPage });
  await smart.and(tab.locator(':checked')).waitFor();
  assert.equal(await smart.isChecked(), true, 'loose page images default to Smart');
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
  const [{ tab: writer, gallery: initialGallery }, { tab: other, gallery: otherGallery }] = await Promise.all([open('writer'), open('other')]);
  assert.equal(initialGallery.status(), 200, 'a signed-in reader can fetch newly published comics');
  assert.ok((await initialGallery.json()).some((story) => story.editions.some((edition) => edition.slug === slug)));
  const writerAuth = await galleryAuth(initialGallery);
  const otherAuth = await galleryAuth(otherGallery);
  await checkPageSettings(writerAuth);
  step('a new account saves supported page settings and rejects invalid values');
  await checkPersistedSession();
  step('a failed token refresh keeps the bound account and the session renews when the connection returns');
  await checkDelayedSession(false);
  await checkDelayedSession(true);
  step('late session responses do not restore access after sign-out or replace a newer account’s cookie');

  // The bundled gallery is visible before the signed-in profile and published stories load.
  const [gallery] = await Promise.all([
    writer.waitForResponse(response => new URL(response.url()).pathname === '/api/gallery'),
    comics(writer),
  ]);
  assert.equal(gallery.status(), 200, 'the signed-in reader can fetch published stories');
  assert.ok((await gallery.json()).some(story => story.editions.some(edition => edition.slug === slug)),
    'the published Thai edition is in the gallery response');
  await showFreeComics(writer);
  await openComicFilters(writer);
  await writer.getByTestId('comic-language-picker').selectOption('th');
  await closeComicFilters(writer);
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
  await showFreeComics(writer);
  await openComicFilters(writer);
  await writer.getByTestId('comic-language-picker').selectOption('th');
  await closeComicFilters(writer);
  await openComicFilters(writer);
  const collections = writer.getByTestId('comic-collection-picker');
  await collections.selectOption({ label: 'Start with cats' });
  await closeComicFilters(writer);
  const lessons = writer.getByTestId('free-comics').getByRole('listitem');
  await writer.getByTestId('gallery-card-free-hello-cat-th').waitFor();
  assert.equal(await lessons.count(), 6);
  await writer.getByTestId('more-free-comics').click();
  assert.equal(await lessons.count(), 4);
  await writer.getByTestId('free-comics').getByRole('combobox').first().selectOption('0');
  assert.equal(await writer.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  assert.equal(await lessons.first().getAttribute('data-testid'), 'gallery-card-free-hello-cat-th');
  await openComicFilters(writer);
  await writer.getByTestId('comic-tag-picker').selectOption('food');
  await closeComicFilters(writer);
  await writer.getByTestId('gallery-card-free-three-fish-th').waitFor();
  assert.equal(await writer.getByTestId('gallery-card-free-hello-cat-th').count(), 0);
  await writer.getByRole('button', { name: 'Remove tag Food' }).click();
  await writer.getByRole('button', { name: 'Clear collection filter' }).click();
  await comics(writer);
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
  await openComicFilters(writer);
  await writer.getByTestId('comic-tag-picker').selectOption('cats');
  await closeComicFilters(writer);
  await writer.getByText('Private Cat', { exact: true }).first().waitFor();
  await writer.getByRole('button', { name: 'Remove tag Cats' }).click();
  step('the share box is empty for each upload, also after a shared one');

  await comics(other);
  assert.equal(await other.getByText(sharedTitle).count(), 0, 'another reader’s My comics does not hold my shared comic');
  await library(other);
  // Shared comics arrive together, so a second one would be there too
  const sharedRegion = other.getByTestId('community-comics');
  await sharedRegion.getByText(sharedTitle).first().waitFor();
  assert.equal(await other.getByText('Private Cat').count(), 0, 'nobody else sees a comic that is not shared');
  step('another reader sees the shared comic and not the private one');

  // Open and prepare an append on a second device before the first device edits this comic.
  const { tab: stale } = await open('writer');
  await comics(stale);
  await more(stale, 'Private Cat').waitFor();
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
  await writer.getByTestId('library-more-btn').click();
  await writer.getByRole('menuitem', { name: 'Update tags in my library' }).click();
  await writer.getByRole('menuitem', { name: 'Update tags in my library' }).waitFor({ state: 'detached' });
  await writer.getByText('Tags updated', { exact: true }).waitFor();
  const { tab: restored } = await open('writer');
  await comics(restored);
  await more(restored, sharedTitle + ' edited').click();
  await restored.getByTestId('edit-comic-btn').click();
  const restoredForm = restored.getByTestId('edit-comic');
  assert.equal(await restoredForm.getByLabel('School', { exact: true }).isChecked(), false, 'the account remembers the removed tag after retagging');
  assert.equal(await restoredForm.getByLabel(customLabel, { exact: true }).isChecked(), true, 'the account restores the owner’s custom tag on a new device');
  await comics(restored);
  await openComicFilters(restored);
  await restored.getByTestId('comic-tag-picker').selectOption('custom:' + customLabel);
  await restored.getByTestId('comic-filter-sheet').getByText('Advanced search', { exact: true }).click();
  await restored.getByLabel('Name this smart collection').fill('School finds');
  await restored.getByTestId('save-smart-collection').click();
  await closeComicFilters(restored);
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
  await openComicFilters(restored);
  const smartCollections = restored.getByTestId('smart-collection-picker');
  if (!(await smartCollections.isVisible())) await restored.getByTestId('comic-filter-sheet').getByText('Advanced search', { exact: true }).click();
  await smartCollections.selectOption({ label: 'School finds' });
  await restored.getByTestId('comic-filter-sheet').getByText('No comics found.', { exact: true }).waitFor();
  await closeComicFilters(restored);
  step('renaming a saved custom tag updates membership in a smart collection');
  await stale.getByTestId('upload-submit-btn').click();
  const appendReview = stale.getByTestId('import-append-review');
  await appendReview.getByText(sharedTitle + ' edited', { exact: true }).waitFor();
  await appendReview.getByText('Chapter 2', { exact: true }).waitFor();
  assert.equal(await shareBox(stale).isChecked(), false, 'appending never shares a chapter with the community');
  await stale.getByRole('button', { name: 'Add as chapter 2', exact: true }).click();
  await stale.getByTestId('upload-pipeline-modal').waitFor({ state: 'detached' });

  await library(other);
  await more(other, sharedTitle + ' edited').waitFor();
  await openComicFilters(other);
  await other.getByTestId('comic-tag-picker').selectOption('cats');
  await closeComicFilters(other);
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
  assert.equal(fields.chapterCount.integerValue, '1', 'private append leaves the public chapter count unchanged');
  for (const key of ['customTags', 'tagCorrections', 'languageTags', 'removedLanguageTags', 'tagSuggestions', 'tagConfidence', 'comicFingerprints']) {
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

  const ownHeaders = { authorization: writerAuth.authorization };
  const chapterPath = 'users/' + writerAuth.uid + '/series/shared-cat';
  const summaryPath = chapterPath + '/chapters/chapter_0002';
  const panelsPath = chapterPath + '/chapterPanels/chapter_0002';
  const readOwnDoc = async (documentPath) => {
    const response = await fetch(`${documents}/${documentPath}`, { headers: ownHeaders });
    assert.equal(response.status, 200);
    return (await response.json()).fields;
  };
  const chapter = await readOwnDoc(summaryPath);
  const originalChapter = await (await fetch(site + chapter.dataUrl.stringValue, { headers: ownHeaders })).json();
  const { panels: storedPanels } = await readOwnDoc(panelsPath);
  const editedTitle = 'A reader edited this chapter';
  const editedPanel = 'a-reader-edited-this-panel';
  const updateField = (documentPath, field, value) => ({
    update: { name: `${database}/documents/${documentPath}`, fields: { [field]: value } },
    updateMask: { fieldPaths: [field] },
    updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
  });
  storedPanels.arrayValue.values[0].mapValue.fields.panel_id = { stringValue: editedPanel };
  const edits = await fetch(`${documents}:commit`, {
    method: 'POST',
    headers: { ...ownHeaders, 'Content-Type': 'application/json' },
    body: JSON.stringify({ writes: [
      updateField(summaryPath, 'title', { stringValue: editedTitle }),
      updateField(panelsPath, 'panels', storedPanels),
    ] }),
  });
  assert.equal(edits.status, 200, await edits.text());
  await writer.evaluate(async ({ original, dataUrl }) => {
    const { auth } = await import('/src/firebase.ts');
    const { loadOwnComicDetails, publishUserSeriesAndChaptersAtomic } = await import('/src/services/firestoreService.ts');
    const uid = auth.currentUser.uid;
    const slug = 'shared-cat';
    const series = await loadOwnComicDetails(uid, slug);
    await publishUserSeriesAndChaptersAtomic(uid, series, [{
      ...original, panel_count: original.panels.length, data_url: dataUrl, fullPanels: original.panels,
    }], undefined, true, undefined, undefined, true);
  }, { original: originalChapter, dataUrl: chapter.dataUrl.stringValue });
  assert.equal((await readOwnDoc(summaryPath)).title.stringValue, editedTitle);
  assert.equal((await readOwnDoc(panelsPath)).panels.arrayValue.values[0].mapValue.fields.panel_id.stringValue, editedPanel);
  step('replaying an append preserves subsequent edits to its chapter title and panels');

  const cover = `data:image/webp;base64,${(await sharp({ create: {
    width: 30, height: 40, channels: 3, background: '#abc',
  } }).webp().toBuffer()).toString('base64')}`;
  await writer.evaluate(async (coverDataUrl) => {
    const { auth } = await import('/src/firebase.ts');
    const { editComicDetails, loadOwnComicDetails } = await import('/src/services/firestoreService.ts');
    const uid = auth.currentUser.uid;
    const personal = await loadOwnComicDetails(uid, 'shared-cat');
    await editComicDetails(uid, {
      ...personal,
      language: 'ko',
      identification: {
        metadata: { language: 'ko', series: 'Private series label' },
        manual: ['language', 'series'],
        coverDataUrl,
      },
    }, true);
  }, cover);
  const readPrivate = () => fetch(privateComicUrl, { headers: { authorization: writerAuth.authorization } })
    .then((response) => response.json()).then((document) => document.fields);
  const beforePublicEdit = await readPrivate();
  assert.equal(beforePublicEdit.language.stringValue, 'ko');
  assert.equal(beforePublicEdit.identificationCover.stringValue, cover);
  await writer.evaluate(async (id) => {
    const { auth } = await import('/src/firebase.ts');
    const { editComicDetails, loadCommunitySeriesPage } = await import('/src/services/firestoreService.ts');
    const community = (await loadCommunitySeriesPage()).items.find((comic) => comic.series_slug === id);
    await editComicDetails(auth.currentUser.uid, {
      ...community,
      description: 'An updated public description',
      language: 'ar',
      identification: { metadata: { series: 'Public imitation' } },
    });
  }, sharedId);
  const afterPublicEdit = await readPrivate();
  assert.equal(afterPublicEdit.description.stringValue, 'An updated public description');
  for (const field of ['identification', 'identificationCover', 'language', 'coverImageUrl']) {
    assert.deepEqual(afterPublicEdit[field], beforePublicEdit[field], `a public listing edit preserves private ${field}`);
  }
  step('editing a public listing preserves the owner’s private language, identification and cover');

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
    const sheet = tab.getByTestId('upload-pipeline-modal');
    await sheet.getByText('Edit details', { exact: true }).click();
    assert.equal(await sheet.getByLabel('Title', { exact: true }).inputValue(), 'แมวทดสอบ');
    const chapter = sheet.getByLabel('Chapter', { exact: true });
    const volume = sheet.getByLabel('Volume', { exact: true });
    assert.equal(await chapter.inputValue(), '3');
    assert.equal(await volume.inputValue(), '2');
    await chapter.fill('4');
    await volume.fill('7');
    await sheet.getByRole('radio', { name: /^Show the pages/ }).check();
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
  await grouped.getByTestId('upload-pipeline-modal').waitFor({ state: 'detached' });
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
  const indexedHash = savedSeriesFields.comicFingerprints.arrayValue.values[0].stringValue;
  assert.match(indexedHash, /^sha256-v1:[0-9a-f]{64}$/);
  const lookupFingerprint = (authorization) => fetch(`${documents}/users/${groupedAuth.uid}:runQuery`, {
    method: 'POST',
    headers: { authorization, 'Content-Type': 'application/json' },
    body: JSON.stringify({ structuredQuery: {
      from: [{ collectionId: 'series' }],
      where: { compositeFilter: { op: 'AND', filters: [
        { fieldFilter: { field: { fieldPath: 'ownerId' }, op: 'EQUAL', value: { stringValue: groupedAuth.uid } } },
        { fieldFilter: { field: { fieldPath: 'comicFingerprints' }, op: 'ARRAY_CONTAINS', value: { stringValue: indexedHash } } },
      ] } },
    } }),
  });
  const ownLookup = await lookupFingerprint(groupedAuth.authorization);
  assert.equal(ownLookup.status, 200, 'the owner can search a saved fingerprint');
  const matches = (await ownLookup.json()).filter((row) => row.document);
  assert.deepEqual(matches.map((row) => row.document.fields.seriesSlug.stringValue), [imported.seriesSlug]);
  const foreignLookup = await lookupFingerprint(otherAuth.authorization);
  assert.equal(foreignLookup.status, 403, 'another account cannot search private comic fingerprints');
  delete savedSeriesFields.identification;
  delete savedSeriesFields.identificationCover;
  delete savedSeriesFields.comicFingerprints;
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
  const duplicateNotice = reopened.getByText('This file is already in your library.', { exact: true });
  await duplicateNotice.waitFor();
  const duplicateReview = duplicateNotice.locator('..');
  await duplicateReview.getByText('แมวทดสอบ', { exact: true }).waitFor();
  assert.equal(await reopened.getByTestId('upload-submit-btn').isEnabled(), false);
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
