// Opens every screen with the menus in other languages and with 200% text, and shows comics in other letters. Run with `npm run test:signed-in menus`,
// or in other languages with `MENUS=de,ta npm run test:signed-in menus`.
import { closeComicFilters, openComicFilters, showFreeComics } from './freeComics.mjs';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { enlargeText, fits, openWholePage } from './largeText.mjs';
import { waitForSavedAccountSettings } from './accountSettings.mjs';
import { ephemeralTestPort, startedTestServer } from './serverPort.mjs';

const PORT = await ephemeralTestPort();
const site = `http://127.0.0.1:${PORT}`;
const { projectId, firestoreDatabaseId } = JSON.parse(fs.readFileSync('firebase-applet-config.json', 'utf8'));
const users = `http://127.0.0.1:8085/v1/projects/${projectId}/databases/${firestoreDatabaseId}/documents/users`;
const languages = (process.env.MENUS ?? 'th,ar,bn').split(',').filter(Boolean);
const captureDir = process.env.KANAPANEL_MENU_CAPTURES;
const readerTiming = process.env.KANAPANEL_READER_TIMING;
const readings = [];
if (captureDir) {
  assert.ok(path.isAbsolute(captureDir), 'KANAPANEL_MENU_CAPTURES must be an absolute path outside the test checkout');
  fs.mkdirSync(captureDir, { recursive: true });
}

async function capture(tab, name) {
  if (!captureDir) return;
  await tab.evaluate(() => document.fonts.ready);
  await tab.screenshot({ path: path.join(captureDir, `${name.replace(/[^a-z0-9_-]/gi, '_')}.png`), animations: 'disabled' });
}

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

/** Words that stay as they are in every language. */
const NAMES =
  /kanapanel\.com|KanaPanel|Google( Play| Sheets| Colab)?|Colab|Linux|Gemini|OpenAI|ElevenLabs|Azure|Claude|Ollama|LM Studio|VOICEVOX|AivisSpeech|Anki(Droid)?|Tailscale|GitHub|PostHog|Android|Python|Chrome|Safari|Shima Sanpo|Renshuu( Islands)?|Test Reader|Excel|(Shonen )?Jump\+|Kiyohiko Azuma|yotsuba|BIZ UDPGothic|Noto Sans( JP)?|Kore|Zephyr|Puck|Charon|Fenrir|DELETE|Mokuro|HTTPS(?!:)|\d+px|\S+\.(?:py|txt|md|json|webp|kanapanel\.zip)|chapter_XXXX|https?:\S+|\S+@\S+|(?<![a-z])(PDF|ZIP|CBZ|EPUB|CSV|TSV|JSON|WebP|PNG|JPE?G|OCR|TTS|IPA|AI|API|URL|USD|MB|PC|UD|EU|Aa)(?![a-z])/gi;

const problems = [];

/** Opens a bundled comic through its guide and confirms the guide reaches the reader. */
async function noteReadiness(tab, slug, phase, started) {
  if (!readerTiming) return;
  await tab.waitForFunction((name) => [...document.querySelectorAll('article img')].some(
    (img) => img.src.includes(`/gallery/${name}/`) && img.naturalWidth > 0 && getComputedStyle(img).opacity === '1',
  ), slug);
  readings.push({ slug, phase, ms: Math.round(performance.now() - started) });
}

async function openGalleryComic(tab, slug) {
  await showFreeComics(tab);
  const started = performance.now();
  await tab.getByTestId(`gallery-card-${slug}`).getByRole('button').first().click();
  await tab.getByTestId('gallery-guide-read').waitFor();
  await tab.getByTestId('gallery-guide-read').click();
  await tab.getByTestId('dialogue-text').first().waitFor();
  await noteReadiness(tab, slug, 'first opening through gallery guide', started);
}

/** Every screen of the reader fits, and has no English left, except in the technical details of a problem report. */
async function check(tab, language, screen, messages) {
  const name = `${language}-${screen}`;
  await fits(tab, name).catch((err) => problems.push(err.message));
  // With other letters every Latin word is suspicious. With the same ones, a text that has a translation.
  const latin = new Intl.Locale(language).maximize().script === 'Latn';
  const translated = latin ? Object.keys(messages).filter((text) => text !== messages[text]) : null;
  const english = await tab.evaluate(({ source, flags, translated }) => {
    const ownName = new RegExp(source, flags);
    const isEnglish = translated ? (text) => translated.includes(text.trim()) : (text) => /[a-z]{2}/i.test(text.replace(ownName, ''));
    const found = new Set();
    const look = (el, text) => {
      if (!text || !el.checkVisibility() || el.closest('[inert], [aria-hidden=true], [data-testid=problem-details]') || el.closest('[lang]').lang !== document.documentElement.lang) return;
      if (isEnglish(text)) found.add(text.trim().slice(0, 150));
    };
    const nodes = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (nodes.nextNode()) if (!/^(SCRIPT|STYLE)$/.test(nodes.currentNode.parentElement.tagName)) look(nodes.currentNode.parentElement, nodes.currentNode.data);
    for (const el of document.body.querySelectorAll('*')) {
      for (const attribute of ['aria-label', 'aria-valuetext', 'aria-roledescription', 'title', 'placeholder', 'alt']) look(el, el.getAttribute(attribute));
    }
    return [...found];
  }, { source: NAMES.source, flags: NAMES.flags, translated });
  for (const text of english) problems.push(`English on ${name}: ${text}`);
  await capture(tab, name);
}

