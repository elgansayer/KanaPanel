// Reproduce export from a paginated test account, including filters and offline recovery.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { chromium } from 'playwright-core';
import { ephemeralTestPort, startedTestServer } from './serverPort.mjs';

const port = await ephemeralTestPort();
const site = `http://127.0.0.1:${port}`;
const { projectId, firestoreDatabaseId } = JSON.parse(fs.readFileSync('firebase-applet-config.json', 'utf8'));
assert.match(projectId, /^demo-/);
const database = `projects/${projectId}/databases/${firestoreDatabaseId}`;
fs.mkdirSync('data/processed', { recursive: true });
fs.writeFileSync('data/processed/library.json', JSON.stringify({ default_series: '', series: [] }));
const server = spawn('npx', ['tsx', 'server.ts'], {
  env: { ...process.env, PORT: String(port), NODE_ENV: 'development', DISABLE_HMR: 'true',
    FIREBASE_AUTH_EMULATOR_HOST: '127.0.0.1:9099', VITE_FIREBASE_EMULATORS: 'true' },
  stdio: ['ignore', 'pipe', 'pipe'], detached: true,
});
let serverLog = '';
for (const stream of [server.stdout, server.stderr]) stream.on('data', (data) => { serverLog += data; });
const browser = await chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome' });
async function seed(uid, mark = 'Synthetic example') {
  const rows = Array.from({ length: 32 }, (_, index) => ({
    id: `synthetic-${index}`,
    ownerId: uid,
    kind: index % 2 === 0 ? 'word' : 'sentence',
    lang: index < 30 ? 'ja' : 'th',
    kana: index < 30 ? `とうだい ${index}！` : `ท่าเรือ ${index}`,
    originalJp: index < 30 ? `灯台 ${index}！` : `ท่าเรือ ${index}`,
    romaji: '',
    translation: `${mark} ${index}`,
    seriesTitle: 'Lighthouse fixture',
    chapterTitle: 'Synthetic context',
    savedAt: Date.UTC(2026, 11, 29, 9, index),
  }));
  const response = await fetch(`http://127.0.0.1:8085/v1/${database}/documents:commit`, {
    method: 'POST',
    headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
    body: JSON.stringify({ writes: rows.map((row) => ({
      update: {
        name: `${database}/documents/users/${uid}/island/${row.id}`,
        fields: Object.fromEntries(Object.entries(row).map(([key, value]) => [
          key, typeof value === 'number' ? { integerValue: String(value) } : { stringValue: value },
        ])),
      },
    })) }),
  });
  assert.ok(response.ok, await response.text());
}

try {
  await startedTestServer(site, port, server, () => serverLog);
  const context = await browser.newContext({ locale: 'en-GB', viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  await context.addInitScript(() => localStorage.setItem('test_reader', 'island-export'));
  const tab = await context.newPage();
  await tab.goto(site + '/app');
  await tab.getByTestId('gate-sign-in').click();
  await tab.getByTestId('account-btn').waitFor();
  const uid = await tab.evaluate(async () => {
    const { auth } = await import('/src/firebase.ts');
    return auth.currentUser.uid;
  });
  await seed(uid);
  await tab.goto(site + '/app/island');
  const exported = [];
  const elapsed = [];
  tab.on('download', (download) => exported.push(download.suggestedFilename()));
  const open = () => tab.getByTestId('island-export-btn').click();
  const dialog = tab.getByTestId('island-export');
  async function file(name) {
    await open();
    const started = performance.now();
    const [download] = await Promise.all([
      tab.waitForEvent('download'),
      dialog.getByRole('button', { name }).click(),
    ]);
    const contents = fs.readFileSync(await download.path(), 'utf8');
    elapsed.push(`${download.suggestedFilename()} ${Math.round(performance.now() - started)} ms`);
    await dialog.waitFor({ state: 'detached' });
    return { name: download.suggestedFilename(), contents };
  }

  const more = tab.getByTestId('island-load-more-btn');
  await more.waitFor();
  const search = tab.getByRole('searchbox', { name: 'Search Language Island' });
  await search.fill('Synthetic example 0');
  await tab.getByText('Nothing matches.', { exact: true }).waitFor();
  await more.click();
  await tab.getByText('Synthetic example 0', { exact: true }).waitFor();
  await search.clear();
  console.log('ok - an empty loaded search can keep paging to reach an older saved item');

  await tab.getByRole('tab', { name: /^Words/ }).click();
  await tab.locator('#island-language').selectOption('ja');
  await open();
  await dialog.getByText('All (32)', { exact: true }).waitFor();
  assert.match(await dialog.getByTestId('island-export-csv').innerText(), /All languages/);
  assert.match(await dialog.getByTestId('island-export-pack').innerText(), /Japanese/);
  assert.doesNotMatch(await dialog.getByTestId('island-export-pack').innerText(), /All languages/);
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  const japanese = await file(/^Island pack/);
  assert.equal(japanese.name, 'kanapanel.island-pack.json');
  const pack = JSON.parse(japanese.contents);
  assert.deepEqual([pack.language, pack.version], ['ja', 1]);
  assert.equal(pack.islands.flatMap((island) => island.items).length, 30);
  assert.ok(pack.islands[0].items.some((item) => item.kind === 'sentence'));
  const csv = await file(/^CSV/);
  assert.equal(csv.contents.split('\n').length, 33);
  assert.match(csv.contents, /Synthetic example 31/);
  const anki = await file(/^Anki/);
  assert.match(anki.contents, /Synthetic example 0/);
  assert.doesNotMatch(anki.contents, /Synthetic example 31/);
  console.log('ok - export reads all cloud pages and both kinds, and preserves Island Pack and Anki language scope');

  await context.setOffline(true);
  await open();
  await dialog.getByRole('button', { name: /^Island pack/ }).click();
  await dialog.getByRole('alert').filter({ hasText: 'The export could not be made.' }).waitFor({ timeout: 45_000 });
  assert.equal(exported.length, 3, 'offline cloud failure makes no partial download');
  await context.setOffline(false);
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  assert.deepEqual(JSON.parse((await file(/^Island pack/)).contents).islands, pack.islands);
  console.log('ok - offline failure writes no file and reconnecting exports the same complete Island');

  const otherUid = await tab.evaluate(async () => {
    const { auth, signInWithGoogle, signOutUser } = await import('/src/firebase.ts');
    await signOutUser();
    localStorage.setItem('test_reader', 'another-island-export');
    await signInWithGoogle();
    return auth.currentUser.uid;
  });
  assert.notEqual(otherUid, uid);
  await seed(otherUid, 'Second reader example');
  // Use app navigation to remount the Island without clearing the previous reader's in-memory controls.
  await tab.getByRole('button', { name: /^My comics$/ }).first().click();
  await tab.getByRole('button', { name: /^Island/ }).first().click();
  await tab.getByText('Second reader example 31', { exact: true }).waitFor();
  assert.equal(await tab.locator('#island-language').inputValue(), '');
  await open();
  assert.match(await dialog.getByTestId('island-export-pack').innerText(), /All languages/);
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  const otherCsv = (await file(/^CSV/)).contents;
  assert.match(otherCsv, /Second reader example 31/);
  assert.doesNotMatch(otherCsv, /Synthetic example/);
  console.log('ok - switching readers clears the language scope and exports only that reader’s Island');
  console.log(`local Chrome and Firestore export, button to saved file: ${elapsed.join(', ')}`);
} finally {
  await browser.close();
  try {
    process.kill(-server.pid);
  } catch (error) {
    if (error.code !== 'ESRCH') throw error;
  }
}
