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
const comics = async (tab) => {
  await tab.goto(`${site}/app/comics`);
  await tab.getByTestId('open-upload-pipeline-btn').waitFor();
  // The fixtures have no dialogue, so a single-language filter hides them.
  await tab.getByTestId('comic-language-picker').selectOption('*');
};
const shareBox = (tab) => tab.getByRole('checkbox', { name: /^Share with other readers/ });
async function upload(tab, file, share) {
  await tab.getByTestId('open-upload-pipeline-btn').click();
  await tab.getByTestId('upload-tab-python-folder').click();
  await tab.getByLabel('Select a comic .zip, or processed JSON and image files').setInputFiles(file);
  assert.equal(await shareBox(tab).isChecked(), false, 'sharing is the choice of the reader each time');
  if (share) await shareBox(tab).check();
  await tab.getByTestId('upload-submit-btn').click();
  await tab.getByTestId('upload-submit-btn').waitFor({ state: 'detached' });
}

let failed = false;
try {
  for (let i = 0; ; i += 1) {
    if (await fetch(`${site}/api/health`).then((r) => r.ok, () => false)) break;
    assert.ok(i < 120, `the server did not start:\n${serverLog}`);
    await new Promise((r) => setTimeout(r, 500));
  }
  const [writer, other] = await Promise.all([open('writer'), open('other')]);

  await comics(writer);
  await upload(writer, await comic('shared-cat', 'Shared Cat'), true);
  await comics(writer);
  await upload(writer, await comic('private-cat', 'Private Cat'), false);
  await comics(writer);
  await writer.getByText('Private Cat').first().waitFor();
  step('the share box is empty for each upload, also after a shared one');

  await comics(other);
  // Shared comics arrive together, so a second one would be there too
  await other.getByRole('region', { name: 'Shared by other readers' }).getByText('Shared Cat').first().waitFor();
  assert.equal(await other.getByText('Private Cat').count(), 0, 'nobody else sees a comic that is not shared');
  step('another reader sees the shared comic and not the private one');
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