/** Opens every screen as a new reader whose phone has this language. */
async function walk(language) {
  const messages = JSON.parse(fs.readFileSync(`public/menus/${language}.json`, 'utf8'));
  const chapter = JSON.parse(fs.readFileSync('public/gallery/free-lost-hat-ja/chapter.json', 'utf8'));
  const translatedLine = chapter.panels.flatMap((panel) => panel.dialogues).find((line) => line.original_jp === 'ここにはない。');
  const translation = translatedLine?.translations?.[language] ?? translatedLine?.translation_en;
  assert.ok(translation, `the test line has a translation for ${language}`);
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, serviceWorkers: 'block', locale: language });
  context.setDefaultTimeout(20_000);
  context.setDefaultNavigationTimeout(60_000);
  await context.addInitScript((name) => localStorage.setItem('test_reader', name), language);
  const tab = await context.newPage();
  tab.on('pageerror', (err) => problems.push(`${language}: ${err.message}`));
  const inWindow = (testId) => tab.getByRole('dialog').getByTestId(testId);
  const look = (screen) => check(tab, language, screen, messages);
  const openOptions = () => tab.getByRole('button', { name: messages.Options, exact: true }).first().click();
  const more = tab.getByTestId('chapter-more-btn');
  const chapterMenu = tab.getByTestId('chapter-more');
  const toggleChapterTranscript = async (label = 'Chapter transcript') => {
    await more.click();
    await chapterMenu.getByRole('button', { name: messages[label], exact: true }).click();
  };
  const close = async () => {
    for (let i = 0; i < 4 && (await tab.getByRole('dialog').count()); i += 1) {
      await tab.keyboard.press('Escape');
      await tab.waitForTimeout(150);
    }
    assert.equal(await tab.getByRole('dialog').count(), 0, 'Escape closes the window');
  };

  // Without a choice the menus have the language of the phone, also before the sign-in
  await tab.goto(`${site}/app`, { waitUntil: 'domcontentloaded' });
  await tab.locator(`html[lang="${language}"]`).waitFor({ state: 'attached' });
  await enlargeText(tab);
  await look('sign-in');
  await tab.getByTestId('gate-sign-in').click();
  await tab.getByTestId('account-btn').waitFor();
  await tab.getByTestId('improve-question').waitFor();
  await look('empty');
  await tab.getByTestId('improve-no').click();

  // --- My comics, with the free comics and the window that adds one ---
  await tab.goto(`${site}/app/comics`, { waitUntil: 'domcontentloaded' });
  await tab.getByTestId('open-upload-pipeline-btn').waitFor();
  await enlargeText(tab);
  await look('my-comics');
  if (language === 'th' || language === 'ar') {
    const slug = `free-hungry-cat-${language}`;
    const path = `/gallery/${slug}/chapter.json`;
    const localChapter = JSON.parse(fs.readFileSync(`public${path}`, 'utf8'));
    const unboxed = localChapter.panels.at(-1).dialogues[0];
    delete unboxed.bbox;
    delete unboxed.page_bbox;
    await tab.route(`**${path}`, (route) => route.fulfill({ json: localChapter }));
    await showFreeComics(tab);
    await openComicFilters(tab);
    await look('comic-filters');
    await tab.getByTestId('comic-language-picker').selectOption('*');
    await tab.getByTestId('comic-language-picker').selectOption(language);
    await closeComicFilters(tab);
    await tab.getByTestId(`gallery-card-free-hungry-cat-${language}`).getByRole('button').first().click();
    await tab.getByTestId(`gallery-guide-free-hungry-cat-${language}`).waitFor();
    await tab.getByTestId('gallery-guide-read').waitFor();
    await fits(tab, `${language}-gallery-guide`);
    const guide = tab.getByTestId(`gallery-guide-free-hungry-cat-${language}`);
    await guide.getByRole('heading', { name: messages['A gentle first read'] }).waitFor();
    assert.ok((await guide.innerText()).includes(language === 'th' ? 'หิวจัง' : 'أنا جائع.'));
    assert.ok(((await guide.locator('figure img').getAttribute('alt')) ?? '').length > 10);
    await look('gallery-guide');
    await tab.getByTestId('gallery-guide-read').click();
    await tab.getByTestId('dialogue-text').first().waitFor();
    await openWholePage(tab);
    const bubble = tab.getByTestId('whole-page-bubble-1');
    await bubble.tap();
    assert.equal(await bubble.getAttribute('aria-pressed'), 'true');
    const dialogue = tab.getByTestId('whole-page-dialogue-text');
    await dialogue.waitFor();
    assert.equal(await dialogue.getAttribute('lang'), language);
    assert.equal(await dialogue.getAttribute('dir'), language === 'ar' ? 'rtl' : 'ltr');
    await look('whole-page-bubble');
    await tab.getByTestId('whole-page-dismiss-btn').tap();
    await dialogue.waitFor({ state: 'hidden' });
    await tab.getByTestId('whole-page-transcript-toggle').tap();
    await tab.getByTestId('whole-page-transcript').getByText(unboxed.original_jp, { exact: true }).waitFor();
    await look('whole-page-transcript');
    step(`${language}: whole-page bubbles and unboxed dialogue work by touch`);
    await tab.getByTestId('reader-mode-switch').tap();
    await tab.getByTestId('reader-mode-switch').tap();
    await tab.getByTestId('dialogue-text').first().waitFor();
    await tab.goto(`${site}/app/comics`, { waitUntil: 'domcontentloaded' });
    await tab.getByTestId('open-upload-pipeline-btn').waitFor();
  }
  await tab.getByTestId('open-upload-pipeline-btn').click();
  await tab.getByTestId('cloud-quota-summary').waitFor();
  const uploadDialog = tab.getByRole('dialog');
  await uploadDialog.getByRole('button', { name: messages['Choose comic files'], exact: true }).waitFor();
  await look('add-comic');
  const addFromLink = uploadDialog.getByText(messages['Add from a link'], { exact: true });
  await addFromLink.click();
  await look('add-comic-link');
  await close();
  await showFreeComics(tab);
  await tab.locator('[data-testid^="comic-more-"]').first().click();
  await look('comic-details');
  await close();

  // --- A comic, as whole pages and panel by panel ---
  await showFreeComics(tab);
  await openComicFilters(tab);
  await tab.getByTestId('comic-language-picker').selectOption('*');
  await tab.getByTestId('comic-language-picker').selectOption('ja');
  await closeComicFilters(tab);
  const chapterPath = '/gallery/free-lost-hat-ja/chapter.json';
  const longChapter = JSON.parse(fs.readFileSync(`public${chapterPath}`, 'utf8'));
  const longTitle = '長い章の題名'.repeat(16);
  await tab.route(`**${chapterPath}`, (route) => route.fulfill({
    json: { ...longChapter, title: longTitle, title_kana: longTitle },
  }));
  await openGalleryComic(tab, 'free-lost-hat-ja');
  await tab.getByTestId('dialogue-text').first().waitFor();
  await tab.evaluate(() => scrollTo(0, 0));
  await look('pages');
  const phoneViewport = tab.viewportSize();
  await tab.setViewportSize({ width: 1720, height: 543 });
  const title = tab.getByTestId('chapter-title');
  assert.equal(await title.textContent(), longTitle);
  assert.ok(await title.evaluate((el) => {
    const style = getComputedStyle(el);
    return style.textOverflow === 'ellipsis' && el.scrollWidth > el.clientWidth &&
      el.getBoundingClientRect().height <= parseFloat(style.lineHeight) + 1;
  }), 'the full chapter title is available and visually truncated to one line');
  assert.equal(await tab.getByRole('navigation', { name: messages['Chapter navigation'] })
    .getByRole('button', { name: messages['My comics'], exact: true }).count(), 0);
  await tab.getByRole('navigation', { name: messages['Primary navigation'] })
    .getByRole('button', { name: messages['My comics'], exact: true }).waitFor();
  for (const id of ['reader-transcript-btn', 'page-fit-page', 'page-fit-width', 'page-fit-reset']) {
    assert.equal(await tab.getByTestId(id).count(), 0, `${id} is only in More`);
  }
  await tab.waitForFunction(() => [...document.querySelectorAll('[data-page-slide] img')].some(
    (img) => img.complete && img.naturalWidth > 0,
  ));
  await more.click();
  await chapterMenu.getByTestId('page-fit-page').click();
  await tab.waitForFunction(() => Number(
    document.querySelector('[data-testid="panel-stream"]').style.getPropertyValue('--page-zoom'),
  ) < 1);
  assert.equal(await more.evaluate((el) => document.activeElement === el), true, 'More regains keyboard focus');
  await more.click();
  assert.equal(await chapterMenu.getByTestId('page-fit-page').getAttribute('aria-pressed'), 'true');
  await chapterMenu.getByTestId('page-fit-reset').click();
  await tab.waitForFunction(() =>
    document.querySelector('[data-testid="panel-stream"]').style.getPropertyValue('--page-zoom') === '1');
  await toggleChapterTranscript();
  await tab.getByRole('searchbox', { name: messages['Search this chapter'] }).waitFor();
  await toggleChapterTranscript('Return to pages');
  await tab.getByTestId('panel-stream').waitFor();
  await tab.setViewportSize(phoneViewport);
  step(`${language}: chapter title, navigation, fit and transcript at 1720×543`);
  await toggleChapterTranscript();
  const transcriptSearch = tab.getByRole('searchbox', { name: messages['Search this chapter'] });
  await transcriptSearch.fill('ここにはない');
  await tab.getByText('ここにはない。', { exact: true }).waitFor();
  await transcriptSearch.fill(translation);
  await tab.getByText(messages['No matching lines'], { exact: true }).waitFor();
  await openOptions();
  await inWindow('options-translation').click();
  await inWindow('translate-under-comic').click();
  await inWindow('hide-translation-until-tapped').click();
  await close();
  await transcriptSearch.fill('ここにはない');
  await tab.getByText('ここにはない。', { exact: true }).waitFor();
  await tab.getByTestId('transcript-free-lost-hat-ja_p2-0-translation-toggle').click();
  await tab.getByTestId('transcript-free-lost-hat-ja_p2-0-translation').waitFor();
  await transcriptSearch.fill(translation);
  await tab.getByText('ここにはない。', { exact: true }).waitFor();
  await tab.getByTestId('transcript-free-lost-hat-ja_p2-0-translation-toggle').click();
  await tab.getByTestId('transcript-free-lost-hat-ja_p2-0-translation').waitFor({ state: 'detached' });
  await transcriptSearch.fill(translation);
  await tab.getByText(messages['No matching lines'], { exact: true }).waitFor();
  await openOptions();
  await inWindow('options-translation').click();
  await inWindow('hide-translation-until-tapped').click();
  await close();
  await transcriptSearch.fill(translation);
  await tab.getByText('ここにはない。', { exact: true }).waitFor();
  await tab.getByTestId('transcript-jump-free-lost-hat-ja_p2').click();
  await tab.waitForFunction(() => document.activeElement?.getAttribute('role') === 'group');
  assert.equal(await tab.evaluate(() => document.activeElement?.closest('[data-panel-id]')?.getAttribute('data-panel-id')), 'free-lost-hat-ja_p2');
  await toggleChapterTranscript();
  await tab.getByRole('searchbox', { name: messages['Search this chapter'] }).fill('見なかった');
  await tab.locator('.reader-word-btn').first().click();
  await tab.getByTestId('inspect-save-btn').click();
  await tab.getByTestId('inspect-saved-note').waitFor();
  await close();
  step(`${language}: transcript search respects translation visibility, saves a word and returns focus to its panel line`);
  await tab.getByTestId('chapter-more-btn').click();
  await look('chapter-more');
  await close();
  await tab.getByTestId('open-chapters-btn').click();
  await look('chapters');
  await tab.getByTestId('drawer-bookmarks-tab').click();
  await look('bookmarks');
  await close();
  await tab.getByTestId('reader-mode-switch').click();
  await tab.getByTestId('panel-focus-lab').waitFor();
  await look('panel-lab');
  await tab.getByTestId('panel-lab-hint').getByRole('button').click();
  await tab.getByTestId('panel-lab-text-toggle-btn').click();
  await look('panel-lab-text');
  await tab.getByTestId('panel-lab-edit-btn').click();
  await tab.getByTestId('dialogue-editor').waitFor();
  await look('edit-dialogue');
  await close();
  await tab.locator('.reader-word-btn').first().click();
  await tab.getByTestId('inspect-kana').waitFor();
  await look('word');
  const sample = {
    ar: {
      exampleTranslation: 'بقي القط قرب النافذة.',
      grammar: 'يوضح المثال كيف يتصل الاسم بالفعل في الجملة.',
    },
    th: {
      exampleTranslation: 'แมวอยู่ที่ริมหน้าต่าง',
      grammar: 'ตัวอย่างนี้แสดงหน้าที่ของคำเมื่อใช้ร่วมกับกริยาในประโยค',
    },
  }[language];
  if (sample) {
    await tab.route('**/api/translate/study', (route) => route.fulfill({
      json: { example: '猫は窓辺にいた。', ...sample },
    }));
    await tab.getByRole('button', { name: messages['Word details'], exact: true }).click();
    await tab.getByTestId('inspect-grammar').getByText(sample.grammar, { exact: true }).waitFor();
    assert.equal(await tab.getByTestId('inspect-usage-translation').getAttribute('lang'), language);
    await look('word-study-details');
    await tab.unroute('**/api/translate/study');
  }
  await tab.getByTestId('inspect-save-btn').click();
  await tab.getByTestId('inspect-saved-note').waitFor();
  await look('word-saved');
  await close();
  await tab.getByTestId('panel-lab-menu-btn').click();
  await look('panel-lab-menu');
  await tab.getByTestId('panel-lab-add-bubble').click();
  await tab.getByTestId('dialogue-editor').waitFor();
  await look('add-bubble');
  await close();
  if (language === 'th') {
    await tab.emulateMedia({ reducedMotion: 'reduce' });
    await tab.getByTestId('panel-lab-menu-btn').click();
    await tab.getByTestId('panel-lab-mode-scroll').click();
    await close();
    await tab.getByTestId('panel-lab-scroll-stage').waitFor();
    await tab.evaluate(() => {
      const original = Element.prototype.scrollIntoView;
      window.testPanelScroll = [];
      Element.prototype.scrollIntoView = function (options) {
        if (this.hasAttribute('data-panel-idx')) window.testPanelScroll.push(options?.behavior);
        return original.call(this, options);
      };
    });
    for (let step = 0; step < 4; step += 1) {
      await tab.getByTestId('panel-lab-next-btn').click();
      if (await tab.evaluate(() => window.testPanelScroll.includes('instant'))) break;
    }
    assert.ok(await tab.evaluate(() => window.testPanelScroll.includes('instant') && !window.testPanelScroll.includes('smooth')));
    await tab.emulateMedia({ reducedMotion: 'no-preference' });
  }

  // --- Saved words, options and account ---
  await tab.goto(`${site}/app/island`, { waitUntil: 'domcontentloaded' });
  await tab.getByTestId('island-list').waitFor();
  await enlargeText(tab);
  await look('island');
  if (language === 'th' || language === 'ar') {
    const originalViewport = tab.viewportSize();
    for (const [width, height] of [[320, 720], [667, 360], [1280, 860]]) {
      await tab.setViewportSize({ width, height });
      const filters = tab.getByTestId('island-kind-filters');
      const metrics = await filters.getByRole('tab').evaluateAll((buttons) => buttons.map((button) => {
        const text = document.createRange();
        text.selectNodeContents(button);
        const lines = new Set([...text.getClientRects()].map((rect) => Math.round(rect.top)));
        return { lines: lines.size, clipped: button.scrollWidth > button.clientWidth + 1 };
      }));
      assert.ok(metrics.every(({ clipped }) => !clipped), `${language} Island filters fit at ${width}px`);
      if (language === 'th') assert.ok(metrics.every(({ lines }) => lines === 1), `Thai filter labels stay together at ${width}px`);
      assert.doesNotMatch(await tab.getByTestId('island-context').first().innerText(), /(?:^|\n)\s*·(?:$|\n)/);
      await fits(tab, `${language}-island-${width}x${height}`);
      await capture(tab, `${language}-island-${width}x${height}`);
    }
    await tab.setViewportSize(originalViewport);
  }
  const quiz = tab.getByRole('button', { name: messages.Quiz, exact: true });
  await quiz.press('Enter');
  const showAnswer = tab.getByRole('button', { name: messages['Show answer'], exact: true }).first();
  const answerId = await showAnswer.getAttribute('aria-controls');
  assert.ok(answerId);
  const answer = tab.locator(`[id="${answerId}"]`);
  assert.equal(await answer.isHidden(), true);
  await showAnswer.press('Space');
  const hideAnswer = tab.getByRole('button', { name: messages['Hide answer'], exact: true }).first();
  assert.equal(await hideAnswer.getAttribute('aria-expanded'), 'true');
  assert.equal(await hideAnswer.evaluate((node) => document.activeElement === node), true);
  await answer.waitFor({ state: 'visible' });
  await look('island-quiz');
  await hideAnswer.press('Enter');
  assert.equal(await showAnswer.getAttribute('aria-expanded'), 'false');
  assert.equal(await answer.isHidden(), true);
  assert.equal(await showAnswer.evaluate((node) => document.activeElement === node), true);
  await quiz.press('Enter');

  await tab.getByTestId('island-export-btn').click();
  await look('island-export');
  await close();

  const optionsButton = tab.getByRole('button', { name: messages.Options, exact: true }).first();
  await optionsButton.press('Enter');
  const optionsDialog = tab.getByTestId('options-window');
  await optionsDialog.waitFor();
  assert.equal(await optionsDialog.getByRole('button', { name: messages.Close, exact: true })
    .evaluate((control) => control === document.activeElement), true);
  await tab.keyboard.press('Shift+Tab');
  assert.equal(await tab.evaluate(() => Boolean(document.activeElement.closest('[aria-modal="true"], #app-notice'))), true);
  await tab.evaluate(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', isComposing: true })));
  assert.equal(await optionsDialog.isVisible(), true);
  await tab.keyboard.press('Escape');
  await optionsDialog.waitFor({ state: 'detached' });
  assert.equal(await optionsButton.evaluate((control) => control === document.activeElement), true);

  await openOptions();
  await look('options');
  await tab.route('**/api/dictionaries', (route) => route.fulfill({ json: [
    { source: 'ar', target: 'en' },
    { source: 'ja', target: 'fr' },
    { source: 'th', target: 'en' },
  ] }));
  for (const page of ['text', 'colours', 'panels', 'voice', 'improve', 'dictionaries', 'translation']) {
    await inWindow(`options-${page}`).click();
    if (page === 'dictionaries') {
      await inWindow('dictionary-download-choice').locator('option[value="localized/fr/ja"]').waitFor({ state: 'attached' });
    }
    await look(`options-${page}`);
    if (page === 'text') {
      const textOptions = tab.getByRole('dialog');
      await textOptions.getByRole('button', { name: messages['Colour by word type'], exact: true }).click();
      await textOptions.getByText(messages['Word type colours'], { exact: true }).click();
      const preview = textOptions.getByTestId('word-type-preview');
      const noun = preview.locator('[data-word-type="noun"]').first();
      const choice = textOptions.getByRole('combobox', { name: messages.Noun, exact: true });
      const colour = (locator) => locator.evaluate((el) => getComputedStyle(el).color);
      await choice.selectOption('');
      const defaultColour = await colour(noun);
      const normalColour = await colour(preview);
      assert.notEqual(defaultColour, normalColour, 'the sample shows the default noun colour');
      await choice.selectOption('green');
      assert.notEqual(await colour(noun), defaultColour, 'changing a colour updates the sample');
      await look('options-word-types');
      await choice.selectOption('none');
      assert.equal(await colour(noun), normalColour, 'No colour restores the normal text colour');
      await choice.selectOption('');
      assert.equal(await colour(noun), defaultColour, 'Default restores the default noun colour');
      await textOptions.getByRole('group', { name: messages['Word boundaries'], exact: true })
        .getByRole('button', { name: messages.Off, exact: true }).click();
    }
    if (page !== 'translation') await inWindow('options-back').click();
  }
  await inWindow('options-back').click();
  await inWindow('report-problem-btn').click();
  await tab.getByTestId('problem-form').waitFor();
  await look('report-problem');
  await close();
  await openOptions();
  await inWindow('options-translation').click();
  if (language === languages[0]) await changeLanguage(tab, inWindow, language);
  await close();
  await tab.getByTestId('account-btn').click();
  await look('account-menu');
  await tab.getByTestId('open-account').click();
  const accountLegal = tab.getByTestId('account-legal-modal');
  await accountLegal.getByRole('tab', { name: messages.Acknowledgements, exact: true }).click();
  const acknowledgements = accountLegal.getByTestId('pronunciation-acknowledgements');
  await acknowledgements.getByRole('heading', { name: 'Pronunciation acknowledgements', exact: true }).waitFor();
  assert.deepEqual(await acknowledgements.evaluate((section) => [
    section.closest('[lang]')?.lang, section.closest('[dir]')?.dir,
  ]), ['en', 'ltr']);
  for (const [name, project, licenseLabel, file] of [
    ['Uros O. (Kanjium)', 'mifunetoshiro/kanjium', 'CC BY-SA 4.0', 'kanjium-LICENSE.txt'],
    ['Carnegie Mellon University (CMUdict)', 'cmusphinx/cmudict', 'CMUdict license', 'cmudict-LICENSE.txt'],
  ]) {
    const source = acknowledgements.getByRole('link', { name, exact: true });
    const license = acknowledgements.getByRole('link', { name: licenseLabel, exact: true });
    await source.waitFor();
    await license.waitFor();
    assert.ok((await source.getAttribute('href')).startsWith(`https://github.com/${project}/tree/`));
    assert.equal(await license.getAttribute('href'), `/licenses/${file}`);
  }
  await look('pronunciation-acknowledgements');
  await accountLegal.getByTestId('account-legal-tab-account').click();
  await tab.getByTestId('start-delete-account-btn').click();
  await look('account');
  await close();
  await tab.goto(`${site}/app/guide`, { waitUntil: 'domcontentloaded' });
  await tab.getByRole('tablist').waitFor();
  await enlargeText(tab);
  await look('guide');
  await context.close();
  step(`${language}: every screen was opened`);
}

