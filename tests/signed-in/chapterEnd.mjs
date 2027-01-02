// Read-only observations of chapter-end navigation: focus, right-to-left reading, a missing
// next chapter, offline, and a single-chapter gallery comic. It changes no reader behaviour.
// Run with `npm run test:signed-in chapterEnd`.
import { openComicFilters, showFreeComics } from './freeComics.mjs';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { chromium } from 'playwright-core';

const PORT = 3067;
const site = `http://127.0.0.1:${PORT}`;
const SLUG = 'test-comic';
const step = (text) => console.log(`ok - ${text}`);

// --- A two-chapter fixture built from KanaPanel's own gallery panels (no generated art) ---
fs.mkdirSync('data/processed', { recursive: true });
fs.writeFileSync('.env', 'GEMINI_API_KEY=server-test-key-000000000000\nGOOGLE_GEMINI_BASE_URL=http://127.0.0.1:9\n');
const base = `data/processed/${SLUG}`;
const gallery = 'public/gallery/free-lost-hat-ja';
const chapterDefs = [
  { n: 1, panels: ['panel_1.webp', 'panel_2.webp'] },
  { n: 2, panels: ['panel_3.webp', 'panel_4.webp'] },
];
const chapters = chapterDefs.map(({ n, panels }) => {
  const id = `chapter_000${n}`;
  fs.mkdirSync(`${base}/${id}`, { recursive: true });
  const chapterPanels = panels.map((source, p) => {
    const page = `page_00${p + 1}.webp`;
    fs.copyFileSync(`${gallery}/${source}`, `${base}/${id}/${page}`);
    return {
      panel_id: `chapter_000${n}_p${p + 1}`,
      page_number: p + 1,
      panel_index: p + 1,
      is_panel_cut: true,
      image_url: `/${base}/${id}/${page}`,
      dialogues: [],
    };
  });
  const chapter = { chapter_id: id, chapter_number: n, title: `Chapter ${n}`, title_kana: `Chapter ${n}` };
  fs.writeFileSync(`${base}/${id}/data.json`, JSON.stringify({ ...chapter, source_uri: '', panels: chapterPanels }));
  return { ...chapter, panel_count: 2, data_url: `/${base}/${id}/data.json`, has_spaced_kana: true };
});
const names = {
  series_slug: SLUG,
  english_title: 'Test Comic',
  series_title: 'テスト',
  series_title_kana: 'テスト',
  cover_image_url: `/${base}/chapter_0001/page_001.webp`,
};
fs.writeFileSync(`${base}/manifest.json`, JSON.stringify({ ...names, source_url: '', chapters }));
fs.writeFileSync(
  'data/processed/library.json',
  JSON.stringify({
    default_series: SLUG,
    series: [{ ...names, source_site: 'test', start_url: '', manifest_url: `/${base}/manifest.json`, chapter_count: 2 }],
  })
);

