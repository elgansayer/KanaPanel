// The current chapter translates on demand. Near its end, only the next chapter's opening batch is warmed.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { chromium } from 'playwright-core';

const port = 3083;
const site = `http://127.0.0.1:${port}`;
const slug = 'test-comic';
const base = `data/processed/${slug}`;
const gallery = 'public/gallery/free-lost-hat-ja';

const chapters = [1, 2].map((number) => {
  const chapterId = `chapter_000${number}`;
  const title = `Chapter ${number}`;
  const directory = `${base}/${chapterId}`;
  fs.mkdirSync(directory, { recursive: true });
  const panels = [1, 2].map((page) => {
    const file = `page_00${page}.webp`;
    fs.copyFileSync(`${gallery}/panel_${2 * (number - 1) + page}.webp`, `${directory}/${file}`);
    return {
      panel_id: `${chapterId}_p${page}`,
      page_number: page,
      panel_index: page,
      is_panel_cut: true,
      image_url: `/${directory}/${file}`,
      dialogues: [{
        speaker_id: 'A', lang: 'ja', original_jp: `${number}話の${page}番。`, spaced_kana: `${number}わ の ${page}ばん。`,
      }],
    };
  });
  const chapter = { chapter_id: chapterId, chapter_number: number, title, title_kana: title };
  fs.writeFileSync(`${directory}/data.json`, JSON.stringify({ ...chapter, source_uri: '', panels }));
  return { ...chapter, panel_count: panels.length, data_url: `/${directory}/data.json`, has_spaced_kana: true };
});
const names = {
  series_slug: slug, english_title: 'Test Comic', series_title: 'テスト', series_title_kana: 'テスト',
  cover_image_url: `/${base}/chapter_0001/page_001.webp`,
};
fs.writeFileSync(`${base}/manifest.json`, JSON.stringify({ ...names, source_url: '', chapters }));
fs.writeFileSync('data/processed/library.json', JSON.stringify({
  default_series: slug,
  series: [{ ...names, source_site: 'test', start_url: '', manifest_url: `/${base}/manifest.json`, chapter_count: 2 }],
}));
fs.writeFileSync('.env', 'GEMINI_API_KEY=server-test-key-000000000000\nGOOGLE_GEMINI_BASE_URL=http://127.0.0.1:9\n');