/** A comic in Japanese, Chinese, Korean, Thai or Arabic can be shown in Latin letters, and its words still open. */
async function changeLetters() {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, serviceWorkers: 'block', locale: 'en-GB' });
  context.setDefaultTimeout(20_000);
  context.setDefaultNavigationTimeout(60_000);
  await context.addInitScript(() => localStorage.setItem('test_reader', 'letters'));
  const tab = await context.newPage();
  tab.on('pageerror', (err) => problems.push(`letters: ${err.message}`));
  const line = tab.getByTestId('dialogue-text').first();
  const shows = async (text, lang, dir) => {
    await tab.locator(`[data-testid="dialogue-text"][lang="${lang}"][dir="${dir}"]`).first().waitFor();
    assert.equal((await line.innerText()).trim(), text);
  };
  const saved = (letters, showRomaji) => waitForSavedAccountSettings(tab, users,
    { letters, ...(showRomaji !== undefined && { showRomaji }) });
  await tab.goto(`${site}/app`, { waitUntil: 'domcontentloaded' });
  await tab.getByTestId('gate-sign-in').click();
  await tab.getByTestId('account-btn').waitFor();
  for (const [comic, own, others] of [
    ['ja', ['あ、 あめ だ。', 'ltr'], { printed: ['あ、雨だ。', 'ja'], latin: ['a, ame da.', 'ja-Latn'], kana: ['あ、 あめ だ。', 'ja'] }],
    ['zh-Hans', ['啊，下雨了。', 'ltr'], { latin: ['ā, xiàyǔ le.', 'zh-Latn'], zhuyin: ['ㄚ, ㄒㄧㄚˋ ㄩˇ ˙ㄌㄜ.', 'zh-Bopo'], printed: ['啊，下雨了。', 'zh-Hans'] }],
    ['ko', ['어, 비가 오네.', 'ltr'], { latin: ['eo, biga one.', 'ko-Latn'], printed: ['어, 비가 오네.', 'ko'] }],
    ['th', ['อ๊ะ ฝนตก', 'ltr'], { latin: ['a fon tok', 'th-Latn'], printed: ['อ๊ะ ฝนตก', 'th'] }],
    ['ar', ['أوه، إنها تمطر.', 'rtl'], { latin: ['uh, innaha tumtir.', 'ar-Latn'] }],
  ]) {
    await tab.goto(`${site}/app/library`, { waitUntil: 'domcontentloaded' });
    await showFreeComics(tab);
    await openComicFilters(tab);
    await tab.getByTestId('comic-language-picker').selectOption('*');
    await tab.getByTestId('comic-language-picker').selectOption(comic);
    await closeComicFilters(tab);
    await openGalleryComic(tab, `free-rainy-day-cat-${comic.toLowerCase()}`);
    await shows(own[0], comic, own[1]);
    await tab.waitForFunction(() => getComputedStyle(document.querySelector('article img')).opacity === '1');
    await enlargeText(tab);
    for (const [letters, [text, lang]] of Object.entries(others)) {
      await tab.getByTestId('chapter-more-btn').click();
      await fits(tab, `letters-more-${comic}`);
      const choice = tab.getByTestId(`letters-${letters}`);
      if (await choice.count()) await choice.click();
      else await tab.keyboard.press('Escape'); // The menu omits the current choice.
      await shows(text, lang, 'ltr');
      await saved(letters === 'latin' || letters === 'zhuyin' ? letters : 'own');
      if (comic === 'ja' && letters === 'printed') {
        await tab.getByRole('button', { name: 'Options', exact: true }).first().click();
        const options = tab.getByRole('dialog');
        await options.getByTestId('options-text').click();
        for (const [group, name] of [['Kana reading', 'Above kanji'], ['Word spacing', 'Wide'], ['Word boundaries', 'Underline']]) {
          await options.getByRole('group', { name: group }).getByRole('button', { name, exact: true }).press('Enter');
        }
        await options.getByRole('slider', { name: 'Reading aid text size' }).fill('31');
        await options.getByRole('slider', { name: 'Pitch line thickness' }).fill('5');
        const romanization = options.getByTestId('show-showRomaji');
        assert.equal(await romanization.innerText(), 'Rōmaji');
        assert.equal(await romanization.getAttribute('aria-checked'), 'false');
        await options.getByTestId('show-showPronunciationGuide').click();
        await options.getByTestId('show-wordRomaji').click();
        await tab.keyboard.press('Escape');
        await tab.keyboard.press('Escape');
        const rain = line.locator('button').filter({ has: tab.locator('ruby') });
        assert.equal(await rain.locator('rt').innerText(), 'あめ');
        assert.equal(await rain.locator('rt').evaluate(el => getComputedStyle(el).fontSize), '31px');
        assert.equal(await rain.evaluate(el => getComputedStyle(el).textDecorationLine), 'underline');
        const inlineGuide = tab.getByTestId('pronunciation-guide-inline');
        const pitch = inlineGuide.locator('polyline').first();
        assert.equal(await pitch.getAttribute('stroke-width'), '5');
        assert.equal(await inlineGuide.getByText(/Kanjium|Uros O\./).count(), 0);
        assert.equal(await inlineGuide.locator('a[href*="kanjium"]').count(), 0);
        assert.equal(await tab.getByTestId('dialogue-romaji').count(), 0);
        await rain.tap();
        await tab.getByTestId('inspect-kana').waitFor();
        const guide = tab.getByTestId('pronunciation-guide');
        await guide.getByText('Tokyo pitch accent', { exact: true }).waitFor();
        const inspection = tab.getByRole('dialog');
        assert.equal(await inspection.getByText(/Kanjium|Uros O\.|^Credits$/).count(), 0);
        assert.equal(await inspection.locator('a[href*="kanjium"]').count(), 0);
        assert.equal(await tab.getByTestId('inspect-romaji').count(), 0);
        await tab.keyboard.press('Escape');
      }
      if (comic === 'zh-Hans' && letters === 'zhuyin') {
        await tab.getByRole('button', { name: 'Options', exact: true }).first().click();
        const options = tab.getByRole('dialog');
        await options.getByTestId('options-text').click();
        const pinyin = options.getByTestId('show-showRomaji');
        assert.equal(await pinyin.innerText(), 'Pinyin');
        await pinyin.click();
        await tab.keyboard.press('Escape');
        await tab.keyboard.press('Escape');
        const aid = tab.getByTestId('dialogue-romaji').first();
        assert.equal(await aid.getAttribute('lang'), 'zh-Latn');
        assert.equal(await aid.innerText(), 'ā, xiàyǔ le');
      }
      await line.scrollIntoViewIfNeeded();
      await fits(tab, `letters-${lang}`);
    }
    // Thai ends in Latin letters, which would also carry over to the next (Arabic) comic.
    if (comic === 'th') {
      await tab.getByTestId('chapter-more-btn').click();
      await tab.getByTestId('chapter-more').waitFor();
      const printed = tab.getByTestId('letters-printed');
      if (await printed.count()) await printed.click();
      else await tab.keyboard.press('Escape');
      await shows(own[0], comic, own[1]);
      await saved('own');
    }
  }

  // The last comic is Arabic in Latin letters. A tap still asks about the Arabic word, and the line below is Arabic
  await line.getByRole('button', { name: 'tumtir' }).click();
  assert.equal(await tab.getByTestId('inspect-kana').innerText(), 'تمطر');
  await tab.keyboard.press('Escape');
  await tab.getByRole('button', { name: 'Options', exact: true }).first().click();
  const inWindow = (testId) => tab.getByRole('dialog').getByTestId(testId);
  await inWindow('options-text').getByText('Latin letters').waitFor();
  await inWindow('options-text').click();
  assert.equal(await inWindow('letters-latin').getAttribute('aria-pressed'), 'true');
  const preview = inWindow('reading-preview');
  const fontWeight = (locator) => locator.evaluate(el => getComputedStyle(el).fontWeight);
  const bold = tab.getByRole('dialog').getByRole('button', { name: 'Bold', exact: true });
  const regular = tab.getByRole('dialog').getByRole('button', { name: 'Regular', exact: true });
  assert.equal(await preview.getAttribute('lang'), 'ar-Latn');
  assert.equal(await preview.getAttribute('dir'), 'ltr');
  assert.equal(await fontWeight(preview), '400');
  await bold.press('Enter');
  assert.equal(await fontWeight(preview), '700');
  assert.equal(await fontWeight(line), '700');
  assert.equal(await bold.evaluate(el => document.activeElement === el), true);
  await regular.press('Space');
  assert.equal(await fontWeight(preview), '400');
  assert.equal(await fontWeight(line), '400');
  await shows('uh, innaha tumtir.', 'ar-Latn', 'ltr');
  await fits(tab, 'letters-options');
  if ((await inWindow('show-showRomaji').getAttribute('aria-checked')) === 'false') await inWindow('show-showRomaji').click();
  await tab.keyboard.press('Escape');
  await tab.keyboard.press('Escape');
  const below = tab.getByTestId('dialogue-romaji').first();
  assert.deepEqual([await below.innerText(), await below.getAttribute('lang'), await below.getAttribute('dir')], ['أوه، إنها تمطر.', 'ar', 'rtl']);
  // The account keeps the choice
  await saved('latin', true);
  await context.close();
  // Start a second browser session with no saved Firebase or KanaPanel data on this device.
  const another = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, serviceWorkers: 'block', locale: 'en-GB' });
  another.setDefaultTimeout(20_000);
  another.setDefaultNavigationTimeout(60_000);
  await another.addInitScript(() => localStorage.setItem('test_reader', 'letters'));
  const synced = await another.newPage();
  synced.on('pageerror', (err) => problems.push(`letters after sign in: ${err.message}`));
  await synced.goto(`${site}/app/library`, { waitUntil: 'domcontentloaded' });
  await synced.getByTestId('gate-sign-in').click({ timeout: 60_000 });
  for (let visit = 0; visit < 2; visit++) {
    if (visit > 0) await synced.goto(`${site}/app/library`, { waitUntil: 'domcontentloaded' });
    await showFreeComics(synced);
    await openComicFilters(synced);
    await synced.getByTestId('comic-language-picker').selectOption('*');
    await synced.getByTestId('comic-language-picker').selectOption('ko');
    await closeComicFilters(synced);
    const koreaCard = synced.getByTestId('gallery-card-free-rainy-day-cat-ko').getByRole('button').first();
    // Sync may already have moved this comic from the gallery into Continue reading.
    const resumeKorean = synced.getByTestId('continue-reading').filter({ hasText: '비 오는 날의 고양이' })
      .getByTestId('continue-reading-btn');
    const koreanLine = synced.locator('[data-testid="dialogue-text"][lang="ko-Latn"][dir="ltr"]').first();
    const started = performance.now();
    await koreaCard.or(resumeKorean).filter({ visible: true }).first().click();
    const guide = synced.getByTestId('gallery-guide-read');
    await guide.or(koreanLine).filter({ visible: true }).first().waitFor();
    if (await guide.isVisible()) await guide.click();
    await koreanLine.waitFor();
    await noteReadiness(synced, 'free-rainy-day-cat-ko', visit === 0 ? 'new browser after sign-in' : 'same browser reopened', started);
    const syncedLine = synced.getByTestId('dialogue-text').first();
    assert.deepEqual([(await syncedLine.innerText()).trim(), await syncedLine.getAttribute('lang'), await syncedLine.getAttribute('dir')],
      ['eo, biga one.', 'ko-Latn', 'ltr']);
    const savedStyle = await syncedLine.getByRole('button').nth(1).evaluate(el => {
      const style = getComputedStyle(el);
      return [style.textDecorationLine, parseFloat(style.marginInlineEnd) / parseFloat(style.fontSize)];
    });
    assert.deepEqual(savedStyle, ['underline', 0.5]);
    assert.equal(await synced.getByTestId('dialogue-romaji').first().evaluate(el => getComputedStyle(el).fontSize), '31px');
  }
  await another.close();
  step('comics can be shown in kana, kanji, Latin letters and zhuyin, with every word to tap, and the account keeps the choice');
}

