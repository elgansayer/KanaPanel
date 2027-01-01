// With "Text you can select" on, a reader line is one unbroken text run that copies in reading order,
// including right to left, while KanaPanel's own word buttons and controls still work.
// Run with `npm run test:signed-in selectable`.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { chromium } from 'playwright-core';
import { enlargeText, fits } from './largeText.mjs';

const PORT = 3066;
const site = `http://127.0.0.1:${PORT}`;
const { projectId, firestoreDatabaseId } = JSON.parse(fs.readFileSync('firebase-applet-config.json', 'utf8'));
const users = `http://127.0.0.1:8085/v1/projects/${projectId}/databases/${firestoreDatabaseId}/documents/users`;
const step = (text) => console.log(`ok - ${text}`);

fs.mkdirSync('data/processed', { recursive: true });
fs.writeFileSync('data/processed/library.json', JSON.stringify({ default_series: '', series: [] }));
fs.writeFileSync('.env', 'GEMINI_API_KEY=server-test-key-000000000000\nGOOGLE_GEMINI_BASE_URL=http://127.0.0.1:9\n');
const server = spawn('npx', ['tsx', 'server.ts'], {
  env: { ...process.env, PORT: String(PORT), NODE_ENV: 'development', DISABLE_HMR: 'true', FIREBASE_AUTH_EMULATOR_HOST: '127.0.0.1:9099', VITE_FIREBASE_EMULATORS: 'true', VITE_POSTHOG_KEY: 'phc_test' },
  stdio: ['ignore', 'pipe', 'pipe'],
  detached: true,
});
let serverLog = '';
for (const stream of [server.stdout, server.stderr]) stream.on('data', (d) => (serverLog += d));
const browser = await chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome' });

/** Opens a bundled comic through its guide and confirms the guide reaches the reader. */
async function openGalleryComic(tab, slug) {
  await tab.getByTestId(`gallery-card-${slug}`).getByRole('button').first().click();
  await tab.getByTestId('gallery-guide-read').waitFor();
  await tab.getByTestId('gallery-guide-read').click();
  await tab.getByTestId('dialogue-text').first().waitFor();
}

/** Reads the single line's selectable paragraph, its copied text and its attributes. */
async function inspectSelectable(group) {
  const line = group.locator('[data-testid="dialogue-selectable"]');
  assert.equal(await line.count(), 1, 'the line has one selectable paragraph');
  return line.evaluate((el) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    const selection = getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    let copied = null;
    const onCopy = (event) => {
      copied = selection.toString();
      event.preventDefault();
    };
    document.addEventListener('copy', onCopy, true);
    const ran = document.execCommand('copy');
    document.removeEventListener('copy', onCopy, true);
    const style = getComputedStyle(el);
    return {
      text: el.textContent,
      oneTextNode: el.childNodes.length === 1 && el.childNodes[0].nodeType === 3,
      elementChildren: el.children.length,
      userSelect: style.userSelect,
      visible: el.checkVisibility(),
      lang: el.lang,
      dir: el.dir,
      copied,
      ran,
      selected: selection.toString(),
    };
  });
}

