import { showFreeComics } from './freeComics.mjs';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';
import { ephemeralTestPort, startedTestServer } from './serverPort.mjs';

const shots = process.env.SCREENSHOTS;

/** Large text as on a phone set to 200%. Android enlarges all text, also where only the page sets its size. */
export const enlargeText = (tab) =>
  tab.addStyleTag({
    content: `:root{--text-xs:1.5rem;--text-sm:1.75rem;--text-base:2rem;--text-lg:2.25rem;--text-xl:2.5rem;--text-2xl:3rem;--text-3xl:3.75rem}
      body{font-size:2rem}.text-\\[11px\\]{font-size:22px}`,
  });

/** Nothing is cut off or outside the screen. */
export async function fits(tab, name, root = 'body') {
  await tab.waitForTimeout(200);
  if (shots) await tab.screenshot({ path: `${shots}/big-${name}.png` });
  const { wide, cut, outside } = await tab.evaluate((root) => {
    const scope = document.querySelector(root);
    const controls = scope ? [...scope.querySelectorAll('button:not([data-testid^="panel-bubble-hotspot"]), input, select, a[href]')].filter(
      (el) => el.checkVisibility() && !el.closest('[inert], [data-page-slide]')
    ) : [];
    const name = (el) => el.getAttribute('aria-label') ?? el.textContent;
    return {
      wide: document.documentElement.scrollWidth - innerWidth,
      cut: controls.filter((el) => el.tagName === 'BUTTON' && el.scrollWidth > el.clientWidth + 1).map(name),
      outside: controls.filter((el) => el.getBoundingClientRect().left < 0 || el.getBoundingClientRect().right > innerWidth).map(name),
    };
  }, root);
  assert.deepEqual(cut, [], `labels that do not fit on ${name}`);
  assert.deepEqual(outside, [], `buttons outside the screen on ${name}`);
  assert.ok(wide <= 0, `${name} is ${wide}px too wide with large text`);
}

export async function openWholePage(tab) {
  const layout = tab.getByTestId('reader-mode-whole-page');
  if (await layout.isVisible()) {
    await layout.click();
  } else {
    await tab.getByTestId('chapter-more-btn').click();
    await tab.getByTestId('chapter-more-whole-page').click();
  }
  await tab.getByTestId('whole-page-image').waitFor();
}

async function has48pxTarget(locator) {
  const box = await locator.boundingBox();
  assert.ok(box?.width >= 48 && box.height >= 48, `48px target for ${await locator.getAttribute('data-testid')}`);
}