/** The menus follow the reader's choice at once, and can stay English for somebody who reads another language. */
async function changeLanguage(tab, inWindow, language) {
  const shown = async (lang, dir) => tab.locator(`html[lang="${lang}"][dir="${dir}"]`).waitFor({ state: 'attached' });
  await inWindow('reader-language').selectOption('ar');
  await shown('ar', 'rtl');
  await inWindow('menus-in-english').click();
  await shown('en', 'ltr');
  await inWindow('options-back').getByText('Language and translation').waitFor();
  assert.equal(await inWindow('reader-language').inputValue(), 'ar', 'the reader still reads Arabic');
  await inWindow('menus-in-english').click();
  await shown('ar', 'rtl');
  await inWindow('reader-language').selectOption(language);
  await tab.locator(`html[lang="${language}"]`).waitFor({ state: 'attached' });
  await tab.waitForTimeout(2500); // The choice is saved in the account after a moment
  await tab.goBack();
  await inWindow('options-text').waitFor(); // Back returns to the menu of the options first
  step('the menus change with the language that is chosen, and can stay English');
}

try {
  await startedTestServer(site, PORT, server, () => serverLog);
  const waiting = readerTiming === 'only' ? [] : [...languages];
  await Promise.all([
    changeLetters(),
    ...Array.from({ length: 4 }, async () => {
      for (let language = waiting.shift(); language; language = waiting.shift()) await walk(language);
    }),
  ]);
  const found = [...new Set(problems)];
  assert.equal(found.length, 0, 'English is left, or something does not fit with 200% text');
  step('no English is left, and everything fits with 200% text');
  if (readerTiming) console.log('local reader click to visible text and art, 390x844 Chrome, service worker off: ' + JSON.stringify(readings));
} catch (err) {
  console.error([...new Set(problems)].join('\n'));
  console.error(serverLog.slice(-2500));
  for (const tab of browser.contexts().flatMap((c) => c.pages())) console.error(tab.url(), (await tab.locator('body').innerText()).slice(0, 400));
  throw err;
} finally {
  await browser.close();
  try {
    process.kill(-server.pid);
  } catch (error) {
    if (error.code !== 'ESRCH') throw error;
  }
}