let failed = false;
try {
  for (let i = 0; ; i += 1) {
    if (await fetch(`${site}/api/health`).then((r) => r.ok, () => false)) break;
    assert.ok(i < 120, `the server did not start:\n${serverLog}`);
    await new Promise((r) => setTimeout(r, 500));
  }
  const chapter = JSON.parse(fs.readFileSync('public/gallery/free-lost-hat-ja/chapter.json', 'utf8'));
  const expectedJa = chapter.panels[1].dialogues[0].original_jp;
  const arabic = JSON.parse(fs.readFileSync('public/gallery/free-rainy-day-cat-ar/chapter.json', 'utf8'));
  const expectedAr = arabic.panels[0].dialogues[0].original_jp;
  assert.ok(expectedJa && expectedAr, 'gallery lines exist');
  assert.ok(expectedAr.includes('تمطر'), 'the Arabic line is written right to left');

  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, serviceWorkers: 'block', locale: 'en-GB' });
  context.setDefaultTimeout(20_000);
  await context.addInitScript(() => localStorage.setItem('test_reader', 'selectable'));
  const tab = await context.newPage();
  tab.on('pageerror', (err) => console.error('page error:', err.message));
  const inWindow = (testId) => tab.getByRole('dialog').getByTestId(testId);
  const close = async () => {
    for (let i = 0; i < 4 && (await tab.getByRole('dialog').count()); i += 1) {
      await tab.keyboard.press('Escape');
      await tab.waitForTimeout(150);
    }
    assert.equal(await tab.getByRole('dialog').count(), 0, 'Escape closes the window');
  };

  // Sign in as a test reader
  await tab.goto(`${site}/app`);
  await tab.getByTestId('gate-sign-in').click();
  await tab.getByTestId('account-btn').waitFor();
  await tab.getByTestId('improve-question').waitFor({ state: 'visible', timeout: 5000 }).catch(() => {});
  if (await tab.getByTestId('improve-question').isVisible().catch(() => false)) await tab.getByTestId('improve-no').click();

  // A Japanese gallery comic: the setting is off at first, so no selectable line exists.
  await tab.goto(`${site}/app/comics`);
  await tab.getByTestId('comic-filter-toggle').click();
  await tab.getByTestId('comic-language-picker').selectOption('*');
  await tab.getByTestId('comic-language-picker').selectOption('ja');
  await openGalleryComic(tab, 'free-lost-hat-ja');
  const jaGroup = tab.locator('[data-panel-id="free-lost-hat-ja_p2"]').getByRole('group', { name: 'Text 1' });
  await jaGroup.waitFor();
  assert.equal(await tab.getByTestId('dialogue-selectable').count(), 0, 'selectable lines are off before the setting is turned on');
  step('before the setting is on, no selectable line is in the reader');

  // Turn the setting on through the real switch in the Options window, with the keyboard.
  await tab.getByRole('button', { name: 'Options', exact: true }).first().click();
  await inWindow('options-text').click();
  await inWindow('show-selectableText').focus();
  await tab.keyboard.press('Space');
  assert.equal(await inWindow('show-selectableText').getAttribute('aria-checked'), 'true');
  assert.equal(
    await tab.evaluate(() => document.activeElement?.getAttribute('data-testid')),
    'show-selectableText',
    'the switch keeps the keyboard focus'
  );
  await close();
  assert.ok(await tab.getByTestId('dialogue-selectable').count() > 0, 'the setting adds selectable lines to the reader');
  step('turning on "Text you can select" with the keyboard adds a selectable line to each reader line');

  // The Japanese line is one continuous text run, the printed line, visible and selectable.
  const ja = await inspectSelectable(jaGroup);
  assert.equal(ja.text, expectedJa);
  assert.equal(ja.oneTextNode, true, 'the selectable line is one text node with no element boundaries');
  assert.equal(ja.elementChildren, 0, 'no elements split the selectable line');
  assert.equal(ja.userSelect, 'text');
  assert.equal(ja.visible, true);
  assert.equal(ja.lang, 'ja');
  assert.deepEqual([ja.lang, ja.dir], ['ja', 'ltr']);
  assert.equal(ja.ran, true, 'the page can copy the selection');
  assert.equal(ja.copied, expectedJa);
  assert.equal(ja.selected, expectedJa);
  step(`Japanese line copies as one text run: ${JSON.stringify(expectedJa)}`);

  // KanaPanel's own word buttons still answer Tab and Enter, open word inspection, and keep Save and Listen.
  const jaText = jaGroup.getByTestId('dialogue-text');
  const wordButtons = jaText.locator('.reader-word-btn');
  const firstWord = wordButtons.first();
  await firstWord.scrollIntoViewIfNeeded();
  await firstWord.focus();
  assert.equal(await firstWord.evaluate((el) => el === document.activeElement), true, 'a word button can take keyboard focus');
  await tab.keyboard.press('Tab');
  assert.equal(await wordButtons.nth(1).evaluate((el) => el === document.activeElement), true, 'Tab moves to the next word button');
  await tab.keyboard.press('Shift+Tab');
  await tab.keyboard.press('Enter');
  await tab.getByTestId('inspection-window').waitFor();
  await tab.getByTestId('inspect-kana').waitFor();
  await tab.getByTestId('inspect-save-btn').click();
  await tab.getByTestId('inspect-saved-note').getByText('Saved to island').waitFor();
  await tab.keyboard.press('Escape');
  assert.equal(await tab.getByTestId('inspection-window').count(), 0, 'Escape closes word inspection');
  await jaGroup.getByRole('button', { name: 'Listen' }).waitFor();
  await jaGroup.getByRole('button', { name: 'Translate' }).waitFor();
  step('Tab reaches word buttons, Enter opens word inspection, Save adds the word, and Listen and Translate are still there');

  // An inflected word that spans two KanaPanel tokens: a dictionary sees the joined substring.
  const tokenTexts = await jaText.locator('.reader-word-btn').evaluateAll((nodes) => nodes.map((node) => node.textContent));
  assert.ok(tokenTexts.includes('は'), 'the line has a separate は token');
  assert.ok(tokenTexts.includes('ない'), 'the line has a separate ない token');
  assert.ok(ja.text.includes('はない'), 'the selectable line has the joined はない');
  console.log('dictionary sees: "はない" (tokens は + ない)');
  step('the inflected word はない spans the tokens は and ない in the selectable text');

  // Arabic: right-to-left language, logical order unchanged when copied.
  // Check the saved account setting before the next full page load.
  await tab.waitForFunction(async (base) => {
    try {
      const { auth } = await import('/src/firebase.ts');
      const reader = auth.currentUser;
      if (!reader) return false;
      const response = await fetch(`${base}/${reader.uid}`, { headers: { Authorization: `Bearer ${await reader.getIdToken()}` } });
      return response.ok && (await response.json()).fields?.settings?.mapValue?.fields?.selectableText?.booleanValue === true;
    } catch {
      return false;
    }
  }, users, { polling: 250, timeout: 20000 });
  await tab.goto(`${site}/app/comics`);
  await tab.getByTestId('comic-filter-toggle').click();
  await tab.getByTestId('comic-language-picker').selectOption('*');
  await tab.getByTestId('comic-language-picker').selectOption('ar');
  await openGalleryComic(tab, 'free-rainy-day-cat-ar');
  const arGroup = tab.locator('[data-panel-id="free-rainy-day-cat-ar_p1"]').getByRole('group', { name: 'Text 1' });
  await arGroup.waitFor();
  const ar = await inspectSelectable(arGroup);
  assert.equal(ar.text, expectedAr);
  assert.equal(ar.oneTextNode, true, 'the Arabic line is one text node with no element boundaries');
  assert.equal(ar.elementChildren, 0, 'no elements split the Arabic line');
  assert.equal(ar.userSelect, 'text');
  assert.equal(ar.visible, true);
  assert.deepEqual([ar.lang, ar.dir], ['ar', 'rtl']);
  assert.equal(ar.ran, true, 'the page can copy the selection');
  assert.equal(ar.copied, expectedAr, 'copied Arabic keeps its logical order');
  assert.equal(ar.selected, expectedAr);
  step(`Arabic line is dir=rtl and copies in logical order: ${JSON.stringify(expectedAr)}`);

  // 200% text still fits with the setting on.
  await enlargeText(tab);
  await fits(tab, 'selectable');
  step('200% text fits with selectable lines on');

  await context.close();
} catch (err) {
  console.error(serverLog);
  for (const tab of browser.contexts().flatMap((c) => c.pages())) console.error(tab.url(), (await tab.locator('body').innerText()).slice(0, 400));
  failed = true;
  throw err;
} finally {
  await browser.close();
  process.kill(-server.pid);
  if (failed) process.exitCode = 1;
}
