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
    kana: index < 30 ? `とうだい ${index}！` : `เรือ มา ${index}`,
    originalJp: index < 30 ? `灯台 ${index}！` : `เรือมา ${index}`,
    romaji: index < 30 ? '' : `ruea ma ${index}`,
    translation: `${mark} ${index}`,
    seriesTitle: 'Lighthouse fixture',
    chapterTitle: 'Synthetic context',
    savedAt: Date.UTC(2026, 11, 29, 9, index < 30 ? index : index - 60),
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
  const context = await browser.newContext({
    locale: 'en-GB', viewport: { width: 320, height: 480 }, isMobile: true, hasTouch: true, serviceWorkers: 'block',
  });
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
  const exportButton = tab.getByRole('banner').getByRole('button', { name: 'Export', exact: true });
  const open = () => exportButton.click();
  const dialog = tab.getByTestId('island-export');
  const languageFilter = dialog.getByLabel('Language', { exact: true });
  async function file(format, { language, alreadyOpen = false } = {}) {
    const started = performance.now();
    if (!alreadyOpen) await open();
    if (language) await languageFilter.selectOption(language);
    const [download] = await Promise.all([
      tab.waitForEvent('download'),
      dialog.getByTestId(`island-export-${format}`).click(),
    ]);
    const contents = fs.readFileSync(await download.path(), 'utf8');
    elapsed.push(`${download.suggestedFilename()} ${Math.round(performance.now() - started)} ms`);
    await dialog.waitFor({ state: 'detached' });
    return { name: download.suggestedFilename(), contents };
  }

  const more = tab.getByTestId('island-load-more-btn');
  await more.waitFor();
  const title = tab.getByRole('heading', { name: 'Language Island', exact: true });
  const quiz = tab.getByRole('button', { name: 'Quiz', exact: true });
  await tab.evaluate(() => document.fonts.ready);
  const [titleBox, quizBox] = await Promise.all([title.boundingBox(), quiz.boundingBox()]);
  assert.ok(titleBox && quizBox, 'the title and Quiz are visible');
  assert.ok(await title.evaluate((heading) => {
    const text = document.createRange();
    text.selectNodeContents(heading);
    return text.getClientRects().length === 1;
  }), 'the English title fits on one line');
  assert.ok(Math.abs(titleBox.y + titleBox.height / 2 - quizBox.y - quizBox.height / 2) <= 1, 'Quiz is centered beside the title');
  assert.ok(titleBox.x + titleBox.width <= quizBox.x && quizBox.x + quizBox.width <= 320, 'the title and Quiz fit side by side');
  assert.equal(await tab.getByTestId('island-export-btn').count(), 1, 'there is one Export action');
  await quiz.click();
  assert.equal(await quiz.getAttribute('aria-pressed'), 'true');
  await quiz.click();
  assert.equal(await quiz.getAttribute('aria-pressed'), 'false');
  console.log('ok - at 320 × 480, Quiz stays beside the title and Export is in the top bar');
  assert.equal(await tab.locator('#island-language').count(), 0, 'older-only Thai is outside the loaded first page');
  await open();
  await languageFilter.locator('option[value="th"]').waitFor({ state: 'attached' });
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  assert.equal(await exportButton.evaluate((button) => document.activeElement === button), true);
  const search = tab.getByRole('searchbox', { name: 'Search Language Island' });
  await search.fill('Synthetic example 0');
  await tab.getByText('Nothing matches.', { exact: true }).waitFor();
  await more.click();
  const answer = tab.getByText('Synthetic example 0', { exact: true });
  await answer.waitFor({ state: 'attached' });
  assert.equal(await answer.isVisible(), false, 'the saved result follows the reader translation setting');
  await tab.getByTestId('island-list').getByRole('button', { name: 'Reveal translation', exact: true }).click();
  await answer.waitFor();
  await search.clear();
  console.log('ok - an empty loaded search can keep paging to reach an older saved item');

  await tab.getByRole('tab', { name: /^Words/ }).click();
  await tab.locator('#island-language').selectOption('ja');
  await open();
  await dialog.getByText('All (32)', { exact: true }).waitFor();
  await languageFilter.locator('option[value="th"]').waitFor({ state: 'attached' });
  await languageFilter.selectOption('ja');
  assert.match(await dialog.getByTestId('island-export-csv').innerText(), /All languages/);
  assert.match(await dialog.getByTestId('island-export-pack').innerText(), /Japanese \(日本語\) \(30\)/);
  assert.doesNotMatch(await dialog.getByTestId('island-export-pack').innerText(), /All languages/);
  const japanese = await file('pack', { alreadyOpen: true });
  assert.equal(japanese.name, 'kanapanel.island-pack.json');
  const pack = JSON.parse(japanese.contents);
  assert.deepEqual([pack.language, pack.version], ['ja', 1]);
  assert.equal(pack.islands.flatMap((island) => island.items).length, 30);
  assert.ok(pack.islands[0].items.some((item) => item.kind === 'sentence'));
  const csv = await file('csv', { language: 'ja' });
  assert.equal(csv.contents.split('\n').length, 33);
  assert.match(csv.contents, /Synthetic example 31/);
  const anki = await file('anki', { language: 'ja' });
  assert.match(anki.contents, /Synthetic example 0/);
  assert.doesNotMatch(anki.contents, /Synthetic example 31/);
  const thai = await file('study-pack', { language: 'th' });
  assert.equal(thai.name, 'kanapanel-th.v2.island-pack.json');
  const thaiPack = JSON.parse(thai.contents);
  assert.deepEqual([thaiPack.language, thaiPack.version], ['th', 2]);
  assert.deepEqual(thaiPack.islands[0].items.map(({ text, forms, translation }) => [
    text, forms.spaced.text, forms.latin.tag, forms.latin.text, translation.en
  ]), [30, 31].map((index) => [
    `เรือมา ${index}`, `เรือ มา ${index}`, 'th-Latn', `ruea ma ${index}`, `Synthetic example ${index}`
  ]));
  if (process.env.KANAPANEL_TEST_THAI_EXPORT) fs.writeFileSync(process.env.KANAPANEL_TEST_THAI_EXPORT, thai.contents);
  console.log('ok - opening Export discovers older-only Thai and complete counts. CSV, Anki, v1 and v2 obey their displayed scopes');

  await context.setOffline(true);
  await open();
  await dialog.getByRole('alert').filter({ hasText: 'The export could not be made.' }).waitFor({ timeout: 45_000 });
  assert.equal(await dialog.getByTestId('island-export-pack').getAttribute('aria-disabled'), 'true');
  assert.equal(exported.length, 4, 'offline cloud failure makes no partial download');
  await context.setOffline(false);
  await dialog.getByRole('button', { name: 'Try again', exact: true }).click();
  assert.deepEqual(JSON.parse((await file('pack', { language: 'ja', alreadyOpen: true })).contents).islands, pack.islands);
  console.log('ok - offline failure writes no file and reconnecting exports the same complete Island');

  await open();
  await languageFilter.selectOption('th');
  const otherUid = await tab.evaluate(async () => {
    const { auth, signInWithGoogle, signOutUser } = await import('/src/firebase.ts');
    await signOutUser();
    localStorage.setItem('test_reader', 'another-island-export');
    await signInWithGoogle();
    return auth.currentUser.uid;
  });
  assert.notEqual(otherUid, uid);
  await dialog.waitFor({ state: 'detached' });
  await seed(otherUid, 'Second reader example');
  // Use app navigation to remount the Island without clearing the previous reader's in-memory controls.
  await tab.getByRole('button', { name: /^My comics$/ }).first().click();
  await tab.getByRole('button', { name: /^Island/ }).first().click();
  const secondReaderAnswer = tab.getByText('Second reader example 29', { exact: true });
  await secondReaderAnswer.waitFor({ state: 'attached' });
  assert.equal(await secondReaderAnswer.isVisible(), false, 'the second reader’s translation starts hidden');
  await tab.getByRole('article').filter({ has: secondReaderAnswer })
    .getByRole('button', { name: 'Reveal translation', exact: true }).click();
  await secondReaderAnswer.waitFor();
  assert.equal(await tab.getByText('Synthetic example 29', { exact: true }).count(), 0);
  await open();
  await languageFilter.locator('option[value="th"]').waitFor({ state: 'attached' });
  assert.equal(await languageFilter.inputValue(), '');
  assert.match(await dialog.getByTestId('island-export-pack').innerText(), /All languages/);
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  const otherCsv = (await file('csv')).contents;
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