async function wholePageAtLargeText(tab) {
  const slug = 'free-lost-hat-ja';
  const chapterPath = `/gallery/${slug}/chapter.json`;
  const chapter = JSON.parse(fs.readFileSync(`public${chapterPath}`, 'utf8'));
  const vertical = chapter.panels[1].dialogues[0];
  const unboxed = chapter.panels[2].dialogues[0];
  // Keep the gallery art and text. Exercise vertical OCR and a missing location using chapter metadata.
  vertical.vertical = true;
  delete unboxed.bbox;
  delete unboxed.page_bbox;
  await tab.route(`**${chapterPath}`, (route) => route.fulfill({ json: chapter }));

  await tab.goto('/app/comics', { waitUntil: 'domcontentloaded' });
  await tab.getByTestId('gate-sign-in').click();
  await tab.getByTestId('account-btn').waitFor();
  await tab.getByTestId('improve-no').click();
  await tab.getByTestId('comic-filter-toggle').click();
  const languages = tab.getByTestId('comic-language-picker');
  if (await languages.locator('option[value="*"]').count()) await languages.selectOption('*');
  await languages.selectOption('ja');
  await tab.getByRole('searchbox', { name: 'Search comics by title, author or publisher' }).fill('Where Is My Hat?');
  await showFreeComics(tab);
  await tab.getByTestId(`gallery-card-${slug}`).getByRole('button').first().click();
  await tab.getByTestId('gallery-guide-read').click();
  await tab.getByTestId('dialogue-text').first().waitFor();
  await enlargeText(tab);
  await openWholePage(tab);
  await tab.getByTestId('chapter-more-btn').click();
  const printed = tab.getByTestId('letters-printed');
  if (await printed.isVisible()) await printed.click();
  else await tab.keyboard.press('Escape');

  const image = tab.getByTestId('whole-page-image');
  const text = tab.getByTestId('whole-page-text');
  const dialogue = tab.getByTestId('whole-page-dialogue-text');
  const announcement = tab.getByTestId('whole-page-announcement');
  const bubbles = tab.locator('button[data-testid^="whole-page-bubble-"]');
  const first = bubbles.nth(0);
  const second = bubbles.nth(1);
  const dismiss = tab.getByTestId('whole-page-dismiss-btn');
  const toggle = tab.getByTestId('whole-page-transcript-toggle');
  const transcript = tab.getByTestId('whole-page-transcript');
  const imageRect = () => image.evaluate((el) => {
    const { left, top, width, height } = el.getBoundingClientRect();
    return [left + window.scrollX, top + window.scrollY, width, height];
  });
  await first.waitFor();
  assert.equal(await bubbles.count(), chapter.panels.length - 1, 'only lines with exact locations have an overlay button');
  const position = await imageRect();
  await first.focus();
  await dialogue.filter({ hasText: chapter.panels[0].dialogues[0].original_jp }).waitFor();
  await tab.keyboard.press('Tab');
  assert.ok(await second.evaluate((el) => el === document.activeElement), 'Tab follows page reading order');
  await dialogue.filter({ hasText: vertical.original_jp }).waitFor();
  assert.equal(await dialogue.getAttribute('lang'), 'ja');
  assert.equal(await second.getAttribute('aria-pressed'), 'false', 'focusing previews the line without pinning it');
  assert.equal(await second.getAttribute('data-active'), 'true');
  assert.equal(await announcement.getAttribute('role'), 'status');
  assert.ok((await announcement.textContent()).includes(vertical.original_jp));
  await tab.keyboard.press('Enter');
  assert.equal(await second.getAttribute('aria-pressed'), 'true');
  for (const control of [...await bubbles.all(), dismiss, toggle]) await has48pxTarget(control);
  const below = await text.boundingBox();
  const picture = await image.boundingBox();
  assert.ok(below.y >= picture.y + picture.height - 1, 'dialogue is below the art');
  assert.deepEqual(await imageRect(), position, 'previews and pins leave the whole image in place');
  await fits(tab, 'whole-page-portrait');

  await tab.keyboard.press('Escape');
  await dialogue.waitFor({ state: 'hidden' });
  assert.equal(await second.getAttribute('aria-pressed'), 'false');
  assert.ok(await second.evaluate((el) => el === document.activeElement), 'Escape keeps focus on the bubble');
  await tab.keyboard.press('Shift+Tab');
  assert.ok(await first.evaluate((el) => el === document.activeElement), 'Shift+Tab returns to the previous bubble');
  await tab.keyboard.press('Space');
  assert.equal(await first.getAttribute('aria-pressed'), 'true');
  await dismiss.click();
  await dialogue.waitFor({ state: 'hidden' });
  assert.equal(await first.getAttribute('aria-pressed'), 'false');

  await tab.setViewportSize({ width: 844, height: 390 });
  await second.hover();
  await dialogue.filter({ hasText: vertical.original_jp }).waitFor();
  assert.equal(await second.getAttribute('aria-pressed'), 'false', 'hover previews the line without pinning it');
  await tab.mouse.move(0, 0);
  await dialogue.waitFor({ state: 'hidden' });
  await toggle.click();
  await transcript.waitFor();
  for (const panel of chapter.panels) {
    for (const line of panel.dialogues) await transcript.getByText(line.original_jp, { exact: true }).waitFor();
  }
  assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
  await fits(tab, 'whole-page-landscape', 'main');
  await toggle.click();
  await transcript.waitFor({ state: 'hidden' });
  console.log('ok - whole-page dialogue works at 200% text in portrait and landscape using keyboard and hover, including vertical Japanese and a missing box');
}

async function runLargeText() {
  const port = await ephemeralTestPort();
  const site = `http://127.0.0.1:${port}`;
  fs.mkdirSync('data/processed', { recursive: true });
  fs.writeFileSync('data/processed/library.json', JSON.stringify({ default_series: '', series: [] }));
  fs.writeFileSync('.env', 'GEMINI_API_KEY=server-test-key-000000000000\nGOOGLE_GEMINI_BASE_URL=http://127.0.0.1:9\n');
  const server = spawn('npx', ['tsx', 'server.ts'], {
    env: {
      ...process.env,
      PORT: String(port),
      NODE_ENV: 'development',
      DISABLE_HMR: 'true',
      FIREBASE_AUTH_EMULATOR_HOST: '127.0.0.1:9099',
      VITE_FIREBASE_EMULATORS: 'true',
      VITE_POSTHOG_KEY: 'phc_test',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: true,
  });
  let serverLog = '';
  for (const stream of [server.stdout, server.stderr]) stream.on('data', (d) => (serverLog += d));
  let browser;
  try {
    await startedTestServer(site, port, server, () => serverLog);
    browser = await chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome' });
    const context = await browser.newContext({
      baseURL: site,
      viewport: { width: 390, height: 844 },
      serviceWorkers: 'block',
      locale: 'en-GB',
    });
    context.setDefaultTimeout(20_000);
    await context.addInitScript(() => localStorage.setItem('test_reader', 'whole-page-large-text'));
    await wholePageAtLargeText(await context.newPage());
  } finally {
    await browser?.close();
    try {
      process.kill(-server.pid);
    } catch (error) {
      if (error.code !== 'ESRCH') throw error;
    }
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) await runLargeText();
