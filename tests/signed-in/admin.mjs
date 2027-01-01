// Administrators see and remove every uploaded comic, and nobody else can. Run with `npm run test:signed-in admin`.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { zipSync } from 'fflate';
import { chromium } from 'playwright-core';
import sharp from 'sharp';

const PORT = 3065;
const site = `http://127.0.0.1:${PORT}`;
const OWNER = 'admin-owner@example.com';
const { projectId, firestoreDatabaseId } = JSON.parse(fs.readFileSync('firebase-applet-config.json', 'utf8'));
const documents = `http://127.0.0.1:8085/v1/projects/${projectId}/databases/${firestoreDatabaseId}/documents`;
const step = (text) => console.log(`ok - ${text}`);

fs.mkdirSync('data/processed', { recursive: true });
fs.writeFileSync('data/processed/library.json', JSON.stringify({ default_series: '', series: [] }));
fs.writeFileSync('.env', 'GEMINI_API_KEY=server-test-key-000000000000\nGOOGLE_GEMINI_BASE_URL=http://127.0.0.1:9\n');
const server = spawn('npx', ['tsx', 'server.ts'], {
  env: { ...process.env, ADMIN_EMAILS: OWNER, PORT: String(PORT), NODE_ENV: 'development', DISABLE_HMR: 'true', FIREBASE_AUTH_EMULATOR_HOST: '127.0.0.1:9099', VITE_FIREBASE_EMULATORS: 'true' },
  stdio: ['ignore', 'pipe', 'pipe'],
  detached: true,
});
let serverLog = '';
for (const stream of [server.stdout, server.stderr]) stream.on('data', (d) => (serverLog += d));
const browser = await chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome' });

/** A comic with one panel, as the pipeline makes it. */
async function comic(slug, title) {
  const image = await sharp({ create: { width: 300, height: 400, channels: 3, background: '#ddd' } }).webp().toBuffer();
  const chapter = { chapter_id: 'chapter_0001', chapter_number: 1, title: 'Chapter 1' };
  const json = (value) => Buffer.from(JSON.stringify({ format_version: 1, ...value }));
  const panel = { panel_id: `${slug}_p001`, page_number: 1, panel_index: 1, is_panel_cut: true, image_url: 'panel_001.webp', dialogues: [{ id: 'd1', original_jp: 'こんにちは', spaced_kana: 'こんにちは', translation_en: `Hello from ${title}`, tokens: [] }] };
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
  await context.addInitScript((reader) => localStorage.setItem('test_reader', reader), `admin-${name}`);
  const tab = await context.newPage();
  await tab.goto(`${site}/app`);
  await tab.getByTestId('gate-sign-in').click();
  await tab.getByTestId('account-btn').waitFor();
  return tab;
}
const comics = async (tab) => {
  await tab.goto(`${site}/app/comics`);
  await tab.getByTestId('open-upload-pipeline-btn').waitFor();
};
async function upload(tab, file, share) {
  await comics(tab);
  await tab.getByTestId('open-upload-pipeline-btn').click();
  await tab.getByLabel('Choose comic files').setInputFiles(file);
  await tab.getByRole('checkbox', { name: /^Save a copy to my account/ }).check();
  if (share) await tab.getByRole('checkbox', { name: /^Share with other readers/ }).check();
  await tab.getByTestId('upload-submit-btn').click();
  await tab.getByTestId('upload-submit-btn').waitFor({ state: 'detached' });
  // Saving replaces the submit button before the account write finishes.
  await tab.getByTestId('upload-pipeline-modal').waitFor({ state: 'detached' });
}
const openAdmin = async (tab) => {
  await tab.goto(`${site}/admin`);
  await tab.getByTestId('admin-view').waitFor();
};
const row = (tab, title) => tab.getByTestId('admin-comic-row').filter({
  has: tab.getByRole('heading', { name: title, exact: true }),
});
const uploadCounts = (tab) => Promise.all(['Shared uploads', 'Private uploads'].map(async (label) =>
  Number(await tab.getByTestId('admin-comics').locator('dl > div').filter({ hasText: label }).locator('dd').textContent())
));
/** Asks the server and the database as the reader of this tab. */
const ask = (tab, method, address, body) =>
  tab.evaluate(async ([method, address, body]) => {
    const token = await (await import('/src/firebase.ts')).auth.currentUser.getIdToken();
    const res = await fetch(address, { method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body });
    return { status: res.status, text: await res.text() };
  }, [method, address, body]);
const person = (email) => `${documents}/admins/${encodeURIComponent(email)}`;
const refused = async (tab, method, address, why, body) => assert.equal((await ask(tab, method, address, body)).status, 403, why);