const server = spawn('npx', ['tsx', 'server.ts'], {
  env: {
    ...process.env,
    PORT: String(PORT),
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
const browser = await chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome' });

const newPage = async (label, locale = 'en-GB') => {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    serviceWorkers: 'block',
    locale,
  });
  context.setDefaultTimeout(20_000);
  const reader = `chapterend-${label}`;
  await context.addInitScript((name) => localStorage.setItem('test_reader', name), reader);
  const tab = await context.newPage();
  tab.on('pageerror', (err) => console.error('page error:', err.message));
  return { context, tab };
};

const signInAndOpen = async (tab) => {
  await tab.goto(`${site}/app`);
  await tab.getByTestId('gate-sign-in').waitFor();
  await tab.getByTestId('gate-sign-in').click();
  await tab.getByTestId('account-btn').waitFor();
  const improve = tab.getByTestId('improve-question');
  await improve.waitFor({ state: 'visible', timeout: 4000 }).catch(() => {});
  if (await improve.isVisible().catch(() => false)) await tab.getByTestId('improve-no').click();
  await tab.locator('article[data-panel-id="chapter_0001_p1"]').first().waitFor();
};

const footerNav = (tab) => tab.locator('nav').filter({ has: tab.locator('svg.lucide-chevron-left') }).first();
const titleText = (tab) =>
  tab.evaluate(() => document.querySelector('[data-testid="chapter-title"]')?.textContent?.trim() ?? null);
const waitTitle = (tab, expected) =>
  tab.waitForFunction(
    (text) => (document.querySelector('[data-testid="chapter-title"]')?.textContent ?? '').includes(text),
    expected
  );
const footerButtons = (nav) =>
  nav.locator('button').evaluateAll((buttons) =>
    buttons.map((button) => ({
      text: (button.textContent ?? '').trim().replace(/\s+/g, ' '),
      disabled: button.disabled,
      ariaLabel: button.getAttribute('aria-label'),
    }))
  );
const activeState = (tab) =>
  tab.evaluate(() => {
    const el = document.activeElement;
    if (!el) return null;
    return {
      tag: el.tagName,
      testid: el.getAttribute('data-testid'),
      ariaLabel: el.getAttribute('aria-label'),
      text: /^(BODY|HTML)$/.test(el.tagName) ? '' : (el.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 100),
      disabled: 'disabled' in el ? Boolean(el.disabled) : null,
      visible: el instanceof HTMLElement ? el.checkVisibility() : null,
      inMain: Boolean(el.closest?.('main')),
    };
  });
const focusAndTab = async (tab) => {
  const afterAction = await activeState(tab);
  await tab.keyboard.press('Tab');
  const afterTab = await activeState(tab);
  return { afterAction, afterTab };
};
const readChapters = (tab) =>
  tab.evaluate(() => {
    const key = Object.keys(localStorage).find((k) => k.startsWith('kanapanel.read_chapters.v1'));
    if (!key) return null;
    const map = JSON.parse(localStorage.getItem(key));
    return map?.['test-comic']?.readChapters ?? null;
  });
const chapterReadUi = async (tab) => {
  await tab.getByTestId('chapter-more-btn').click();
  await tab.getByTestId('chapter-more').waitFor();
  const state = await tab.getByTestId('toggle-chapter-read-btn').evaluate((el) => ({
    text: (el.textContent ?? '').trim(),
    ariaPressed: el.getAttribute('aria-pressed'),
  }));
  await tab.keyboard.press('Escape');
  await tab.getByTestId('chapter-more').waitFor({ state: 'detached' });
  return state;
};
const counterText = async (tab) => (await tab.getByTestId('panel-lab-counter').textContent()).trim();

const openChapterViaDrawer = async (tab, title) => {
  await tab.getByTestId('open-chapters-btn').click();
  const drawer = tab.getByTestId('chapter-drawer');
  await drawer.waitFor();
  await drawer.getByRole('button').filter({ hasText: title }).first().click();
  await drawer.waitFor({ state: 'detached' });
  await waitTitle(tab, title);
};

const enterPanelLab = async (tab) => {
  if (!(await tab.getByTestId('panel-focus-lab').count())) {
    await tab.getByTestId('reader-mode-panel-lab').click();
    await tab.getByTestId('panel-focus-lab').waitFor();
  }
  if (await tab.getByTestId('panel-lab-hint').count()) {
    await tab.getByTestId('panel-lab-hint').locator('button').click();
    await tab.getByTestId('panel-lab-hint').waitFor({ state: 'detached' });
  }
};

const leavePanelLab = async (tab) => {
  if (await tab.getByTestId('panel-focus-lab').count()) {
    await tab.getByTestId('panel-lab-menu-btn').click();
    await tab.getByTestId('panel-lab-menu').waitFor();
    await tab.getByTestId('panel-lab-stream').click();
    await tab.getByTestId('panel-lab-menu').waitFor({ state: 'detached' });
  }
};

const goToLastPanel = async (tab) => {
  for (let i = 0; i < 5; i += 1) {
    const text = await counterText(tab);
    if (text === '2/2') return text;
    await tab.keyboard.press('ArrowRight');
    await tab.waitForTimeout(150);
  }
  return counterText(tab);
};

const blurFocus = (tab) =>
  tab.evaluate(() => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  });