const server = spawn(process.execPath, ['--import', 'tsx', 'server.ts'], {
  env: {
    ...process.env,
    PORT: String(port),
    NODE_ENV: 'development',
    DISABLE_HMR: 'true',
    FIREBASE_AUTH_EMULATOR_HOST: '127.0.0.1:9099',
    VITE_FIREBASE_EMULATORS: 'true',
  },
  stdio: ['ignore', 'pipe', 'pipe'],
  detached: true,
});
let serverLog = '';
for (const stream of [server.stdout, server.stderr]) stream.on('data', (data) => (serverLog += data));
let browser;
try {
  for (let i = 0; ; i += 1) {
    if (await fetch(`${site}/api/health`).then((res) => res.ok, () => false)) break;
    assert.ok(i < 200 && server.exitCode === null, serverLog);
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  browser = await chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome' });
  const context = await browser.newContext({ locale: 'en-GB', viewport: { width: 1280, height: 800 }, serviceWorkers: 'block' });
  context.setDefaultTimeout(40_000);
  await context.addInitScript(() => localStorage.setItem('test_reader', 'lazy-translation'));
  const tab = await context.newPage();
  const requests = [];
  const targets = [];
  let failFirstFrench = true;
  let failEditedFrench = true;
  const serviceError = 'The translation service is not available.';
  const pendingFrench = Promise.withResolvers();
  await tab.route('**/api/translate/lines', async (route) => {
    const { lines, target } = route.request().postDataJSON();
    requests.push(lines);
    targets.push(target);
    if (target === 'fr' && lines.includes('2話の1番。') && failFirstFrench) {
      failFirstFrench = false;
      await route.fulfill({ status: 503 });
      return;
    }
    if (target === 'fr' && lines.includes('直した文。') && failEditedFrench) {
      failEditedFrench = false;
      await route.fulfill({ status: 503, json: { error: serviceError } });
      return;
    }
    if (target === 'fr' && lines.includes('2話の2番。')) await pendingFrench.promise;
    await route.fulfill({ json: { translations: lines.map((line) => `Translated ${line}`) } });
  });
  await tab.goto(`${site}/app`);
  await tab.evaluate(async () => {
    const { auth, signInWithGoogle } = await import('/src/firebase.ts');
    const { setComicPreference } = await import('/src/utils/comicPreferences.ts');
    await signInWithGoogle();
    setComicPreference(localStorage, auth.currentUser.uid, 'test-comic', { showTranslation: true });
  });
  await tab.getByTestId('account-btn').waitFor();
  await tab.getByTestId('dialogue-text').first().waitFor();
  assert.equal(await tab.getByTestId('dialogue-translation-toggle').count(), 0, 'original only has no translation controls');
  assert.deepEqual(requests, []);
  await tab.reload();
  await tab.getByText('Translated 1話の1番。', { exact: true }).waitFor();
  assert.deepEqual(requests, [['1話の1番。', '1話の2番。']]);

  await tab.getByTestId('reader-mode-panel-lab').click();
  await tab.getByTestId('panel-focus-lab').waitFor();
  const hint = tab.getByTestId('panel-lab-hint');
  if (await hint.isVisible()) {
    await hint.locator('button').click();
    await hint.waitFor({ state: 'detached' });
  }
  const counter = async () => (await tab.getByTestId('panel-lab-counter').textContent()).trim();
  assert.equal(await counter(), '1/2');
  const warmed = tab.waitForResponse((res) =>
    res.url().endsWith('/api/translate/lines') && res.request().postDataJSON().lines.includes('2話の1番。'),
  );
  for (let step = 0; step < 4 && (await counter()) !== '2/2'; step++) {
    await tab.getByTestId('panel-lab-next-btn').click();
  }
  assert.equal(await counter(), '2/2');
  await warmed;
  assert.deepEqual(requests, [['1話の1番。', '1話の2番。'], ['2話の1番。', '2話の2番。']]);

  await tab.getByTestId('panel-lab-menu-btn').click();
  await tab.getByTestId('panel-lab-stream').click();
  await tab.getByTestId('open-chapters-btn').click();
  await tab.getByTestId('chapter-drawer').getByRole('button', { name: /^Chapter 2/ }).click();
  await tab.getByText('Translated 2話の1番。', { exact: true }).waitFor();
  assert.equal(requests.length, 2);
  console.log('ok - translation waits for the current chapter and warms the next only near the end, using its cache on open');

  // Choose another reading language so the hide-until-tapped mode must fetch just the tapped line.
  const options = tab.locator('aside').filter({ has: tab.getByRole('heading', { name: 'Options', exact: true }) });
  await options.getByTestId('options-translation').click();
  await options.getByTestId('hide-translation-until-tapped').click();
  await options.getByTestId('reader-language').selectOption('fr');
  await tab.locator('html[lang="fr"]').waitFor({ state: 'attached' });
  await options.getByTestId('menus-in-english').click();
  await tab.locator('html[lang="en"]').waitFor({ state: 'attached' });
  await tab.locator('aside').getByTestId('options-back').click();

  const first = tab.locator('[data-panel-id="chapter_0002_p1"]');
  const second = tab.locator('[data-panel-id="chapter_0002_p2"]');
  const firstTranslation = first.getByTestId('dialogue-translation-toggle');
  const secondTranslation = second.getByTestId('dialogue-translation-toggle');
  await firstTranslation.waitFor();
  assert.equal(await firstTranslation.getAttribute('aria-expanded'), 'false');
  assert.equal(await secondTranslation.getAttribute('aria-expanded'), 'false');
  assert.equal(requests.length, 2, 'hidden translations do not start a batch');
  await firstTranslation.press('Enter');
  const firstText = first.getByTestId('dialogue-translation');
  await firstText.waitFor();
  assert.equal(await firstText.getAttribute('lang'), 'en', 'an unavailable translation falls back to bundled text');
  await firstTranslation.press('Enter');
  await firstText.waitFor({ state: 'detached' });
  await firstTranslation.press('Enter');
  await firstText.and(first.locator('[lang="fr"]')).waitFor();
  assert.equal(await firstTranslation.getAttribute('aria-expanded'), 'true');
  assert.equal(await first.getByTestId('dialogue-translation').getAttribute('lang'), 'fr');
  assert.equal(await firstTranslation.evaluate((button) => document.activeElement === button), true);
  assert.equal(await second.getByTestId('dialogue-translation').count(), 0);
  assert.deepEqual(requests.at(-1), ['2話の1番。']);
  assert.equal(targets.at(-1), 'fr');

  await tab.getByTestId('reader-mode-panel-lab').click();
  await tab.getByTestId('panel-focus-lab').waitFor();
  assert.equal(await counter(), '1/2');
  const openText = tab.getByTestId('panel-lab-text-toggle-btn');
  if (await openText.isVisible()) await openText.click();
  const labTranslation = tab.getByTestId('panel-lab-dialogue-translation-toggle');
  await tab.getByTestId('panel-lab-dialogue-translation').waitFor();
  assert.equal(await labTranslation.getAttribute('aria-expanded'), 'true');
  await labTranslation.click();
  assert.equal(await labTranslation.getAttribute('aria-expanded'), 'false');
  await tab.getByTestId('panel-lab-next-btn').click();
  assert.equal(await counter(), '2/2');
  assert.equal(await labTranslation.getAttribute('aria-expanded'), 'false');
  try {
    const requested = tab.waitForRequest((request) => request.url().endsWith('/api/translate/lines') &&
      request.postDataJSON().lines.includes('2話の2番。'));
    await labTranslation.click();
    await requested;
    await tab.getByTestId('panel-lab-edit-btn').click();
    await tab.getByTestId('dialogue-editor-text').fill('直した文。');
    await tab.getByTestId('dialogue-editor-save').click();
    await tab.getByTestId('dialogue-editor').waitFor({ state: 'detached' });
    pendingFrench.resolve();
    await labTranslation.and(tab.locator('[aria-busy="false"]')).waitFor();
    assert.equal(await labTranslation.getAttribute('aria-expanded'), 'false', 'an old reply cannot reveal an edited line');
    assert.equal(await tab.getByTestId('panel-lab-dialogue-translation').count(), 0);
    await labTranslation.click();
    const failure = tab.getByRole('alert').filter({ hasText: serviceError });
    await failure.waitFor();
    await labTranslation.click();
    await tab.getByTestId('panel-lab-dialogue-translation').waitFor();
    await failure.waitFor({ state: 'detached' });
    assert.deepEqual(requests.slice(-2), [['直した文。'], ['直した文。']]);
  } finally {
    pendingFrench.resolve();
  }
  assert.deepEqual(targets, ['en', 'en', 'fr', 'fr', 'fr', 'fr', 'fr']);
  console.log('ok - Scroll and Panel Lab share per-sentence reveals, with keyboard activation, translation fallback, stale-reply protection and service error recovery');

  const downloadContext = await browser.newContext({ locale: 'en-GB', serviceWorkers: 'block' });
  const downloadTab = await downloadContext.newPage();
  await downloadContext.addInitScript(() => localStorage.setItem('test_reader', 'download-translation'));
  const allowTranslation = Promise.withResolvers();
  const allowImage = Promise.withResolvers();
  await downloadTab.route('**/api/translate/lines', async (route) => {
    const { lines } = route.request().postDataJSON();
    if (lines.includes('1話の1番。')) await allowTranslation.promise;
    await route.fulfill({ json: { translations: lines.map((line) => `Downloaded ${line}`) } });
  });
  await downloadTab.route('**/chapter_0001/page_002.webp', async (route) => {
    if (route.request().resourceType() === 'fetch') await allowImage.promise;
    await route.continue();
  });
  const refreshChapterCache = () => downloadTab.evaluate(async () => {
    const { auth, getFirebaseAuthHeaders } = await import('/src/firebase.ts');
    const { setCachedChapter } = await import('/src/utils/clientCache.ts');
    const response = await fetch('/data/processed/test-comic/chapter_0001/data.json', {
      headers: await getFirebaseAuthHeaders(),
    });
    if (!response.ok) throw new Error(`Chapter refresh failed: ${response.status}`);
    setCachedChapter('test-comic', await response.json(), auth.currentUser.uid);
  });
  try {
    await downloadTab.goto(`${site}/app`);
    await downloadTab.evaluate(async () => {
      const { auth, signInWithGoogle } = await import('/src/firebase.ts');
      const { setComicPreference } = await import('/src/utils/comicPreferences.ts');
      await signInWithGoogle();
      setComicPreference(localStorage, auth.currentUser.uid, 'test-comic', { showTranslation: true });
    });
    await downloadTab.getByTestId('account-btn').waitFor();
    const translationRequest = downloadTab.waitForRequest((request) => request.url().endsWith('/api/translate/lines') &&
      request.postDataJSON().lines.includes('1話の1番。'));
    await downloadTab.reload();
    await translationRequest;
    const imageRequest = downloadTab.waitForRequest((request) => request.url().endsWith('/chapter_0001/page_002.webp') &&
      request.resourceType() === 'fetch');
    await downloadTab.getByTestId('chapter-more-btn').click();
    await downloadTab.getByTestId('chapter-more').getByTestId('offline-save-chapter').click();
    await imageRequest;
    allowTranslation.resolve();
    await downloadTab.getByText('Downloaded 1話の1番。', { exact: true }).waitFor();
    await refreshChapterCache();
    allowImage.resolve();
    await downloadTab.getByRole('status').filter({ hasText: 'Chapter available offline.' }).waitFor();
    await refreshChapterCache();
    const savedTranslation = await downloadTab.evaluate(async () => {
      const { auth } = await import('/src/firebase.ts');
      const { getOfflineChapter } = await import('/src/utils/offlineStudy.ts');
      const chapter = await getOfflineChapter(auth.currentUser.uid, 'test-comic', 'chapter_0001');
      return chapter?.panels[0].dialogues[0].translation_en;
    });
    assert.equal(savedTranslation, 'Downloaded 1話の1番。');
    console.log('ok - an offline chapter keeps the translation completed during download across online cache refreshes');
  } finally {
    allowTranslation.resolve();
    allowImage.resolve();
    await downloadContext.close();
  }
} catch (error) {
  console.error(serverLog.slice(-4500));
  throw error;
} finally {
  await browser?.close();
  if (server.exitCode === null) process.kill(-server.pid);
}