let failed = false;
try {
  for (let i = 0; ; i += 1) {
    if (await fetch(`${site}/api/health`).then((r) => r.ok, () => false)) break;
    assert.ok(i < 120, `the server did not start:\n${serverLog}`);
    await new Promise((r) => setTimeout(r, 500));
  }
  // What `npm run deploy:rules` does for everybody in ADMIN_EMAILS
  const seeded = await fetch(person(OWNER), {
    method: 'PATCH',
    headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
    body: '{"fields":{"owner":{"booleanValue":true}}}',
  });
  assert.equal(seeded.status, 200);
  const [writer, other, owner] = await Promise.all([open('writer'), open('other'), open('owner')]);
  await openAdmin(owner);
  const beforeUploads = await uploadCounts(owner);
  await upload(writer, await comic('shared-cat', 'Shared Cat'), true);
  await upload(writer, await comic('private-cat', 'Private Cat'), false);

  // --- A normal reader ---
  await openAdmin(other);
  await other.getByText('Only administrators can open this page.').waitFor();
  assert.equal(await other.getByTestId('admin-comics').count(), 0);
  await other.getByTestId('account-btn').click();
  await other.getByTestId('open-account').waitFor();
  assert.equal(await other.getByTestId('open-admin').count(), 0, 'the menu does not name a page that is closed');
  await other.keyboard.press('Escape');
  assert.equal((await fetch(`${site}/api/admin/comics`)).status, 401);
  assert.equal((await fetch(`${site}/api/admin/users`)).status, 401);
  assert.equal((await fetch(`${site}/api/admin/ai-costs`)).status, 401);
  await refused(other, 'GET', '/api/admin/ai-costs', 'readers cannot see AI costs');
  await refused(other, 'GET', '/api/admin/users', 'readers cannot list accounts');

  // --- The owner ---
  await owner.goto(`${site}/app`);
  await owner.getByTestId('account-btn').click();
  await owner.getByTestId('open-admin').click();
  await owner.waitForURL(`${site}/admin`);
  await owner.getByRole('heading', { name: 'Daily totals' }).waitFor();
  const costs = await ask(owner, 'GET', '/api/admin/ai-costs');
  assert.equal(costs.status, 200);
  assert.equal(Array.isArray(JSON.parse(costs.text).days), true);
  await owner.getByRole('button', { name: 'Refresh AI costs' }).click();
  await owner.getByRole('heading', { name: 'Daily totals' }).waitFor();
  assert.equal(await owner.getByRole('link', { name: 'Open PostHog EU' }).getAttribute('href'), 'https://eu.posthog.com/');
  await owner.getByRole('button', { name: 'Load accounts' }).click();
  await owner.getByText('admin-writer@example.com', { exact: true }).waitFor();
  const accounts = await ask(owner, 'GET', '/api/admin/users');
  assert.equal(accounts.status, 200);
  const writerAccount = JSON.parse(accounts.text).users.find(({ email }) => email === 'admin-writer@example.com');
  assert.deepEqual(Object.keys(writerAccount).sort(), ['createdAt', 'disabled', 'email', 'lastSignInAt', 'uid']);
  assert.equal((await ask(owner, 'GET', '/api/admin/users?pageToken=a&pageToken=b')).status, 400);

  await row(owner, 'Private Cat').getByText(/Uploaded by admin-writer@example\.com/).waitFor();
  await row(owner, 'Private Cat').getByText('Private · 1 chapter').waitFor();
  await row(owner, 'Shared Cat').getByText('Shared with other readers · 1 chapter').waitFor();
  assert.equal(await row(owner, 'Shared Cat').count(), 1, 'a shared comic is listed once');
  assert.deepEqual(await uploadCounts(owner), beforeUploads.map((count) => count + 1));
  await owner.getByLabel('Search by title, author or uploader').fill('private');
  await row(owner, 'Shared Cat').waitFor({ state: 'detached' });
  await owner.getByLabel('Search by title, author or uploader').fill('');
  await owner.getByLabel('Show', { exact: true }).selectOption('shared');
  await row(owner, 'Private Cat').waitFor({ state: 'detached' });
  await owner.getByLabel('Show', { exact: true }).selectOption('all');
  step('the owner sees private and shared uploads, and who uploaded them');

  await row(owner, 'Private Cat').getByRole('button', { name: 'Look at Private Cat' }).click();
  const comicWindow = owner.getByTestId('admin-comic');
  await comicWindow.getByText('Chapter 1, 1 panel').click();
  await comicWindow.getByText('Hello from Private Cat').waitFor();
  await comicWindow.getByText('Every picture file of this upload').click();
  await comicWindow.getByRole('img', { name: 'Picture 1 of 1' }).scrollIntoViewIfNeeded();
  await owner.waitForFunction(() => [...document.querySelectorAll('[data-testid="admin-comic"] img')].filter((el) => el.naturalWidth > 0).length === 2);
  const files = new URL(await comicWindow.getByRole('img', { name: 'Picture 1 of 1' }).getAttribute('src'), site).pathname.split('/').slice(3, 5).join('/');
  step('the words and pictures of a private comic open');

  const everything = [
    ['GET', `${site}/api/admin/comics`, 'the list is closed'],
    ['GET', `${site}/api/admin/comics/${files}`, 'the pictures are closed'],
    ['DELETE', `${site}/api/admin/comics/${files}`, 'only administrators delete'],
    ['GET', person(OWNER), 'nobody can look up who is an administrator'],
    ['GET', `${documents}/admins`, 'the list of administrators is closed'],
  ];
  for (const [method, address, why] of everything) await refused(other, method, address, why);
  const promote = (by, email) => JSON.stringify({
    writes: [{
      update: { name: `projects/${projectId}/databases/${firestoreDatabaseId}/documents/admins/${email}`, fields: { addedBy: { stringValue: by } } },
      updateTransforms: [{ fieldPath: 'addedAt', setToServerValue: 'REQUEST_TIME' }],
      currentDocument: { exists: false },
    }],
  });
  await refused(other, 'POST', `${documents}:commit`, 'nobody makes themselves an administrator', promote('admin-other@example.com', 'admin-other@example.com'));
  await refused(owner, 'POST', `${documents}:commit`, 'an administrator cannot add somebody in the name of another', promote('admin-other@example.com', 'somebody@example.com'));
  step('a normal reader is refused by the page, the server and the database');

  // --- Another administrator ---
  await owner.keyboard.press('Escape');
  await comicWindow.waitFor({ state: 'detached' });
  const people = owner.getByTestId('admin-people');
  await people.getByText('Owner. Cannot be removed. This is you.').waitFor();
  const address = owner.getByLabel('Google address of a new administrator');
  await address.fill('not an address');
  await owner.getByRole('button', { name: 'Make administrator' }).click();
  await people.getByRole('alert').getByText('Enter a whole email address').waitFor();
  await address.fill(' Admin-Other@Example.com ');
  await owner.getByRole('button', { name: 'Make administrator' }).click();
  await people.getByText('admin-other@example.com is an administrator now.').waitFor();
  await people.getByText(`Added by ${OWNER}`).waitFor();

  await openAdmin(other);
  await row(other, 'Private Cat').waitFor();
  await refused(other, 'GET', '/api/admin/users', 'only owners can list accounts');
  assert.equal(await other.getByRole('heading', { name: 'Reader accounts' }).count(), 0);
  assert.equal(await other.getByTestId('cloud-convert-all-btn').count(), 0, 'the owner pays for converting everything');
  assert.equal(await owner.getByTestId('cloud-convert-all-btn').count(), 1);
  const quota = JSON.parse((await ask(other, 'GET', `${site}/api/upload/quota`)).text);
  assert.notEqual(quota.isAdmin, true, 'an added administrator pays for AI like everybody else');
  await refused(other, 'DELETE', person(OWNER), 'nobody removes an owner');
  await refused(other, 'DELETE', person('admin-other@example.com'), 'nobody removes themselves by mistake');
  step('an added administrator sees everything, without free AI, and cannot remove the owner');

  await other.evaluate(() => (document.documentElement.style.fontSize = '32px'));
  assert.equal(await other.evaluate(() => Math.max(0, document.documentElement.scrollWidth - innerWidth)), 0, 'large text fits');
  await row(other, 'Shared Cat').getByRole('button').click();
  const otherWindow = other.getByTestId('admin-comic');
  await otherWindow.getByTestId('admin-unshare').click();
  assert.equal(await otherWindow.evaluate((el) => Math.max(0, el.scrollWidth - el.clientWidth)), 0, 'large text fits in the window');
  await otherWindow.getByTestId('admin-unshare-yes').click();
  await other.getByText('Shared Cat is not shared any more.').waitFor();
  await row(other, 'Shared Cat').getByText('Private · 1 chapter').waitFor();
  await row(other, 'Private Cat').getByRole('button').click();
  await otherWindow.getByTestId('admin-delete').click();
  await otherWindow.getByTestId('admin-delete-yes').click();
  await other.getByText('Private Cat was deleted.').waitFor();
  await openAdmin(owner);
  await row(owner, 'Shared Cat').getByText('Private · 1 chapter').waitFor();
  assert.equal(await row(owner, 'Private Cat').count(), 0);
  assert.equal(fs.existsSync(`data/uploads/${files}`), false, 'the files are gone from the server');
  step('an administrator stops the sharing of one comic and deletes another, with text of 200%');

  await owner.getByRole('button', { name: 'Remove admin-other@example.com' }).click();
  await owner.getByTestId('admin-remove-yes').click();
  await owner.getByText('admin-other@example.com is not an administrator any more.').waitFor();
  await refused(other, 'GET', `${site}/api/admin/comics`, 'the rights end at once');
  await openAdmin(other);
  await other.getByText('Only administrators can open this page.').waitFor();
  step('a removed administrator has no rights any more');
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