/** Opens a bundled comic through its guide and confirms the guide reaches the reader. */
async function openGalleryComic(tab, slug) {
  await showFreeComics(tab);
  await tab.getByTestId(`gallery-card-${slug}`).getByRole('button').first().click();
  await tab.getByTestId('gallery-guide-read').waitFor();
  await tab.getByTestId('gallery-guide-read').click();
  await tab.getByTestId('dialogue-text').first().waitFor();
}

let failed = false;
try {
  for (let i = 0; ; i += 1) {
    if (await fetch(`${site}/api/health`).then((r) => r.ok, () => false)) break;
    if (i >= 120) throw new Error(`the server did not start:\n${serverLog}`);
    await new Promise((r) => setTimeout(r, 500));
  }

  {
    const { context, tab } = await newPage('download-comic');
    await signInAndOpen(tab);
    const chapterImages = (number) => tab.locator(`article[data-panel-id^="chapter_000${number}_"] img`);
    const assertOfflineImages = async (number) => {
      await chapterImages(number).first().waitFor();
      await tab.waitForFunction((chapter) => {
        const images = [...document.querySelectorAll(`article[data-panel-id^="chapter_000${chapter}_"] img`)];
        return images.length === 2 && images.every((image) =>
          image.src.startsWith('blob:') && image.complete && image.naturalWidth > 0);
      }, number);
    };

    const more = tab.getByTestId('chapter-more-btn');
    const menu = tab.getByTestId('chapter-more');
    const saveChapter = menu.getByTestId('offline-save-chapter');
    const saveComic = menu.getByTestId('offline-save-comic');
    assert.equal(await tab.getByTestId('offline-save-chapter').count(), 0);
    assert.equal(await tab.getByTestId('offline-save-comic').count(), 0);

    // One unavailable page prevents the chapter from being marked as saved.
    const failingPage = '**/chapter_0001/page_002.webp';
    await tab.route(failingPage, (route) => route.abort());
    await more.press('Enter');
    await saveChapter.press('Enter');
    await menu.waitFor({ state: 'detached' });
    assert.ok(await more.evaluate((button) => button === document.activeElement), 'focus returns to More');
    await tab.getByRole('alert').filter({ hasText: 'Could not save or remove the offline copy' }).waitFor();
    await more.click();
    assert.equal(await saveChapter.innerText(), 'Save chapter for offline reading');
    await tab.unroute(failingPage);

    await saveComic.click();
    await menu.waitFor({ state: 'detached' });
    await tab.getByRole('status').filter({ hasText: 'Comic available offline.' }).waitFor();
    await assertOfflineImages(1);
    // Reload the app with the image server unavailable, then lose the rest of the connection.
    await tab.route('**/data/processed/**/*.webp', (route) => route.abort());
    await tab.reload();
    await assertOfflineImages(1);
    await context.setOffline(true);
    await openChapterViaDrawer(tab, 'Chapter 2');
    await assertOfflineImages(2);
    await more.click();
    assert.equal(await saveComic.innerText(), 'Remove offline comic');
    await saveComic.click();
    await menu.waitFor({ state: 'detached' });
    await more.click();
    await saveComic.filter({ hasText: 'Save comic for offline reading' }).waitFor();
    assert.equal(await saveComic.isDisabled(), true);
    assert.equal(await saveChapter.isDisabled(), true);
    await context.close();
    step('a saved comic reopens from storage, switches chapters offline, and can be removed offline');
  }

  // === a: keyboard focus, and c: missing next chapter ===
  {
    const { context, tab } = await newPage('focus-en');
    await signInAndOpen(tab);
    await waitTitle(tab, 'Chapter 1');

    // a. Stream footer Next
    const nav1 = footerNav(tab);
    await nav1.scrollIntoViewIfNeeded();
    const footerChapter1 = await footerButtons(nav1);
    await nav1.locator('button').nth(1).click();
    await waitTitle(tab, 'Chapter 2');
    await tab.locator('article[data-panel-id^="chapter_0002_"]').first().waitFor();
    const streamFocus = await focusAndTab(tab);
    step(
      `2a stream footer Next focus ${JSON.stringify({ footerChapter1, currentTitle: await titleText(tab), ...streamFocus })}`
    );

    // a. Panel Lab menu panel-lab-next-chapter
    await openChapterViaDrawer(tab, 'Chapter 1');
    await tab.locator('article[data-panel-id^="chapter_0001_"]').first().waitFor();
    await enterPanelLab(tab);
    await tab.getByTestId('panel-lab-menu-btn').click();
    await tab.getByTestId('panel-lab-menu').waitFor();
    const menuNext = tab.getByTestId('panel-lab-next-chapter');
    const menuNextChapter1 = {
      disabled: await menuNext.isDisabled(),
      text: (await menuNext.innerText()).trim(),
    };
    await menuNext.click();
    await waitTitle(tab, 'Chapter 2');
    await tab.waitForTimeout(300);
    const menuFocus = await focusAndTab(tab);
    step(
      `2a Panel Lab panel-lab-next-chapter focus ${JSON.stringify({ menuNextChapter1, currentTitle: await titleText(tab), ...menuFocus })}`
    );

    // a. Space at the last panel of chapter 1
    await openChapterViaDrawer(tab, 'Chapter 1');
    await tab.waitForTimeout(300);
    const lastPanelCounter = await goToLastPanel(tab);
    await blurFocus(tab);
    const beforeSpace = await activeState(tab);
    await tab.keyboard.press('Space');
    await waitTitle(tab, 'Chapter 2');
    await tab.waitForTimeout(300);
    const afterSpace = await activeState(tab);
    await tab.keyboard.press('Tab');
    const afterSpaceTab = await activeState(tab);
    step(
      `2a Panel Lab Space at last panel ${JSON.stringify({ lastPanelCounter, beforeSpace, afterSpace, afterSpaceTab, currentTitle: await titleText(tab) })}`
    );

    // c. Missing next chapter: chapter 2 in the stream footer
    await leavePanelLab(tab);
    await tab.locator('article[data-panel-id^="chapter_0002_"]').first().waitFor();
    const nav2 = footerNav(tab);
    await nav2.scrollIntoViewIfNeeded();
    const footerChapter2 = await footerButtons(nav2);
    step(
      `2c missing next chapter stream footer ${JSON.stringify({ currentTitle: await titleText(tab), footerButtons: footerChapter2 })}`
    );

    // c. Missing next chapter: Panel Lab menu, dock, Space and read state
    await enterPanelLab(tab);
    await tab.getByTestId('panel-lab-menu-btn').click();
    await tab.getByTestId('panel-lab-menu').waitFor();
    const menuNextChapter2 = await tab.getByTestId('panel-lab-next-chapter').evaluate((el) => ({
      disabled: el.disabled,
      text: (el.textContent ?? '').trim(),
    }));
    await tab.getByRole('button', { name: 'Close menu' }).click();
    await tab.getByTestId('panel-lab-menu').waitFor({ state: 'detached' });
    const lastCounter2 = await goToLastPanel(tab);
    const dockNext = await tab.getByTestId('panel-lab-next-btn').evaluate((el) => ({
      disabled: el.disabled,
      text: (el.textContent ?? '').trim(),
      ariaLabel: el.getAttribute('aria-label'),
    }));
    const readUiBeforeSpace = await chapterReadUi(tab);
    const readBeforeSpace = await readChapters(tab);
    await blurFocus(tab);
    const activeBeforeSpace2 = await activeState(tab);
    await tab.keyboard.press('Space');
    await tab.waitForTimeout(600);
    const readUiAfterSpace = await chapterReadUi(tab);
    const readAfterSpace = await readChapters(tab);
    step(
      `2c missing next chapter Panel Lab and Space ${JSON.stringify({
        menuNextChapter2,
        lastCounter2,
        dockNext,
        activeBeforeSpace2,
        titleAfterSpace: await titleText(tab),
        counterAfterSpace: await counterText(tab),
        readUiBeforeSpace,
        readUiAfterSpace,
        readChaptersBeforeSpace: readBeforeSpace,
        readChaptersAfterSpace: readAfterSpace,
      })}`
    );
    await context.close();
  }

  // === b: right-to-left observations with English and Arabic menus ===
  for (const [locale, label] of [
    ['en-GB', 'rtl-en'],
    ['ar', 'rtl-ar'],
  ]) {
    const { context, tab } = await newPage(label, locale);
    await signInAndOpen(tab);
    const nav = footerNav(tab);
    await nav.scrollIntoViewIfNeeded();
    const rtl = await nav.evaluate((element) => {
      const left = element.querySelector('svg.lucide-chevron-left');
      const right = element.querySelector('svg.lucide-chevron-right');
      return {
        htmlLang: document.documentElement.lang,
        documentDir: document.documentElement.dir,
        previousChevronTransform: left ? getComputedStyle(left).transform : null,
        previousChevronRotate: left ? getComputedStyle(left).rotate : null,
        nextChevronTransform: right ? getComputedStyle(right).transform : null,
        nextChevronRotate: right ? getComputedStyle(right).rotate : null,
      };
    });
    await enterPanelLab(tab);
    await tab.waitForTimeout(200);
    const start = await counterText(tab);
    await tab.keyboard.press('ArrowRight');
    await tab.waitForTimeout(200);
    const afterRight = await counterText(tab);
    await tab.keyboard.press('ArrowLeft');
    await tab.waitForTimeout(200);
    const afterLeft = await counterText(tab);
    const advancesWith = afterRight !== start ? 'ArrowRight' : afterLeft !== start ? 'ArrowLeft' : 'neither';
    step(
      `2b ${locale} ${JSON.stringify({
        ...rtl,
        panelLabCounterStart: start,
        panelLabCounterAfterArrowRight: afterRight,
        panelLabCounterAfterArrowLeft: afterLeft,
        panelLabArrowKeyThatAdvances: advancesWith,
      })}`
    );
    await context.close();
  }

  // === d1: offline, next chapter not cached ===
  {
    const { context, tab } = await newPage('offline-cold');
    const blocked = [];
    await context.route('**/data/processed/test-comic/chapter_0002/**', (route) => {
      blocked.push(route.request().url());
      return route.abort();
    });
    await signInAndOpen(tab);
    await waitTitle(tab, 'Chapter 1');
    // Let the idle prefetch attempt fail so the next chapter is genuinely cold.
    await tab.waitForTimeout(1800);
    const nav = footerNav(tab);
    await nav.scrollIntoViewIfNeeded();
    await context.setOffline(true);
    await nav.locator('button').nth(1).click();
    await tab.getByText('Could not load chapter data').waitFor({ timeout: 15_000 });
    await tab.waitForTimeout(500);
    const observed = await tab.evaluate(() => ({
      url: location.href,
      chapterTitle: document.querySelector('[data-testid="chapter-title"]')?.textContent?.trim() ?? null,
      alerts: [...document.querySelectorAll('[role="alert"]')].map((el) => (el.textContent ?? '').trim().replace(/\s+/g, ' ')),
      notice: document.querySelector('[data-testid="action-notice-banner"]')?.textContent?.trim().replace(/\s+/g, ' ') ?? null,
      panelIdsShown: [...document.querySelectorAll('article[data-panel-id]')].map((el) => el.getAttribute('data-panel-id')),
    }));
    step(
      `2d offline uncached next chapter ${JSON.stringify({ prefetchRequestsBlocked: blocked, ...observed })}`
    );
    await context.close();
  }

  // === d2: offline, next chapter warmed by the idle prefetch ===
  {
    const { context, tab } = await newPage('offline-warm');
    const prefetchResponses = [];
    tab.on('response', (res) => {
      if (res.url().includes('chapter_0002')) prefetchResponses.push({ url: res.url(), status: res.status() });
    });
    await signInAndOpen(tab);
    await waitTitle(tab, 'Chapter 1');
    await tab
      .waitForFunction(
        () => performance.getEntriesByType('resource').some((r) => r.name.includes('chapter_0002/page_001.webp')),
        null,
        { timeout: 15_000 }
      )
      .catch(() => {});
    await tab.waitForTimeout(800);
    const warmedResourceNames = await tab.evaluate(() =>
      performance
        .getEntriesByType('resource')
        .map((r) => r.name)
        .filter((name) => name.includes('chapter_0002'))
    );
    const nav = footerNav(tab);
    await nav.scrollIntoViewIfNeeded();
    await context.setOffline(true);
    await nav.locator('button').nth(1).click();
    await tab
      .waitForFunction(
        () =>
          Boolean(document.querySelector('article[data-panel-id^="chapter_0002_"]')) ||
          (document.body.textContent ?? '').includes('Could not load chapter data'),
        null,
        { timeout: 15_000 }
      )
      .catch(() => {});
    await tab.waitForTimeout(1000);
    const observed = await tab.evaluate(() => ({
      url: location.href,
      chapterTitle: document.querySelector('[data-testid="chapter-title"]')?.textContent?.trim() ?? null,
      alerts: [...document.querySelectorAll('[role="alert"]')].map((el) => (el.textContent ?? '').trim().replace(/\s+/g, ' ')),
      notice: document.querySelector('[data-testid="action-notice-banner"]')?.textContent?.trim().replace(/\s+/g, ' ') ?? null,
      panelIdsShown: [...document.querySelectorAll('article[data-panel-id]')].map((el) => el.getAttribute('data-panel-id')),
      chapter2Images: [...document.querySelectorAll('article[data-panel-id^="chapter_0002_"] img')].map((img) => ({
        src: img.getAttribute('src'),
        complete: img.complete,
        naturalWidth: img.naturalWidth,
      })),
    }));
    step(
      `2d offline warmed next chapter ${JSON.stringify({ prefetchResponses, warmedResourceNames, ...observed })}`
    );
    await context.close();
  }

  // === d3: a gallery comic, which has no next chapter at all ===
  {
    const { context, tab } = await newPage('gallery');
    await signInAndOpen(tab);
    await tab.goto(`${site}/app/comics`);
    await openComicFilters(tab);
    const picker = tab.getByTestId('comic-language-picker');
    if (await picker.locator('option[value="*"]').count()) await picker.selectOption('*');
    await picker.selectOption('ja');
    await tab.getByRole('searchbox', { name: 'Search comics by title, author or publisher' }).fill('Where Is My Hat?');
    await openGalleryComic(tab, 'free-lost-hat-ja');
    const nav = footerNav(tab);
    await nav.scrollIntoViewIfNeeded();
    const manifest = JSON.parse(fs.readFileSync('public/gallery/free-lost-hat-ja/manifest.json', 'utf8'));
    step(
      `2d gallery single-chapter comic ${JSON.stringify({
        manifestChapters: manifest.chapters.length,
        currentTitle: await titleText(tab),
        footerButtons: await footerButtons(nav),
      })}`
    );
    await context.close();
  }
} catch (err) {
  console.error(serverLog);
  for (const tab of browser.contexts().flatMap((c) => c.pages())) {
    console.error(tab.url(), (await tab.locator('body').innerText()).slice(0, 500));
  }
  failed = true;
  throw err;
} finally {
  await browser.close();
  process.kill(-server.pid);
  if (failed) process.exitCode = 1;
}
