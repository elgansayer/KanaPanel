// Run with `npm run test:signed-in`.
import { closeComicFilters, openComicFilters, showFreeComics } from './freeComics.mjs';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import { chromium } from 'playwright-core';
import sharp from 'sharp';
import { enlargeText, fits } from './largeText.mjs';
import gallery from '../../src/gallery.json' with { type: 'json' };

const PORT = 3055;
const GEMINI_PORT = 3056;
const site = `http://127.0.0.1:${PORT}`;
const SLUG = 'test-comic';
const { projectId, firestoreDatabaseId } = JSON.parse(fs.readFileSync('firebase-applet-config.json', 'utf8'));
const step = (text) => console.log(`ok - ${text}`);
const wav = Buffer.alloc(44 + 24000);
wav.write('RIFF', 0);
wav.writeUInt32LE(36 + 24000, 4);
wav.write('WAVEfmt ', 8);
[16, 1 | (1 << 16), 24000, 48000, 2 | (16 << 16)].forEach((n, i) => wav.writeUInt32LE(n >>> 0, 16 + 4 * i));
wav.write('data', 36);
wav.writeUInt32LE(24000, 40);

// --- A comic with two chapters of two pages, four panels each ---
const W = 800;
const H = 1200;
const frames = [
  [430, 40, 330, 530],
  [40, 40, 350, 530],
  [430, 620, 330, 540],
  [40, 620, 350, 540],
];
const pageImage = await sharp(
  Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><rect width="100%" height="100%" fill="#fff"/>${frames
      .map(([x, y, w, h], i) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#${'bcd9'[i].repeat(3)}" stroke="#000" stroke-width="6"/>`)
      .join('')}</svg>`
  )
)
  .webp()
  .toBuffer();
const base = `data/processed/${SLUG}`;
const chapters = [1, 2].map((n) => {
  const id = `chapter_000${n}`;
  fs.mkdirSync(`${base}/${id}`, { recursive: true });
  const panels = [1, 2].map((p) => {
    fs.writeFileSync(`${base}/${id}/page_00${p}.webp`, pageImage);
    return {
      panel_id: `${id}_page_00${p}`,
      page_number: p,
      panel_index: 1,
      image_url: `/${base}/${id}/page_00${p}.webp`,
      dialogues: [],
    };
  });
  const chapter = { chapter_id: id, chapter_number: n, title: `Chapter ${n}`, title_kana: `Chapter ${n}` };
  const dataUrl = `/${base}/${id}/data.json`;
  fs.writeFileSync(`${base}/${id}/data.json`, JSON.stringify({ ...chapter, source_uri: '', panels }));
  return { ...chapter, panel_count: 2, data_url: dataUrl, has_spaced_kana: true };
});
const names = { series_slug: SLUG, language: 'ja', english_title: 'Test Comic', series_title: 'テスト', series_title_kana: 'テスト', cover_image_url: `/${base}/chapter_0001/page_001.webp` };
fs.writeFileSync(`${base}/manifest.json`, JSON.stringify({ ...names, source_url: '', chapters }));

// --- A comic with uncut page images, so the Whole page layout and its fallback can be read ---
const wholeSlug = 'whole-page-comic';
const wholeBase = `data/processed/${wholeSlug}`;
const wholeChapterId = 'chapter_0001';
fs.mkdirSync(`${wholeBase}/${wholeChapterId}`, { recursive: true });
for (const name of ['page_1.webp', 'page_2.webp']) fs.writeFileSync(`${wholeBase}/${wholeChapterId}/${name}`, pageImage);
const cropImage = await sharp(pageImage).extract({ left: 100, top: 100, width: 300, height: 200 }).webp().toBuffer();
fs.writeFileSync(`${wholeBase}/${wholeChapterId}/panel_3.webp`, cropImage);
const wholeLine = (text, pageBox) => ({
  speaker_id: 'A', spaced_kana: text, original_jp: text, bbox: [100, 100, 300, 400], page_bbox: pageBox,
});
const wholePage = (id, pageNumber, panelIndex, pageImage, text, pageBox) => ({
  panel_id: `${wholeSlug}_${id}`, page_number: pageNumber, panel_index: panelIndex,
  image_url: `/${wholeBase}/${wholeChapterId}/panel_3.webp`,
  ...(pageImage ? { source_page_url: `/${wholeBase}/${wholeChapterId}/${pageImage}` } : {}),
  is_panel_cut: true, dialogues: [wholeLine(text, pageBox)],
});
const wholePanels = [
  wholePage('p1', 1, 1, 'page_1.webp', 'ねこ です。', [100, 100, 300, 400]),
  wholePage('p2', 1, 2, 'page_1.webp', 'いぬ です。', [100, 500, 300, 800]),
  wholePage('p3', 2, 1, 'page_2.webp', 'みかん です。', [100, 100, 300, 400]),
  wholePage('p4', 2, 2, 'page_2.webp', 'ぶどう です。', [100, 500, 300, 800]),
  wholePage('p5', 3, 1, null, 'もも です。', [100, 100, 300, 400]),
  wholePage('p6', 3, 2, null, 'なし です。', [100, 500, 300, 800]),
];
const wholeChapter = { chapter_id: wholeChapterId, chapter_number: 1, title: 'Whole Page Chapter', title_kana: 'Whole Page Chapter' };
fs.writeFileSync(`${wholeBase}/${wholeChapterId}/data.json`, JSON.stringify({ ...wholeChapter, source_uri: '', panels: wholePanels }));
fs.writeFileSync(`${wholeBase}/manifest.json`, JSON.stringify({
  series_slug: wholeSlug, english_title: 'Whole Page Comic', series_title: 'ホールページ', series_title_kana: 'ホールページ',
  cover_image_url: `/${wholeBase}/${wholeChapterId}/page_1.webp`, source_url: '',
  chapters: [{ ...wholeChapter, panel_count: wholePanels.length, data_url: `/${wholeBase}/${wholeChapterId}/data.json`, has_spaced_kana: true }],
}));
const wholeSeries = {
  series_slug: wholeSlug, english_title: 'Whole Page Comic', series_title: 'ホールページ', series_title_kana: 'ホールページ',
  cover_image_url: `/${wholeBase}/${wholeChapterId}/page_1.webp`, source_site: 'test', start_url: '',
  manifest_url: `/${wholeBase}/manifest.json`, chapter_count: 1,
};

// --- Two five-page comics for whole-page layout and fit: tall portrait pages and one landscape page ---
const tallPage = await sharp(
  Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="2000"><rect width="100%" height="100%" fill="#fff"/>${frames
      .map(([x, y, w, h], i) => `<rect x="${x}" y="${y}" width="${w}" height="${h * 1.6}" fill="#${'dcef'[i].repeat(3)}" stroke="#000" stroke-width="6"/>`)
      .join('')}</svg>`
  )
)
  .webp()
  .toBuffer();
const landscapePage = await sharp(
  Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="800"><rect width="100%" height="100%" fill="#fff"/>${frames
      .map(([x, y, w, h], i) => `<rect x="${x * 2}" y="${y / 2}" width="${w * 2}" height="${h / 2}" fill="#${'dcef'[i].repeat(3)}" stroke="#000" stroke-width="6"/>`)
      .join('')}</svg>`
  )
)
  .webp()
  .toBuffer();
const addStreamSeries = ({ slug, title, order, landscapePageNumber = 0 }) => {
  const dir = `data/processed/${slug}/chapter_0001`;
  fs.mkdirSync(dir, { recursive: true });
  const panels = [1, 2, 3, 4, 5].map((pageNumber) => {
    const wide = pageNumber === landscapePageNumber;
    fs.writeFileSync(`${dir}/page_00${pageNumber}.webp`, wide ? landscapePage : tallPage);
    return {
      panel_id: `${slug}_ch1_p${pageNumber}`,
      page_number: pageNumber,
      panel_index: 1,
      image_url: `/${dir}/page_00${pageNumber}.webp`,
      img_width: wide ? 1600 : 800,
      img_height: wide ? 800 : 2000,
      is_panel_cut: true,
      dialogues: [],
    };
  });
  const info = { chapter_id: 'chapter_0001', chapter_number: 1, title: 'Chapter 1', title_kana: 'Chapter 1' };
  const dataUrl = `/${dir}/data.json`;
  fs.writeFileSync(`${dir}/data.json`, JSON.stringify({ ...info, source_uri: '', panel_order: order, panel_split_mode: 'gutter', panels }));
  const seriesNames = {
    series_slug: slug,
    english_title: title,
    series_title: title,
    series_title_kana: title,
    cover_image_url: `/${dir}/page_001.webp`,
  };
  fs.writeFileSync(
    `data/processed/${slug}/manifest.json`,
    JSON.stringify({ ...seriesNames, source_url: '', chapters: [{ ...info, panel_count: panels.length, data_url: dataUrl, has_spaced_kana: true }] })
  );
  return { ...seriesNames, source_site: 'test', start_url: '', manifest_url: `/data/processed/${slug}/manifest.json`, chapter_count: 1 };
};
const streamSeries = [
  addStreamSeries({ slug: 'ltr-comic', title: 'Left Comic', order: 'ltr', landscapePageNumber: 4 }),
  addStreamSeries({ slug: 'rtl-comic', title: 'Right Comic', order: 'rtl' }),
];
fs.writeFileSync(
  'data/processed/library.json',
  JSON.stringify({ default_series: SLUG, series: [{ ...names, source_site: 'test', start_url: '', manifest_url: `/${base}/manifest.json`, chapter_count: 2 },
    wholeSeries, ...streamSeries,
    ...['A second comic with quite a long name that needs several lines', 'Third'].map((title, i) => ({
      ...names, series_slug: `other-${i}`, english_title: title, original_author: 'Author Name', source_site: 'test', start_url: '', manifest_url: '', chapter_count: 105 * i,
    })),
  ] })
);

// --- Pretend Gemini: finds the four frames and one bubble in the first, and "translates" lines ---
const geminiKeys = [];
const linesAsked = [];
const studyAsked = [];
const gemini = http.createServer(async (req, res) => {
  let body = '';
  for await (const chunk of req) body += chunk;
  geminiKeys.push(req.headers['x-goog-api-key']);
  const into = !body.includes('image/jpeg') && /into natural, concise (\w+)/.exec(body)?.[1];
  const box = ([x, y, w, h]) => [(y / H) * 1000, (x / W) * 1000, ((y + h) / H) * 1000, ((x + w) / W) * 1000].map(Math.round);
  if (into) linesAsked.push(JSON.parse(JSON.parse(body).input));
  const isStudy = body.includes('Give short language study details');
  if (isStudy) studyAsked.push(JSON.parse(JSON.parse(body).input));
  const isJapaneseWord = body.includes('Japanese-to-English manga dictionary');
  const study = studyAsked.at(-1)?.context
    ? {
        pronunciation: 'neko',
        dictionaryForm: '猫',
        partOfSpeech: 'noun',
        meaning: 'domestic cat',
        example: '猫が窓のそばにいる。',
        exampleTranslation: 'The cat is by the window.',
        grammar: '猫 is a noun used with the copula です.',
      }
    : { pronunciation: 'il plø' };
  const ocr = {
    reading_direction: 'rtl',
    panels: frames.map((f) => ({ box_2d: box(f) })),
    dialogues: [
      {
        speaker_id: 'A', language: 'ja', text: '猫です。', reading: 'ねこ です。', romanization: 'neko desu',
        translation: 'It is a cat.', box_2d: [80, 780, 140, 860],
        words: [
          { surface: '猫', kana: 'ねこ', word_type: 'noun' },
          { surface: 'です', kana: 'です', word_type: 'verb' },
          { surface: '。', kana: '。', word_type: 'unknown' },
        ],
      },
    ],
  };
  const text = JSON.stringify(
    isStudy ? study :
      into ? { translations: linesAsked.at(-1).map((line) => `${into}: ${line}`) } :
        isJapaneseWord ? { translation: 'cat', kanji: '猫' } : ocr
  );
  setTimeout(() => {
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ id: 'test', status: 'completed', steps: [{ type: 'model_output', content: [{ type: 'text', text }] }] }));
  }, 1800);
});
await new Promise((resolve) => gemini.listen(GEMINI_PORT, '127.0.0.1', resolve));

// Must be in .env, which the server prefers over its environment.
fs.writeFileSync('.env', `GEMINI_API_KEY=server-test-key-000000000000\nGOOGLE_GEMINI_BASE_URL=http://127.0.0.1:${GEMINI_PORT}\n`);
const server = spawn('npx', ['tsx', 'server.ts'], {
  env: { ...process.env, PORT: String(PORT), NODE_ENV: 'development', DISABLE_HMR: 'true', FIREBASE_AUTH_EMULATOR_HOST: '127.0.0.1:9099', VITE_FIREBASE_EMULATORS: 'true' },
  stdio: ['ignore', 'pipe', 'pipe'],
  detached: true,
});
// The phone app runs on its own origin and has no sign-in cookie. Build it after
// the website has finished its cold start so the two Vite jobs do not compete.
const buildPhoneApp = () => new Promise((resolve) => {
  const build = spawn('npx', ['vite', 'build', '--mode', 'mobile', '--logLevel', 'error'], {
    env: { ...process.env, VITE_API_BASE_URL: site, VITE_FIREBASE_EMULATORS: 'true' },
    stdio: 'inherit',
  });
  build.once('close', resolve);
});
let serverLog = '';
for (const stream of [server.stdout, server.stderr]) stream.on('data', (d) => (serverLog += d));

const browser = await chromium.launch({
  executablePath: process.env.CHROME ?? '/usr/bin/google-chrome',
  // The phone app's page may not otherwise reach the test server on this computer
  args: ['--disable-features=LocalNetworkAccessChecks'],
});
const shots = process.env.SCREENSHOTS;
let shotNumber = 0;
const shot = async (tab, name) => {
  if (shots) await tab.screenshot({ path: `${shots}/${String(++shotNumber).padStart(2, '0')}-${name}.png` });
};
const problems = [];
async function openDevice(viewport, options = {}, prepare = async () => `${site}/app`) {
  const context = await browser.newContext({ viewport, serviceWorkers: 'block', ...options });
  context.setDefaultTimeout(10_000);
  context.setDefaultNavigationTimeout(60_000);
  const tab = await context.newPage();
  tab.on('pageerror', (err) => problems.push(err.message));
  tab.on('console', (msg) => msg.type() === 'error' && problems.push(msg.text()));
  await tab.goto(await prepare(context));
  return tab;
}
/** The display options are on the page twice: beside the comic on wide screens, and in this window. */
const inWindow = (tab, testId) => tab.getByRole('dialog').getByTestId(testId);
/** Opens one page of the options window, from the menu or from another page. */
async function openPage(tab, page) {
  await inWindow(tab, 'options-back').or(inWindow(tab, 'options-text')).waitFor();
  if (await inWindow(tab, 'options-back').count()) await inWindow(tab, 'options-back').click();
  await inWindow(tab, `options-${page}`).click();
}
/** Turns something on or off on the Panel Lab page of the options, from full screen. */
async function switchPanelOption(tab, testId) {
  await tab.getByTestId('panel-lab-display').click();
  await openPage(tab, 'panels');
  await inWindow(tab, testId).click();
  // Not with a key, because the controls stay visible for someone who uses the keyboard
  await tab.getByTestId('options-window').getByRole('button', { name: 'Close' }).click();
  await tab.getByTestId('options-window').waitFor({ state: 'detached' });
}
/** What Panel Lab says the first time, until the reader presses Start. */
async function pressStart(tab) {
  await tab.getByTestId('panel-lab-hint').getByRole('button', { name: 'Start' }).click();
  await tab.getByTestId('panel-lab-hint').waitFor({ state: 'detached' });
}
const focused = (tab) => tab.evaluate(() => document.activeElement?.getAttribute('data-testid') ?? document.activeElement?.getAttribute('aria-label'));
async function until(check, what) {
  for (let i = 0; i < 100; i++) {
    if (await check()) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert.fail(what);
}
const counter = (tab, text) =>
  tab.getByTestId('panel-lab-counter').filter({ hasText: text.replaceAll(' ', '') }).waitFor({ timeout: 20_000 });
const firstInViewPanel = (tab) =>
  tab.evaluate(() => {
    const first = [...document.querySelectorAll('article[data-panel-id]')].find(
      (el) => el.getBoundingClientRect().bottom > innerHeight / 3
    );
    return first?.getAttribute('data-panel-id') ?? null;
  });
async function chooseReaderOption(tab, page, testId) {
  await tab.getByRole('button', { name: 'Options', exact: true }).click();
  await openPage(tab, page);
  await inWindow(tab, testId).click();
  await tab.getByTestId('options-window').getByRole('button', { name: 'Close' }).click();
  await tab.getByTestId('options-window').waitFor({ state: 'detached' });
  await tab.waitForTimeout(250);
}

// --- Panel Lab, used with real touches ---
const lab = (tab) => tab.getByTestId('panel-focus-lab');
const dockHidden = (tab, hidden) =>
  tab.locator(`[data-testid="panel-lab-bottom-dock"][data-hidden="${hidden}"]`).waitFor({ state: 'attached' });
const dialogueText = (tab) => tab.getByTestId('panel-lab-dialogue-text');
const box = (tab, testId) => tab.getByTestId(testId).boundingBox();
/** Moves a finger across the middle of the picture. Without a distance it is a tap. */
async function touchPicture(tab, dx = 0, dy = 0, times = 1) {
  const stage = await box(tab, 'panel-lab-swipe-stage');
  const x = stage.x + stage.width / 2 - dx / 2;
  const y = stage.y + stage.height / 2 - dy / 2;
  const cdp = await tab.context().newCDPSession(tab);
  // Sent without waiting for each answer, or a busy computer would turn two quick taps into two slow ones
  const sent = [];
  const send = (type, touchPoints) => sent.push(cdp.send('Input.dispatchTouchEvent', { type, touchPoints }));
  for (let n = 0; n < times; n += 1) {
    send('touchStart', [{ x, y }]);
    if (dx || dy) for (let i = 1; i <= 6; i += 1) send('touchMove', [{ x: x + (dx * i) / 6, y: y + (dy * i) / 6 }]);
    send('touchEnd', []);
  }
  await Promise.all(sent);
  await cdp.detach();
}
/** Two fingers around `at` that move from one distance to another. */
async function pinch(tab, at, from, to, together = false) {
  const cdp = await tab.context().newCDPSession(tab);
  const fingers = (distance) => [
    { x: at.x - distance / 2, y: at.y, id: 0 },
    { x: at.x + distance / 2, y: at.y, id: 1 },
  ];
  if (!together) await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: fingers(from).slice(0, 1) });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: fingers(from) });
  for (let i = 1; i <= 8; i += 1) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: fingers(from + ((to - from) * i) / 8) });
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
}
async function chooseInMenu(tab, testId) {
  await tab.getByTestId('panel-lab-menu-btn').click();
  await tab.getByTestId(testId).click();
  const close = tab.getByRole('button', { name: 'Close menu' });
  if (await close.count()) await close.click();
  await tab.getByTestId('panel-lab-menu').waitFor({ state: 'detached' });
}

try {
  for (let i = 0; ; i += 1) {
    if (await fetch(`${site}/api/health`).then((r) => r.ok, () => false)) break;
    assert.ok(i < 60, `the server did not start:\n${serverLog}`);
    await new Promise((r) => setTimeout(r, 500));
  }

  // --- Signed out ---
  const image = `/${base}/chapter_0001/page_001.webp`;
  const closed = [
    ['GET', '/api/bootstrap'],
    ['GET', '/data/processed/library.json'],
    ['GET', image],
    ['GET', '/data/scraped/x/manifest.json'],
    ['GET', '/data/uploads/x/y/data.json'],
    ['GET', '/data/cache/panels/x/y.webp'],
    ['GET', '/api/gigaviewer/page?src=x'],
    ['GET', '/api/gigaviewer/episode?url=x'],
    ['GET', `/api/series/scrape-status/${SLUG}`],
    ['GET', '/api/conversion-progress/x'],
    ['GET', '/api/upload/quota'],
    ['GET', '/api/anything-else'],
    ['POST', '/api/session'],
    ['POST', '/api/panels/split-chapter'],
    ['POST', '/api/series/convert-chapter'],
    ['POST', '/api/series/lookup'],
    ['POST', '/api/upload/cloud-ocr'],
    ['POST', '/api/upload/processed'],
    ['POST', '/api/tts/speak'],
    ['POST', '/api/translate/word'],
    ['POST', '/api/translate/lines'],
    ['POST', '/api/translate/study'],
    ['POST', '/api/translate/words/cache-lookup'],
    ['DELETE', '/api/uploads'],
  ];
  for (const [method, path] of closed) {
    const res = await fetch(site + path, { method, headers: { Cookie: 'kanapanel_session=a.9999999999999.b' } });
    assert.equal(res.status, 401, `${method} ${path} must need a sign-in`);
  }
  const community = await fetch(
    `http://127.0.0.1:8085/v1/projects/${projectId}/databases/${firestoreDatabaseId}/documents/communitySeries/some-comic`
  );
  assert.equal(community.status, 403, 'the community gallery must need a sign-in');
  step(`signed out: ${closed.length} addresses and the community gallery are closed`);

  // --- The front page and the pages around the reader ---
  for (const [from, to] of [
    ['/?open=account-deletion', '/app?open=account-deletion'],
    ['/?billing=success&session_id=x', '/app?billing=success&session_id=x'],
  ]) {
    const res = await fetch(site + from, { redirect: 'manual' });
    assert.deepEqual([res.status, res.headers.get('location')], [302, to]);
  }
  for (const path of ['/privacy', '/terms', '/support', '/account-deletion', '/app/privacy/', '/app/account-deletion/', '/robots.txt', '/sitemap.xml']) {
    assert.equal((await fetch(site + path)).status, 200, `${path} opens without an account`);
  }
  for (const width of [360, 1360]) {
    const front = await openDevice({ width, height: 800 }, {}, async () => site);
    const pictures = await front.locator('img, video').evaluateAll((all) => all.flatMap((el) => [el.currentSrc || el.src, el.poster].filter(Boolean)));
    for (const src of new Set([...pictures, `${site}/site/app.mp4`, `${site}/site/share.png`])) {
      assert.equal((await fetch(src)).status, 200, `the front page shows ${src}`);
    }
    await front.locator('#next').click();
    await front.locator('#line button').first().click();
    await front.locator('#meaning').filter({ hasText: 'nyaa: meow' }).waitFor();
    await shot(front, `front-page-${width}`);
    await front.locator('#size').fill('200');
    const wide = await front.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    assert.ok(wide <= 0, `the front page at 200% is ${wide}px too wide on a ${width}px screen`);
    await front.getByRole('link', { name: 'Open the reader' }).filter({ visible: true }).first().click();
    await front.getByTestId('gate-sign-in').waitFor({ timeout: 60_000 }); // Vite optimizes dependencies on first open.
    assert.equal(new URL(front.url()).pathname, '/app');
    await front.context().close();
  }
  step('the front page works at normal and double text size, and leads to the reader');

  // --- The stream reader keeps its page across layout and fit changes, and works with the keyboard ---
  const layoutReader = await openDevice(
    { width: 390, height: 844 },
    { hasTouch: true, isMobile: true },
    async (context) => {
      await context.addInitScript(() => localStorage.setItem('test_reader', 'layout-reader'));
      return `${site}/app`;
    }
  );
  await layoutReader.getByTestId('gate-sign-in').click();
  await layoutReader.getByTestId('chapter-title').waitFor();
  const openLibraryComic = async (slug) => {
    await layoutReader.getByRole('button', { name: 'My comics' }).last().click();
    await layoutReader.getByTestId(`gallery-card-${slug}`).getByRole('button').first().click();
    await layoutReader.getByTestId('panel-stream').waitFor();
    await layoutReader.waitForFunction(() =>
      [...document.querySelectorAll('[data-page-slide] img')].slice(0, 4).every((img) => img.complete && img.naturalWidth > 0)
    );
    await layoutReader.waitForTimeout(100);
  };
  const scrollToPanel = async (id) => {
    // The reader restores its own place just after a comic opens, so put the page back until it stays.
    for (let i = 0; i < 10; i += 1) {
      await layoutReader.locator(`article[data-panel-id="${id}"]`).evaluate((el) => {
        el.scrollIntoView({ block: 'start', behavior: 'instant' });
      });
      await layoutReader.waitForTimeout(100);
      if ((await firstInViewPanel(layoutReader)) === id) return;
    }
  };
  const keepsPlace = async (name, id) => {
    await scrollToPanel(id);
    assert.equal(await firstInViewPanel(layoutReader), id, `${name}: starts at ${id}`);
    for (const [page, testId] of [
      ['panels', 'page-layout-spread'],
      ['panels', 'page-layout-single'],
      ['panels', 'options-page-fit-page'],
      ['panels', 'options-page-fit-width'],
    ]) {
      const before = await firstInViewPanel(layoutReader);
      await chooseReaderOption(layoutReader, page, testId);
      assert.equal(await firstInViewPanel(layoutReader), before, `${name}: stays on ${before} after ${testId}`);
    }
  };

  const spreadRows = () =>
    layoutReader.evaluate(() =>
      [...document.querySelectorAll('[data-testid="page-spread"]')].map((row) => ({
        panels: [...row.querySelectorAll('article[data-panel-id]')].map((el) => el.getAttribute('data-panel-id')),
        lefts: [...row.querySelectorAll('article[data-panel-id]')].map((el) => Math.round(el.getBoundingClientRect().left)),
      }))
    );

  await openLibraryComic('ltr-comic');
  await keepsPlace('left-to-right comic', 'ltr-comic_ch1_p2');
  await keepsPlace('landscape page', 'ltr-comic_ch1_p4');
  await chooseReaderOption(layoutReader, 'panels', 'page-layout-spread');
  const ltrRows = await spreadRows();
  assert.deepEqual(
    ltrRows.map((row) => row.panels),
    [['ltr-comic_ch1_p2', 'ltr-comic_ch1_p3']],
    'left-to-right pages pair in order and the last odd page stays alone'
  );
  assert.ok(ltrRows[0].lefts[0] < ltrRows[0].lefts[1], 'the earlier left-to-right page sits on the left');
  assert.deepEqual(
    await layoutReader.evaluate(() => ({
      cover: Boolean(document.querySelector('article[data-panel-id="ltr-comic_ch1_p1"]')?.closest('[data-testid="page-spread"]')),
      wide: Boolean(document.querySelector('article[data-panel-id="ltr-comic_ch1_p4"]')?.closest('[data-testid="page-spread"]')),
    })),
    { cover: false, wide: false },
    'the cover and the landscape page stand alone'
  );
  await chooseReaderOption(layoutReader, 'panels', 'page-layout-single');
  await openLibraryComic('rtl-comic');
  await keepsPlace('right-to-left comic', 'rtl-comic_ch1_p3');
  await chooseReaderOption(layoutReader, 'panels', 'page-layout-spread');
  const rtlRows = await spreadRows();
  assert.deepEqual(
    rtlRows.map((row) => row.panels),
    [['rtl-comic_ch1_p3', 'rtl-comic_ch1_p2'], ['rtl-comic_ch1_p5', 'rtl-comic_ch1_p4']],
    'right-to-left pages pair with the earlier page later in the row'
  );
  assert.ok(rtlRows[0].lefts[1] > rtlRows[0].lefts[0], 'the earlier right-to-left page sits on the right');
  await chooseReaderOption(layoutReader, 'panels', 'page-layout-single');
  await layoutReader.evaluate(() => {
    window.scrollTo(0, 0);
    document.activeElement?.blur();
  });
  const expectedPageButtons = await layoutReader.locator('[data-page-slide] button').evaluateAll((buttons) =>
    buttons.map((el) => el.getAttribute('aria-label'))
  );
  assert.equal(expectedPageButtons.length, 5, 'every page has a tappable button');
  assert.ok(
    expectedPageButtons.every((label) => /^Zoom panel \d+ of 5$/.test(label ?? '')),
    `page buttons keep their aria-label: ${expectedPageButtons}`
  );
  const streamControls = await layoutReader.evaluate(() => {
    const keyOf = (el) => {
      const article = el.closest('article[data-panel-id]');
      const name = el.getAttribute('data-testid') || el.getAttribute('aria-label') || el.textContent.trim();
      return article ? `${article.getAttribute('data-panel-id')}:${name}` : name;
    };
    const root = document.querySelector('[data-testid="panel-stream"]');
    return [...root.querySelectorAll('button, a[href], input, select, textarea, [tabindex]')]
      .filter((el) => el.tabIndex >= 0 && !el.disabled && el.getClientRects().length > 0)
      .map(keyOf);
  });
  const seen = new Set();
  let leftReader = false;
  for (let i = 0; i < 250 && !leftReader; i += 1) {
    await layoutReader.keyboard.press('Tab');
    const active = await layoutReader.evaluate(() => {
      const el = document.activeElement;
      if (!(el instanceof HTMLElement)) return null;
      const root = document.querySelector('[data-testid="panel-stream"]');
      const style = getComputedStyle(el);
      const article = el.closest('article[data-panel-id]');
      const name = el.getAttribute('data-testid') || el.getAttribute('aria-label') || el.textContent.trim();
      return {
        inside: Boolean(root && root.contains(el)),
        key: article ? `${article.getAttribute('data-panel-id')}:${name}` : name,
        slideButton: el.matches('[data-page-slide] button'),
        label: el.getAttribute('aria-label'),
        focusVisible: el.matches(':focus-visible'),
        visibleOutline: style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) >= 2,
      };
    });
    if (!active) continue;
    if (active.inside) {
      seen.add(active.key);
      assert.ok(active.focusVisible, `keyboard focus is visible on ${active.key}`);
      assert.ok(active.visibleOutline, `keyboard focus has an outline on ${active.key}`);
      if (active.slideButton) {
        assert.ok(expectedPageButtons.includes(active.label), `page button keeps its aria-label: ${active.label}`);
      }
    } else if (seen.size >= streamControls.length) {
      leftReader = true;
    }
  }
  for (const key of streamControls) assert.ok(seen.has(key), `Tab reaches ${key}`);
  for (const label of expectedPageButtons) {
    assert.ok([...seen].some((key) => key.endsWith(`:${label}`)), `every page button is reachable with Tab: ${label}`);
  }
  assert.ok(leftReader, 'Tab leaves the reader without a keyboard trap');
  step('the stream reader keeps its page across layout and fit changes, for both reading directions and a landscape page, and every page and control is reached with Tab');

  await openLibraryComic('ltr-comic');
  await chooseReaderOption(layoutReader, 'panels', 'page-layout-single');
  await chooseReaderOption(layoutReader, 'panels', 'options-page-fit-width');
  await scrollToPanel('ltr-comic_ch1_p3');
  await chooseReaderOption(layoutReader, 'panels', 'options-page-fit-page');
  assert.equal(await firstInViewPanel(layoutReader), 'ltr-comic_ch1_p3', 'fit page starts on the same page');
  await layoutReader.setViewportSize({ width: 844, height: 390 });
  await layoutReader.waitForTimeout(400);
  assert.equal(await firstInViewPanel(layoutReader), 'ltr-comic_ch1_p3', 'turning the phone sideways keeps the page');
  await layoutReader.setViewportSize({ width: 390, height: 844 });
  await layoutReader.waitForTimeout(400);
  assert.equal(await firstInViewPanel(layoutReader), 'ltr-comic_ch1_p3', 'turning the phone back keeps the page');
  await chooseReaderOption(layoutReader, 'panels', 'options-page-fit-width');

  // A zoomed ltr page pans across before the next page comes. A trackpad pinch reaches the
  // same zoom path as two fingers; the stream is still open, so its zoom stays in place.
  const pinchPage = async (id) => {
    await layoutReader.locator(`article[data-panel-id="${id}"] [data-page-slide] button`).evaluate((el) => {
      el.dispatchEvent(
        new WheelEvent('wheel', { deltaY: -139, ctrlKey: true, clientX: 200, clientY: 400, bubbles: true, cancelable: true })
      );
    });
    await layoutReader.waitForTimeout(300);
  };
  const pageZoom = () =>
    layoutReader.evaluate(() =>
      Number(document.querySelector('[data-testid="panel-stream"]')?.style.getPropertyValue('--page-zoom') ?? 0)
    );
  const slideState = (id) =>
    layoutReader.evaluate((panelId) => {
      const article = document.querySelector(`article[data-panel-id="${panelId}"]`);
      const slide = article?.querySelector('[data-page-slide]');
      return slide ? [slide.scrollLeft, slide.scrollWidth, slide.clientWidth] : null;
    }, id);

  await scrollToPanel('ltr-comic_ch1_p4');
  await pinchPage('ltr-comic_ch1_p4');
  assert.ok((await pageZoom()) > 1, 'the pinch zooms the stream');
  await layoutReader.evaluate(() => document.activeElement?.blur());
  await layoutReader.keyboard.press('PageDown');
  await layoutReader.waitForTimeout(200);
  assert.equal(await firstInViewPanel(layoutReader), 'ltr-comic_ch1_p4', 'Page Down pans the zoomed landscape page before moving on');
  const wideSlide = await slideState('ltr-comic_ch1_p4');
  assert.notEqual(wideSlide[0], 0, 'Page Down moved across the wide zoomed page');
  assert.ok(wideSlide[1] > wideSlide[2], 'the zoomed landscape page is wider than its column');
  await layoutReader.keyboard.press('PageDown');
  await layoutReader.waitForTimeout(200);
  await layoutReader.keyboard.press('PageDown');
  await layoutReader.waitForTimeout(500);
  assert.notEqual(await firstInViewPanel(layoutReader), 'ltr-comic_ch1_p4', 'after the page has been panned through, Page Down moves on');

  // A zoomed tall page scrolls down through itself before the next page comes
  await scrollToPanel('ltr-comic_ch1_p2');
  await layoutReader.evaluate(() => document.activeElement?.blur());
  await layoutReader.keyboard.press('PageDown');
  await layoutReader.waitForTimeout(300);
  assert.equal(await firstInViewPanel(layoutReader), 'ltr-comic_ch1_p2', 'Page Down stays on the zoomed tall page');
  const tallSlide = await slideState('ltr-comic_ch1_p2');
  assert.notEqual(tallSlide[0], 0, 'Page Down panned across the tall zoomed page');
  assert.ok(tallSlide[1] > tallSlide[2], 'the zoomed tall page is wider than its column');
  let movedOn = false;
  for (let i = 0; i < 8 && !movedOn; i += 1) {
    await layoutReader.keyboard.press('PageDown');
    await layoutReader.waitForTimeout(500);
    movedOn = (await firstInViewPanel(layoutReader)) !== 'ltr-comic_ch1_p2';
  }
  assert.ok(movedOn, 'Page Down reaches the next page after scrolling through the tall zoomed page');
  step('the stream reader pairs pages in both directions, keeps the page when the phone turns, and Page Down pans a zoomed page before advancing');
  await layoutReader.context().close();

  const phone = await openDevice({ width: 390, height: 844 }, { hasTouch: true, isMobile: true });
  await phone.getByTestId('gate-sign-in').waitFor();
  assert.equal(await phone.getByRole('navigation', { name: 'Primary navigation' }).count(), 0);
  await shot(phone, 'signed-out');
  step('signed out: only the sign-in page is shown');

  // --- Sign in, cut with the free AI conversion ---
  await phone.getByTestId('gate-sign-in').click();
  const openPanelLab = phone.getByRole('button', { name: 'Switch to Panel Lab' });
  await openPanelLab.or(lab(phone)).filter({ visible: true }).first().waitFor();
  if (await openPanelLab.isVisible()) await openPanelLab.click();
  // Whole pages are cut by themselves, without using the free conversion
  await counter(phone, '1 / 8');
  await shot(phone, 'first-time');
  await pressStart(phone);
  assert.equal(geminiKeys.length, 0, 'the automatic cut must not use AI');
  assert.equal(await phone.getByTestId('split-chapter-panels-btn').count(), 0, 'missing text is in the menu, not above the comic');
  await phone.getByTestId('panel-lab-menu-btn').tap();
  await phone.getByTestId('panel-lab-cut').getByText('Read missing text').waitFor();
  await shot(phone, 'cut-by-itself');
  step('pages are cut into panels as soon as the chapter opens');
  await phone.getByTestId('panel-lab-cut').tap();
  await phone.getByTestId('conversion-progress').getByRole('progressbar', { name: 'Pages read' })
    .and(phone.locator('[aria-valuemax="2"][aria-valuenow="0"]')).waitFor();
  await shot(phone, 'progress');
  await counter(phone, '1 / 8');
  await phone.getByTestId('action-notice-banner').getByText('Panels are ready').waitFor();
  await phone.getByRole('button', { name: 'Close message' }).click();
  await phone.getByTestId('action-notice-banner').waitFor({ state: 'detached' });
  assert.ok(geminiKeys.every((key) => key === 'server-test-key-000000000000'));
  step('signed in: pages are cut with AI, with progress and a notice');

  await shot(phone, 'before-reading');
  await phone.getByTestId('panel-bubble-hotspot-1-1').tap();
  await dialogueText(phone).filter({ hasText: 'ねこ' }).waitFor();
  assert.match(await phone.getByTestId('panel-lab-status').textContent(), /^Panel 1 of 8\. ねこ です。$/);
  assert.equal(await dialogueText(phone).locator('xpath=ancestor::*[@aria-live]').count(), 0, 'only the status is read out');
  assert.equal(await dialogueText(phone).getByRole('button', { name: 'ねこ', exact: true }).count(), 1, 'a word is named by itself');
  await dialogueText(phone).getByRole('button', { name: 'ねこ', exact: true }).click();
  await phone.getByTestId('inspect-romaji').getByText('neko', { exact: true }).waitFor();
  assert.deepEqual(studyAsked, [], 'opening a word does not make a study request');
  const studyRequest = phone.waitForRequest((request) => request.url().endsWith('/api/translate/study'));
  await phone.getByTestId('inspect-study-guide').click();
  const studyHeaders = await (await studyRequest).allHeaders();
  const tagReader = await phone.evaluate(async () => (await import('/src/firebase.ts')).auth.currentUser.uid);
  const tagDb = `projects/${projectId}/databases/${firestoreDatabaseId}`;
  const taggedSeries = `${tagDb}/documents/users/${tagReader}/series/${SLUG}`;
  const tagHeaders = { Authorization: studyHeaders.authorization, 'Content-Type': 'application/json' };
  let originalSuggestions = [];
  for (let i = 0; i < 30 && !originalSuggestions.some((tag) => tag.stringValue === 'cats'); i++) {
    const tagDocument = await fetch(`http://127.0.0.1:8085/v1/${taggedSeries}`, { headers: tagHeaders });
    assert.equal(tagDocument.status, 200);
    originalSuggestions = (await tagDocument.json()).fields.tagSuggestions?.arrayValue?.values ?? [];
    if (!originalSuggestions.some((tag) => tag.stringValue === 'cats')) await phone.waitForTimeout(200);
  }
  assert.ok(originalSuggestions.some((tag) => tag.stringValue === 'cats'), 'the OCR chapter saved its tag suggestions');
  const saveTagSuggestions = (values) => fetch(`http://127.0.0.1:8085/v1/${tagDb}/documents:commit`, {
    method: 'POST',
    headers: tagHeaders,
    body: JSON.stringify({ writes: [{
      update: { name: taggedSeries, fields: { tagSuggestions: { arrayValue: { values } } } },
      updateMask: { fieldPaths: ['tagSuggestions'] },
      updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
      currentDocument: { exists: true },
    }] }),
  });
  assert.equal((await saveTagSuggestions([{ stringValue: 'cats' }, { stringValue: 'language:ja' }])).status, 200);
  assert.equal((await saveTagSuggestions([{ stringValue: 'cats,language:ja' }])).status, 403);
  assert.equal((await saveTagSuggestions([{ stringValue: 'cats' }, { integerValue: '1' }])).status, 403);
  assert.equal((await saveTagSuggestions(originalSuggestions)).status, 200);
  step('account rules accept valid tags and reject combined and non-text tags');
  await phone.getByTestId('inspect-dictionary-form').getByText('猫', { exact: true }).waitFor();
  await phone.getByTestId('inspect-part-of-speech').getByText('noun', { exact: true }).waitFor();
  await phone.getByTestId('inspect-comic-sentence').getByText('猫です。', { exact: true }).waitFor();
  await phone.getByTestId('inspect-context-meaning').getByText('domestic cat', { exact: true }).waitFor();
  await phone.getByTestId('inspect-grammar').getByText('猫 is a noun used with the copula です.', { exact: true }).waitFor();
  await phone.getByTestId('inspect-usage-example').getByText('猫が窓のそばにいる。', { exact: true }).waitFor();
  await phone.getByTestId('inspect-usage-translation').getByText('The cat is by the window.', { exact: true }).waitFor();
  assert.deepEqual(studyAsked, [{ text: '猫', context: '猫です。', reading: 'ねこ' }]);

  const studyAudio = [];
  await phone.route('**/api/tts/speak', async (route) => {
    const { kind, text } = route.request().postDataJSON();
    studyAudio.push([kind, text]);
    await route.fulfill({ contentType: 'audio/wav', body: wav });
  });
  await phone.evaluate(() => {
    const NativeAudio = window.Audio;
    window.studyPlaybackRates = [];
    window.restoreStudyAudio = () => { window.Audio = NativeAudio; };
    window.Audio = function (url) {
      const audio = new NativeAudio(url);
      const play = audio.play.bind(audio);
      audio.play = () => {
        window.studyPlaybackRates.push(audio.playbackRate);
        return play();
      };
      return audio;
    };
  });
  const playStudyAudio = async (slow, count) => {
    const play = phone.getByTestId(slow ? 'inspect-listen-slow-btn' : 'inspect-listen-btn');
    await play.click();
    await phone.waitForFunction((expected) => window.studyPlaybackRates.length === expected, count);
    const idle = play.and(phone.getByRole('button', { name: slow ? 'Listen slowly' : 'Listen (Kore)', exact: true }));
    const active = play.and(phone.getByRole('button', { name: 'Stop', exact: true }));
    await idle.or(active).waitFor();
    // Play the fixture through the browser to check its rate, but don't depend
    // on the host audio device firing a timely ended event before the next play.
    await play.evaluate((button) => {
      if (button.getAttribute('aria-label') === 'Stop') button.click();
    });
    await idle.waitFor();
  };
  await playStudyAudio(false, 1);
  await playStudyAudio(true, 2);
  await phone.getByTestId('inspection-window').getByRole('button', { name: 'Close', exact: true }).click();
  await phone.getByTestId('panel-lab-translate-btn').click();
  await playStudyAudio(false, 3);
  await playStudyAudio(true, 4);
  assert.deepEqual(await phone.evaluate(() => window.studyPlaybackRates), [1, 0.75, 1, 0.75]);
  assert.deepEqual(studyAudio, [['word', '猫'], ['sentence', '猫です。']], 'the two speeds use the same audio');
  await phone.evaluate(() => window.restoreStudyAudio());
  await phone.unroute('**/api/tts/speak');
  await phone.getByTestId('inspection-window').getByRole('button', { name: 'Close', exact: true }).click();
  const askStudy = (data) => phone.request.post(`${site}/api/translate/study`, { headers: { Authorization: studyHeaders.authorization }, data });
  const sentenceGuide = await askStudy({ kind: 'sentence', text: 'Il pleut.', source: 'fr', target: 'fr' });
  assert.equal(sentenceGuide.status(), 200);
  assert.deepEqual(await sentenceGuide.json(), { pronunciation: 'il plø' });
  assert.equal((await askStudy({ kind: 'word', text: 'x'.repeat(81), source: 'fr', target: 'en' })).status(), 400);
  assert.equal(studyAsked.length, 2, 'overlong text is rejected before it goes to the language service');
  step('word study shows examples and grammar, and both voices can play a word or sentence at two speeds');
  assert.equal(await lab(phone).getAttribute('data-full-screen'), 'false', 'tapping a bubble does not force full screen');
  await phone.getByTestId('panel-lab-fullscreen-btn').click();
  assert.equal(await lab(phone).getAttribute('data-full-screen'), 'true', 'full screen button fills the screen');
  const displayOptions = phone.getByTestId('options-window');
  const wordBoundaries = displayOptions.getByRole('group', { name: 'Word boundaries' });
  const closeDisplay = () => displayOptions.getByRole('button', { name: 'Close', exact: true }).click();
  const wordButtons = dialogueText(phone).getByRole('button');
  const computedWordColours = () => wordButtons.evaluateAll(async (words) => {
    const pair = words.slice(0, 2);
    await Promise.all(pair.flatMap((word) => word.getAnimations().map((animation) => animation.finished)));
    return pair.map((word) => getComputedStyle(word).color);
  });
  await phone.getByTestId('panel-lab-display').click();
  await wordBoundaries.getByRole('button', { name: 'Colour each word', exact: true }).click();
  await closeDisplay();
  const wordColours = await computedWordColours();
  assert.equal(new Set(wordColours).size, 2, 'neighbouring words have different colours');
  const settingsReaderId = await phone.evaluate(async () => (await import('/src/firebase.ts')).auth.currentUser.uid);
  const settingsUrl = `http://127.0.0.1:8085/v1/projects/${projectId}/databases/${firestoreDatabaseId}/documents/users/${settingsReaderId}`;
  let cloudWordBoundaries;
  for (let i = 0; i < 30 && cloudWordBoundaries !== 'colour'; i++) {
    const res = await fetch(settingsUrl, { headers: { Authorization: 'Bearer owner' } });
    const { fields } = await res.json();
    cloudWordBoundaries = fields?.settings?.mapValue?.fields?.wordBoundaries?.stringValue;
    if (cloudWordBoundaries !== 'colour') await phone.waitForTimeout(200);
  }
  assert.equal(cloudWordBoundaries, 'colour', 'the account saves the word colour option');
  await phone.getByTestId('panel-lab-display').click();
  const fontWeight = displayOptions.getByRole('group', { name: 'Font weight' });
  await fontWeight.getByRole('button', { name: 'Bold', exact: true }).click();
  await wordBoundaries.getByRole('button', { name: 'Colour by word type', exact: true }).click();
  await displayOptions.getByText('Word type colours', { exact: true }).click();
  await displayOptions.getByRole('combobox', { name: 'Noun', exact: true }).selectOption('none');
  await closeDisplay();
  assert.equal(await wordButtons.first().getAttribute('aria-description'), 'Noun');
  assert.equal(await wordButtons.nth(1).getAttribute('aria-description'), 'Verb');
  assert.equal(await wordButtons.first().evaluate((word) => getComputedStyle(word).fontWeight), '700');
  const typedColours = await computedWordColours();
  assert.equal(typedColours[0], await dialogueText(phone).evaluate((line) => getComputedStyle(line).color));
  assert.notEqual(typedColours[1], typedColours[0]);
  let cloudTypography;
  for (let i = 0; i < 30; i++) {
    const res = await fetch(settingsUrl, { headers: { Authorization: 'Bearer owner' } });
    const { fields } = await res.json();
    cloudTypography = fields?.settings?.mapValue?.fields;
    if (cloudTypography?.wordTypeColours?.mapValue?.fields?.noun?.stringValue === 'none') break;
    await phone.waitForTimeout(200);
  }
  assert.equal(cloudTypography?.wordBoundaries?.stringValue, 'type');
  assert.equal(cloudTypography?.wordTypeColours?.mapValue?.fields?.noun?.stringValue, 'none');
  assert.equal(Number(cloudTypography?.fontWeight?.integerValue), 700);
  await phone.getByTestId('panel-lab-display').click();
  await fontWeight.getByRole('button', { name: 'Regular', exact: true }).click();
  await wordBoundaries.getByRole('button', { name: 'Off', exact: true }).click();
  await closeDisplay();
  step('individual colours and font weight appear in the reader and are saved to the account');
  await phone.waitForTimeout(300);
  await shot(phone, 'text');
  const withText = await box(phone, 'panel-lab-swipe-stage');
  assert.ok(withText.height > 560, `the picture keeps most of the screen beside the text, not ${withText.height}px`);
  await phone.getByTestId('panel-lab-menu-btn').tap();
  await shot(phone, 'menu');
  await phone.getByRole('button', { name: 'Close menu' }).tap();
  await phone.getByTestId('panel-lab-display').tap();
  await phone.getByRole('dialog').getByRole('slider', { name: 'Text size', exact: true }).waitFor();
  await phone.waitForTimeout(300);
  await shot(phone, 'text-options');
  // Switches keep the focus, and Tab stays in the window
  await inWindow(phone, 'show-showTranslation').focus();
  await phone.keyboard.press('Space');
  await inWindow(phone, 'show-showTranslation').and(phone.locator('[aria-checked="true"]')).waitFor();
  assert.equal(await focused(phone), 'show-showTranslation', 'changing an option does not move the focus');
  assert.equal(await phone.evaluate(() => document.getElementById('root').inert), true, 'the page behind cannot be used');
  await phone.getByTestId('options-window').getByRole('button', { name: 'Close' }).focus();
  await phone.keyboard.press('Shift+Tab');
  assert.notEqual(await focused(phone), 'Close');
  for (let i = 0; i < 60; i += 1) {
    assert.ok(await phone.evaluate(() => Boolean(document.activeElement?.closest('[role=dialog]'))), 'the focus stays in the window');
    if (i > 0 && (await focused(phone)) === 'Close') break;
    await phone.keyboard.press('Tab');
    assert.ok(i < 59, 'Tab comes round to Close again');
  }
  await phone.keyboard.press('Escape');
  await phone.getByRole('slider', { name: 'Text size', exact: true }).waitFor({ state: 'hidden' });
  assert.equal(await focused(phone), 'panel-lab-display', 'closing gives the focus back');
  assert.equal(await phone.evaluate(() => document.getElementById('root').inert), false);
  await dialogueText(phone).waitFor();
  // Two fingers on the text: the Japanese and the translation grow together, and the size is saved
  const sizes = () => phone.getByTestId('panel-lab-text-sheet').locator('.reader-dialogue').evaluateAll((all) => all.map((el) => parseFloat(getComputedStyle(el).fontSize)));
  const small = await sizes();
  assert.equal(small.length, 2, 'the text and its translation are shown');
  const sheet = await box(phone, 'panel-lab-text-sheet');
  await pinch(phone, { x: 195, y: sheet.y + sheet.height / 2 }, 100, 150);
  const large = await sizes();
  assert.ok(large.every((size, i) => Math.abs(size / small[i] - 1.5) < 0.12), `text grows with two fingers: ${small} to ${large}`);
  await phone.waitForTimeout(400);
  assert.equal(await phone.getByRole('dialog').count(), 0, 'and opens no word');
  await shot(phone, 'text-pinched');
  const grown = await box(phone, 'panel-lab-text-sheet');
  await pinch(phone, { x: 195, y: grown.y + 60 }, 150, 100);
  assert.ok((await sizes()).every((size, i) => Math.abs(size - small[i]) <= 1.5), 'and shrinks again');
  await phone.getByTestId('panel-lab-display').tap();
  await inWindow(phone, 'show-showTranslation').tap();
  await phone.keyboard.press('Escape');
  await switchPanelOption(phone, 'panel-zoom-to-bubble');
  const canvas = phone.getByTestId('panel-canvas-1');
  await phone.waitForFunction((el) => /scale\([1-4]/.test(el.style.transform), await canvas.elementHandle());
  await phone.waitForTimeout(300);
  const bubble = await box(phone, 'panel-bubble-hotspot-1-1');
  const stage = await box(phone, 'panel-lab-swipe-stage');
  assert.ok(Math.abs(bubble.x + bubble.width / 2 - (stage.x + stage.width / 2)) < 12, 'the open bubble is centred');
  const dock = await box(phone, 'panel-lab-bottom-dock');
  assert.ok(bubble.y >= 0 && bubble.y + bubble.height <= dock.y, 'the open bubble is not covered');
  await shot(phone, 'bubble-zoom');
  step('tapping a bubble fills the screen, shows its text and enlarges it');

  // --- Gestures and fading controls ---
  await touchPicture(phone, 0, 200);
  await dialogueText(phone).waitFor({ state: 'detached' });
  const alone = await box(phone, 'panel-lab-swipe-stage');
  assert.equal(alone.height, 844, 'without text the picture has the whole screen');
  await dockHidden(phone, false);
  await shot(phone, 'controls');
  await dockHidden(phone, true);
  await phone.waitForTimeout(350);
  await shot(phone, 'controls-faded');
  await touchPicture(phone);
  await dockHidden(phone, false);
  await touchPicture(phone);
  await dockHidden(phone, true);
  await touchPicture(phone, 0, -200);
  await dialogueText(phone).waitFor();
  await touchPicture(phone, 0, 200);
  await dialogueText(phone).waitFor({ state: 'detached' });
  await phone.getByTestId('action-notice-banner').waitFor({ state: 'detached' });
  await touchPicture(phone, -200);
  await counter(phone, '2 / 8');
  await touchPicture(phone, 200);
  await counter(phone, '1 / 8');
  await touchPicture(phone, 0, 0, 2);
  await phone.waitForTimeout(500);
  const filled = await canvas.boundingBox();
  assert.ok(filled.width >= 389 && filled.height >= 843, `two taps fill the screen, not ${filled.width}x${filled.height}`);
  await shot(phone, 'filled');
  await touchPicture(phone, 0, 0, 2);
  await phone.waitForTimeout(500);
  assert.ok((await canvas.boundingBox()).width <= 390);
  // Two fingers, one of them on a bubble: the picture grows around them and no text opens
  const wholePanel = await canvas.boundingBox();
  const spot = await box(phone, 'panel-bubble-hotspot-1-1');
  await pinch(phone, { x: spot.x + spot.width / 2, y: spot.y + spot.height / 2 }, 40, 120);
  const pinched = await canvas.boundingBox();
  assert.ok(Math.abs(pinched.width / wholePanel.width - 3) < 0.15, `the picture is 3 times as wide, not ${pinched.width / wholePanel.width}`);
  const spotNow = await box(phone, 'panel-bubble-hotspot-1-1');
  assert.ok(Math.abs(spotNow.x + spotNow.width / 2 - (spot.x + spot.width / 2)) < 30, 'it grows around the fingers');
  await phone.waitForTimeout(500);
  assert.equal(await dialogueText(phone).count(), 0, 'a pinch is not a tap');
  await shot(phone, 'pinched');
  const direction = pinched.x < -150 ? 1 : -1;
  await touchPicture(phone, 120 * direction, 0);
  await phone.waitForTimeout(300);
  await counter(phone, '1 / 8');
  const slid = ((await canvas.boundingBox()).x - pinched.x) * direction;
  assert.ok(slid > 40, `one finger slides across the enlarged picture, not ${slid} from ${JSON.stringify(pinched)}`);
  await phone.waitForTimeout(400);
  await pinch(phone, { x: 195, y: 400 }, 160, 30);
  assert.ok(Math.abs((await canvas.boundingBox()).width - wholePanel.width) < 2, 'pinching in shows it whole again');
  // The same with both fingers landing at the same moment, and again back in
  await pinch(phone, { x: 195, y: 400 }, 60, 170, true);
  assert.ok((await canvas.boundingBox()).width > wholePanel.width * 2.5);
  await phone.waitForTimeout(500);
  await pinch(phone, { x: 195, y: 400 }, 200, 40, true);
  assert.ok(Math.abs((await canvas.boundingBox()).width - wholePanel.width) < 2, 'both fingers at once also shrink it');
  await phone.waitForTimeout(500);
  assert.equal(await dialogueText(phone).count(), 0);
  await touchPicture(phone, -200);
  await counter(phone, '2 / 8');
  await touchPicture(phone, 200);
  await counter(phone, '1 / 8');
  step('two fingers make the picture larger and smaller, also on a bubble');
  step('swipes and taps move, show the text, show the controls and fill the screen; the controls fade');

  // --- Sideways, and controls that stay ---
  await phone.setViewportSize({ width: 844, height: 390 });
  await phone.waitForTimeout(500);
  await touchPicture(phone, 0, -200);
  await dialogueText(phone).waitFor();
  await phone.waitForTimeout(300);
  await shot(phone, 'sideways');
  const beside = await box(phone, 'panel-lab-bottom-dock');
  const picture = await box(phone, 'panel-lab-swipe-stage');
  assert.ok(beside.x >= picture.x + picture.width - 1 && picture.height === 390, 'sideways the text is beside the picture');
  for (const [width, height] of [[844, 390], [667, 375], [390, 844], [360, 740], [320, 640]]) {
    await phone.setViewportSize({ width, height });
    await phone.waitForTimeout(150);
    const next = await box(phone, 'panel-lab-next-btn');
    assert.ok(next.x + next.width <= width && next.y + next.height <= height, `Next fits on ${width}x${height}`);
  }
  await shot(phone, 'narrow');
  await phone.setViewportSize({ width: 390, height: 844 });
  await switchPanelOption(phone, 'panel-keep-controls');
  await phone.keyboard.press('Escape');
  await dialogueText(phone).waitFor({ state: 'detached' });
  assert.equal(await lab(phone).getAttribute('data-full-screen'), 'true', 'Escape closes the text first');
  await phone.waitForTimeout(5600);
  await dockHidden(phone, false);
  await phone.keyboard.press('Escape');
  await phone.locator('[data-testid="panel-focus-lab"][data-full-screen="false"]').waitFor();
  step('sideways the text is beside the picture, and the controls can stay visible');

  // --- Automatic bookmark ---
  // Next reads on: this panel's bubble first, then the next panel with its text.
  await phone.getByTestId('panel-lab-text-toggle-btn').tap();
  for (let i = 2; i <= 5; i += 1) {
    await phone.getByTestId('panel-lab-next-btn').tap();
    await counter(phone, `${i} / 8`);
  }
  await dialogueText(phone).filter({ hasText: 'ねこ' }).waitFor();
  await phone.getByTestId('panel-lab-menu-btn').tap();
  await phone.getByTestId('panel-lab-bookmark-btn').filter({ hasText: 'Add to favourites' }).tap();
  await phone.waitForTimeout(4500);
  await phone.reload();
  await counter(phone, '5 / 8');
  step('reloading opens the same panel');

  const desktop = await openDevice({ width: 1280, height: 800 });
  await desktop.getByTestId('gate-sign-in').click();
  await desktop.getByTestId('reader-mode-panel-lab').click();
  await counter(desktop, '5 / 8');
  await pressStart(desktop);
  await shot(desktop, 'second-device');
  const desktopStage = await box(desktop, 'panel-lab-swipe-stage');
  const desktopStudy = await box(desktop, 'panel-lab-study-pane');
  assert.ok(desktopStudy.x >= desktopStage.x + desktopStage.width - 1, 'desktop shows Study pane beside the artwork');
  await desktop.getByRole('button', { name: 'Options', exact: true }).click();
  await desktop.getByTestId('options-panels').click();
  for (const id of ['panel-zoom-to-bubble', 'panel-keep-controls']) {
    assert.equal(await desktop.getByTestId(id).getAttribute('aria-checked'), 'true', id);
  }
  await desktop.getByTestId('options-back').click();
  await desktop.keyboard.press('Escape');
  await desktop.getByTestId('panel-lab-menu-btn').click();
  await shot(desktop, 'second-device-menu');
  await desktop.keyboard.press('Escape');
  step('a second device gets the cut panels, the place and the settings');

  await desktop.getByTestId('panel-lab-next-btn').click();
  await dialogueText(desktop).waitFor();
  await shot(desktop, 'desktop-text');
  await desktop.keyboard.press('Space');
  await counter(desktop, '6 / 8');
  await chooseInMenu(desktop, 'panel-lab-mode-scroll');
  await desktop.getByTestId('panel-lab-next-btn').click();
  await counter(desktop, '7 / 8');
  await desktop.waitForTimeout(1300);
  const seventh = await desktop.getByTestId('panel-canvas-7').boundingBox();
  const scroller = await box(desktop, 'panel-lab-scroll-stage');
  assert.ok(Math.abs(seventh.y + seventh.height / 2 - (scroller.y + scroller.height / 2)) < 12, 'Next scrolls to the panel');
  await shot(desktop, 'scroll-mode');
  await counter(desktop, '7 / 8');
  await desktop.waitForTimeout(4500);
  await phone.reload();
  await counter(phone, '7 / 8');
  step('the first device continues where the second one stopped');

  // --- The phone app ---
  assert.equal(await buildPhoneApp(), 0, 'the phone app must build');
  const serveApp = async (context) => {
    await context.route('https://localhost/**', async (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path.startsWith('/DATA/comics/')) {
        // The browser uses Capacitor's IndexedDB filesystem. A real WebView
        // serves these device files directly, so bridge that URL here.
        const content = await route.request().frame().evaluate((file) => new Promise((resolve, reject) => {
          const open = indexedDB.open('Disc', 1);
          open.onerror = () => reject(open.error);
          open.onsuccess = () => {
            const db = open.result;
            if (!db.objectStoreNames.contains('FileStorage')) {
              db.close();
              resolve(null);
              return;
            }
            const request = db.transaction('FileStorage').objectStore('FileStorage').get(file);
            request.onerror = () => { db.close(); reject(request.error); };
            request.onsuccess = () => { db.close(); resolve(request.result?.content ?? null); };
          };
        }), decodeURIComponent(path));
        if (typeof content !== 'string') return route.fulfill({ status: 404 });
        const json = path.endsWith('.json');
        return route.fulfill({
          contentType: json ? 'application/json' : 'image/webp',
          body: json ? content : Buffer.from(content, 'base64'),
        });
      }
      const file = `dist-mobile${path.replace(/\/$/, '/index.html')}`;
      return fs.existsSync(file) ? route.fulfill({ path: file }) : route.fulfill({ status: 404, body: '' });
    });
    return 'https://localhost/';
  };
  // More comics from publishers' links than one page of the account's list holds, all newer than the reader's own
  const readerId = await phone.evaluate(async () => (await import('/src/firebase.ts')).auth.currentUser.uid);
  const linkComics = Array.from({ length: 25 }, (_, i) =>
    `http://127.0.0.1:8085/v1/projects/${projectId}/databases/${firestoreDatabaseId}/documents/users/${readerId}/series/link-comic-${i}`);
  await Promise.all(linkComics.map(async (url, i) => {
    const text = {
      seriesSlug: `link-comic-${i}`, ownerId: readerId, englishTitle: `Link Comic ${i}`, japaneseTitle: 'リンク', titleKana: 'リンク',
      coverImageUrl: '', sourceSite: 'comic-days.com', startUrl: `https://comic-days.com/episode/${i}`, sourceType: 'scraped',
    };
    const fields = Object.fromEntries(Object.entries(text).map(([k, stringValue]) => [k, { stringValue }]));
    fields.updatedAt = { timestampValue: new Date(Date.now() + 60_000 + i).toISOString() };
    const res = await fetch(url, { method: 'PATCH', headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' }, body: JSON.stringify({ fields }) });
    assert.equal(res.status, 200);
  }));
  const app = await openDevice({ width: 390, height: 844 }, { hasTouch: true, isMobile: true }, serveApp);
  await shot(app, 'app-signed-out');
  await app.getByRole('button', { name: /^Sign in with Google/ }).first().click();
  await app.getByTestId('chapter-title').getByText('Chapter 1').waitFor();
  await app.getByRole('button', { name: 'My comics' }).last().click();
  const appComic = app.getByTestId(`comic-${SLUG}`).filter({ visible: true });
  await appComic.getByText('Test Comic', { exact: true }).waitFor();
  await appComic.getByText('In your account').waitFor();
  await app.waitForFunction(() => [...document.querySelectorAll('main img')].some((el) => el.naturalWidth > 0));
  await app.getByTestId('link-comics-note').waitFor();
  await openComicFilters(app);
  await app.getByTestId('comic-free-filter').click();
  await closeComicFilters(app);
  const appPublisherComics = app.getByRole('button', { name: /^Link Comic / });
  assert.equal(await appPublisherComics.count(), 0, 'the phone app does not list comics from other publishers');
  await shot(app, 'app-my-comics');

  // An administrator checks link comics in the phone app too
  const adminDoc = `http://127.0.0.1:8085/v1/projects/${projectId}/databases/${firestoreDatabaseId}/documents/admins/${encodeURIComponent(await phone.evaluate(async () => (await import('/src/firebase.ts')).auth.currentUser.email))}`;
  const asOwner = { Authorization: 'Bearer owner', 'Content-Type': 'application/json' };
  assert.equal((await fetch(adminDoc, { method: 'PATCH', headers: asOwner, body: '{"fields":{"addedBy":{"stringValue":"owner@example.com"}}}' })).status, 200);
  const uploaded = `data/uploads/${'a'.repeat(32)}/${'b'.repeat(32)}`;
  fs.mkdirSync(uploaded, { recursive: true });
  fs.writeFileSync(`${uploaded}/manifest.json`, JSON.stringify({ series_title: 'Uploaded Comic', chapters: [] }));
  fs.copyFileSync(`${base}/chapter_0001/page_001.webp`, `${uploaded}/page_001.webp`);
  await app.reload();
  await app.getByTestId('account-btn').click();
  await app.getByTestId('open-admin').click();
  await app.getByTestId('admin-comic-row').getByRole('button', { name: 'Look at Uploaded Comic' }).click();
  await app.getByText('Every picture file of this upload').click();
  await app.waitForFunction(() => document.querySelector('[data-testid="admin-comic"] img')?.naturalWidth > 0);
  await shot(app, 'app-admin');
  await app.keyboard.press('Escape');
  await app.getByTestId('admin-comic').waitFor({ state: 'detached' });
  await app.getByRole('button', { name: 'My comics' }).last().click();
  await app.getByText('Link Comic 24').first().waitFor();
  assert.equal(await app.getByTestId('link-comics-note').count(), 0);
  await fetch(adminDoc, { method: 'DELETE', headers: asOwner });
  await app.reload();
  await app.getByRole('button', { name: 'My comics' }).last().click();
  await app.getByTestId('link-comics-note').waitFor();
  await appPublisherComics.first().waitFor({ state: 'hidden' });
  assert.equal(await appPublisherComics.count(), 0, 'without the rights the link comics are hidden again');
  await app.getByTestId('account-btn').click();
  assert.equal(await app.getByTestId('open-admin').count(), 0);
  await app.keyboard.press('Escape');
  step('only administrators see other publishers’ comics and the Administration screen in the phone app');

  await app.getByRole('button', { name: /^Add (a )?comic/ }).first().click();
  const addComic = app.getByRole('dialog');
  await addComic.getByLabel('Choose comic files').setInputFiles('examples/rainy-day-cat.pdf');
  const readPdf = addComic.getByRole('radio', { name: /^Read with AI/ });
  await readPdf.and(addComic.locator(':checked')).waitFor();
  assert.equal(await readPdf.isChecked(), true, 'a signed-in PDF defaults to processing');
  await addComic.getByRole('radio', { name: /^Read with AI/ }).click();
  await addComic.getByTestId('none-left').getByText('You can buy more on our website, kanapanel.com, and use them here with the same account.').waitFor();
  assert.equal(await addComic.locator('a[href]').count(), 0, 'Google Play forbids a link to where packs are sold');
  assert.equal(await addComic.getByRole('button', { name: /[$£€]|buy/i }).count(), 0, 'the phone app sells nothing');
  await app.evaluate(() => (document.documentElement.style.fontSize = '32px'));
  assert.equal(await app.evaluate(() => Math.max(0, document.documentElement.scrollWidth - innerWidth)), 0, 'large text fits');
  await addComic.getByTestId('none-left').scrollIntoViewIfNeeded();
  await shot(app, 'app-none-left');
  await app.evaluate(() => (document.documentElement.style.fontSize = ''));
  await app.keyboard.press('Escape');
  await addComic.waitFor({ state: 'detached' });
  step('the phone app sells nothing, and says in words where more conversions are');
  await Promise.all(linkComics.map((url) => fetch(url, { method: 'DELETE', headers: { Authorization: 'Bearer owner' } })));
  const resumeAppComic = appComic.getByRole('button', { name: /^Test Comic/ });
  await resumeAppComic.getByText('Continue reading · Panel 7').waitFor();
  await resumeAppComic.click();
  await app.getByTestId('reader-mode-switch').click();
  await counter(app, '7 / 8');
  await pressStart(app);
  const appImage = app.getByTestId('panel-canvas-7').locator('img');
  await app.waitForFunction((el) => el.naturalWidth > 0, await appImage.elementHandle());
  assert.match(await appImage.getAttribute('src'), new RegExp(`^${site}/data/.+session=`));
  await shot(app, 'app-panel');
  assert.equal((await fetch((await appImage.getAttribute('src')).replace(/session=.*/, 'session=a.9999999999999.b'))).status, 401);
  const imageToken = (await appImage.getAttribute('src')).split('session=')[1];
  assert.equal((await fetch(`${site}/api/upload/quota?session=${imageToken}`)).status, 401, 'the image token opens only images');
  assert.equal((await fetch(`${site}/data/processed/library.json?session=${imageToken}`)).status, 401);
  assert.equal((await fetch(`${site}/data/processed/library.json?x=.webp?&session=${imageToken}`)).status, 401);
  // Started again on a slow connection: the account does not answer, and the comic is there anyway
  await app.waitForTimeout(1500);
  for (const port of [9099, 8085]) await app.route(`http://127.0.0.1:${port}/**`, () => {});
  await app.reload();
  const startedAt = Date.now();
  await app.getByTestId('panel-canvas-7').locator('img').waitFor({ timeout: 5000 });
  console.log(`the comic opened in ${Date.now() - startedAt} ms without the account`);
  await counter(app, '7 / 8');
  await app.getByTestId('panel-lab-next-btn').click();
  await counter(app, '8 / 8');
  assert.equal(await app.getByRole('button', { name: /^Sign in/i }).count(), 0, 'a signed-in reader is not asked to sign in');
  // The counter renders before the reader saves the new place. Stay offline until it is durable.
  await app.waitForFunction(slug => Object.keys(localStorage).some(key => {
    if (!key.includes('kanapanel.progress.v2')) return false;
    const place = JSON.parse(localStorage.getItem(key));
    return place?.seriesSlug === slug && place.panelNumber === 8;
  }), SLUG);
  await app.unroute('http://127.0.0.1:9099/**');
  await app.unroute('http://127.0.0.1:8085/**');
  // Back online: the account still says panel 7, but the reader went on here
  await app.reload();
  await app.getByTestId('account-btn').waitFor();
  await app.waitForTimeout(1500);
  await counter(app, '8 / 8');
  // Wait for the offline move to sync. The other device must read that revision before
  // moving back, otherwise its stale write is correctly rejected.
  const readCloudPlace = async (slug = SLUG, pending = false) => {
    const url = `http://127.0.0.1:8085/v1/projects/${projectId}/databases/${firestoreDatabaseId}/documents/users/${readerId}/progress/${slug}`;
    const response = await fetch(url, { headers: { Authorization: 'Bearer owner' } });
    if (pending && response.status === 404) return null;
    assert.equal(response.status, 200, `the account place must be readable, got ${response.status}`);
    const { fields } = await response.json();
    return {
      chapterId: fields.lastChapterId?.stringValue ?? '',
      panelId: fields.panelId?.stringValue ?? '',
      panelNumber: Number(fields.panelNumber?.integerValue ?? fields.panelNumber?.doubleValue ?? 0),
      revision: fields.revision?.stringValue ?? '',
    };
  };
  const readAccountPanel = async () => (await readCloudPlace()).panelNumber;
  const waitForSyncedPanel = async (number) => {
    for (let i = 0; ; i++) {
      const panel = await readAccountPanel();
      if (panel === number) return;
      assert.ok(i < 60, `expected account panel ${number}, got ${panel}`);
      await phone.waitForTimeout(250);
    }
  };
  await waitForSyncedPanel(8);
  const onlinePosition = await readCloudPlace();
  await counter(phone, '7 / 8');
  await phone.getByTestId('panel-lab-prev-btn').click();
  await counter(phone, '6 / 8');
  await phone.waitForTimeout(4500);
  assert.deepEqual(await readCloudPlace(), onlinePosition, 'a stale second device cannot replace the synced position');
  await phone.reload();
  await counter(phone, '8 / 8');
  for (const number of [7, 6]) {
    await phone.getByTestId('panel-lab-prev-btn').click();
    await counter(phone, `${number} / 8`);
  }
  await waitForSyncedPanel(6);
  // The place from another device arrives while the reader is touching the comic: it is only offered
  for (const port of [9099, 8085]) {
    await app.route(`http://127.0.0.1:${port}/**`, (route) => setTimeout(() => route.continue().catch(() => {}), 1200));
  }
  await app.reload();
  await counter(app, '8 / 8');
  await touchPicture(app);
  // A setting changed before the account answers is kept
  await app.getByRole('button', { name: 'Options', exact: true }).or(app.getByTestId('panel-lab-display')).last().click();
  await openPage(app, 'text');
  const romaji = inWindow(app, 'show-showRomaji');
  await romaji.click();
  await app.keyboard.press('Escape');
  await app.keyboard.press('Escape');
  await app.getByTestId('action-notice-go-btn').waitFor({ timeout: 25_000 });
  await app.getByTestId('action-notice-banner').getByText('You last read panel 6 on another device.').waitFor();
  await counter(app, '8 / 8');
  await shot(app, 'app-offer');
  await app.getByTestId('action-notice-go-btn').click();
  await counter(app, '6 / 8');
  for (const port of [9099, 8085]) await app.unroute(`http://127.0.0.1:${port}/**`);
  await app.getByTestId('panel-lab-display').click();
  assert.equal(await romaji.getAttribute('aria-checked'), 'true', 'the account must not undo a setting just changed');
  await romaji.click();
  await app.keyboard.press('Escape');
  await phone.getByTestId('panel-lab-next-btn').click();
  await counter(phone, '7 / 8');
  await phone.keyboard.press('Escape');
  await waitForSyncedPanel(7);
  step('the phone app opens the reader\'s own comics of the account at once, without those from publishers, at the same place, and does not move while it is touched');

  // --- The free conversion is used up ---
  const api = (tab, path, body, headers = {}) =>
    tab.evaluate(
      async ([url, json, extra]) => {
        const { getFirebaseAuthHeaders } = await import('/src/firebase.ts');
        const res = await fetch(url, {
          method: json ? 'POST' : 'GET',
          headers: { 'Content-Type': 'application/json', ...(await getFirebaseAuthHeaders()), ...extra },
          body: json ? JSON.stringify(json) : undefined,
        });
        return { status: res.status, body: await res.json() };
      },
      [path, body, headers]
    );
  const second = JSON.parse(fs.readFileSync(`${base}/chapter_0002/data.json`, 'utf8'));
  const cut = { seriesSlug: SLUG, chapterId: 'chapter_0002', chapterTitle: 'Chapter 2', panels: second.panels, useAi: true };
  assert.equal((await api(phone, '/api/upload/quota')).body.quota.totalRemaining, 0);
  const calls = geminiKeys.length;
  const withoutCredit = await api(phone, '/api/panels/split-chapter', cut);
  assert.equal(withoutCredit.body.panelSplitMode, 'gutter');
  assert.match(withoutCredit.body.notice, /free AI conversion/);
  assert.equal(geminiKeys.length, calls, 'no AI is used without a credit');
  const ownKey = 'reader-own-key-1111111111111';
  const withKey = await api(phone, '/api/panels/split-chapter', cut, { 'X-Gemini-Key': ownKey });
  assert.equal(withKey.body.panelSplitMode, 'ai');
  assert.deepEqual([...new Set(geminiKeys.slice(calls))], [ownKey]);
  const leaked = spawn('grep', ['-rl', ownKey, 'data']);
  assert.equal(await new Promise((r) => leaked.on('close', r)), 1, 'the own key must not be written to disk');
  assert.ok(!serverLog.includes(ownKey), 'the own key must not be logged');
  step('one free conversion, then cutting without AI, or with the reader\'s own key, which is not kept');

  // --- Automatic bookmark in the list, and the upload window ---
  await phone.getByTestId('open-chapters-btn').click();
  await shot(phone, 'chapters');
  const drawer = phone.getByRole('dialog', { name: 'Test Comic' });
  assert.equal(await drawer.getByText(/Add a comic|Upload|My comics/).count(), 0, 'comics are added and chosen only in My comics');
  await phone.getByTestId('auto-bookmark-btn').getByText('Chapter 1 · Panel 7').waitFor();
  await phone.getByRole('tab', { name: 'Favourites (1)' }).click();
  await phone.getByTestId('drawer-bookmarks-list').getByText('Panel 5', { exact: true }).waitFor();
  await shot(phone, 'bookmarks');
  await phone.getByTestId('auto-bookmark-btn').click();
  await counter(phone, '7 / 8');
  await phone.getByTestId('reader-mode-switch').click();
  const pageImageLocator = phone.locator('[data-page-slide] img').first();
  await pageImageLocator.scrollIntoViewIfNeeded();
  await phone.waitForTimeout(500);
  const narrow = await pageImageLocator.boundingBox();
  await pinch(phone, { x: 195, y: narrow.y + narrow.height / 2 }, 60, 150);
  const wide = await pageImageLocator.boundingBox();
  assert.ok(Math.abs(wide.width / narrow.width - 2.5) < 0.15, `pages grow with two fingers, not ${wide.width / narrow.width}`);
  assert.ok(Math.abs(wide.y + wide.height / 2 - (narrow.y + narrow.height / 2)) < 30, 'and stay under them');
  assert.equal(await phone.getByRole('dialog').count(), 0, 'a pinch does not open the page');
  assert.equal(await phone.evaluate(() => document.documentElement.scrollWidth), 390, 'only the page slides sideways');
  await shot(phone, 'scroll-pinched');
  await pinch(phone, { x: 195, y: 400 }, 250, 40);
  assert.equal(Math.round((await pageImageLocator.boundingBox()).width), Math.round(narrow.width));
  await phone.getByTestId('reader-mode-switch').click();
  await counter(phone, '1 / 8');
  await phone.getByTestId('panel-bubble-hotspot-1-1').waitFor();
  await phone.getByTestId('panel-lab-menu-btn').click();
  await phone.getByTestId('panel-lab-menu').waitFor();
  assert.equal(await phone.getByTestId('panel-lab-cut').count(), 0, 'the text that was read is still there');
  await phone.keyboard.press('Escape');
  await phone.getByTestId('panel-lab-menu').waitFor({ state: 'detached' });
  // A comic saved only on the device is cut there
  const onDevice = await phone.evaluate(async (slug) => {
    const { cutDeviceChapter } = await import('/src/native/cutPages.ts');
    const at = `/data/processed/${slug}/chapter_0002`;
    const chapter = { chapter_id: 'c', chapter_number: 1, title: 'c', panels: [1, 2].map((n) => ({
      panel_id: `p${n}`, page_number: n, image_url: `${at}/page_00${n}.webp`, dialogues: [] })) };
    const cut = await cutDeviceChapter(chapter, '/device/me/comic/c/data.json', 'rtl', () => {});
    return cut.panels.map((p) => p.image_url);
  }, SLUG);
  assert.equal(onDevice.length, 8);
  assert.ok(onDevice.every((url) => url.startsWith('/device/me/comic/c/cut_')));
  step('pages grow with two fingers while scrolling, and comics on the device are cut there');
  const continueCard = phone.getByTestId('continue-reading');
  const onCard = (place) => continueCard.getByText(`Chapter 1 · Panel ${place.panelNumber}`, { exact: true });
  // A pending local place may be ahead of the account after switching layouts.
  // Save a deliberately chosen panel before testing the passive reopen actions.
  await phone.goto(`${site}/app/comics`);
  const openingPlace = await continueCard.getByText(/Chapter 1 · Panel \d+/).innerText();
  const openingPanel = Number(openingPlace.match(/Panel (\d+)/)?.[1]);
  assert.ok(openingPanel >= 1 && openingPanel <= 8, 'My comics shows a local place');
  const beforeMove = await readCloudPlace();
  await phone.getByTestId('continue-reading-btn').click();
  await counter(phone, `${openingPanel} / 8`);
  const moveBack = openingPanel === 8 || (openingPanel > 1 && openingPanel + 1 === beforeMove.panelNumber);
  const delta = moveBack ? -1 : 1;
  const stepPanel = async (panelNumber) => {
    await touchPicture(phone, moveBack ? 200 : -200);
    await counter(phone, `${panelNumber} / 8`);
  };
  let resumePanel = openingPanel + delta;
  await stepPanel(resumePanel);
  if (resumePanel === beforeMove.panelNumber) {
    resumePanel += delta;
    await stepPanel(resumePanel);
  }
  const waitForAccountPanel = async (panelNumber, priorRevision) => {
    for (let attempts = 0; ; attempts++) {
      assert.ok(attempts < 100, 'the deliberately chosen panel is saved to the account');
      const place = await readCloudPlace();
      if (place.panelNumber === panelNumber && place.revision !== priorRevision) {
        assert.equal(place.chapterId, 'chapter_0001');
        return place;
      }
      await phone.waitForTimeout(100);
    }
  };
  let savedPlace = await waitForAccountPanel(resumePanel, beforeMove.revision);
  const sameSavedPlace = async () => {
    const { chapterId, panelId, panelNumber } = await readCloudPlace();
    assert.deepEqual([chapterId, panelId, panelNumber], [savedPlace.chapterId, savedPlace.panelId, savedPlace.panelNumber]);
  };
  const showReaderTabs = async () => {
    // Advancing a panel enters full screen, where the navigation tabs are inert.
    if (await lab(phone).getAttribute('data-full-screen') === 'true') {
      await phone.keyboard.press('Escape');
      await lab(phone).and(phone.locator('[data-full-screen="false"]')).waitFor();
    }
  };
  await showReaderTabs();
  await phone.getByRole('button', { name: 'My comics' }).last().click();
  await onCard(savedPlace).waitFor();
  await shot(phone, 'my-comics');
  if (shots) await phone.screenshot({ path: `${shots}/my-comics-full.png`, fullPage: true });
  assert.ok((await box(phone, 'continue-reading')).y < 160, 'the comic comes first');
  assert.ok((await phone.getByLabel('Chapter link').boundingBox()).y < 600, 'adding from a link needs no scrolling');
  assert.equal(await phone.getByText('Sign out').count(), 0, 'the account is only behind the account button');
  assert.equal(await readAccountPanel(), savedPlace.panelNumber, 'opening the library kept the bookmark');
  await sameSavedPlace();
  await phone.getByTestId('continue-reading-btn').click();
  await counter(phone, `${resumePanel} / 8`);
  await sameSavedPlace();
  await phone.getByRole('button', { name: 'My comics' }).last().click();
  await onCard(savedPlace).waitFor();
  await phone.getByTestId(`comic-more-${SLUG}`).click();
  await shot(phone, 'comic-details');
  await phone.getByTestId('comic-details').getByRole('button', { name: 'Continue reading' }).click();
  await counter(phone, `${resumePanel} / 8`);
  await sameSavedPlace();
  // The remaining reading scenarios use the first panel's text.
  if (resumePanel !== 1) {
    for (let panel = resumePanel - 1; panel >= 1; panel--) {
      await touchPicture(phone, 200);
      await counter(phone, `${panel} / 8`);
    }
    resumePanel = 1;
    savedPlace = await waitForAccountPanel(resumePanel, savedPlace.revision);
    await showReaderTabs();
  }
  await phone.getByRole('button', { name: 'My comics' }).last().click();
  await phone.getByTestId(`comic-more-${SLUG}`).click();
  await phone.keyboard.press('Escape');
  await phone.getByTestId('comic-details').waitFor({ state: 'detached' });
  await phone.getByTestId('account-btn').click();
  await phone.getByTestId('account-menu').getByRole('button', { name: 'Sign out' }).waitFor();
  await shot(phone, 'account-menu');
  await phone.keyboard.press('Escape');
  await phone.getByTestId('account-menu').waitFor({ state: 'detached' });
  assert.match(await focused(phone), /^account-btn$/);
  // --- Very large system text, as on a phone set to 200% ---
  await enlargeText(phone);
  const fitsPage = async (name) => {
    await fits(phone, name);
    assert.ok((await phone.locator('header').first().boundingBox()).height <= 60, `the top bar keeps one row on ${name}`);
  };
  await fitsPage('my-comics');
  await onCard(savedPlace).waitFor();
  await phone.getByTestId('continue-reading-btn').click();
  await counter(phone, `${resumePanel} / 8`);
  await phone.evaluate(() => scrollTo(0, 0));
  await fitsPage('panel-lab');
  assert.ok((await box(phone, 'panel-lab-bottom-dock')).height < 80, 'the controls keep one row with large text');
  const panelTop = (await box(phone, 'panel-focus-lab')).y;
  assert.ok(panelTop < 220, `the panel starts at ${panelTop}px on the first screen with large text`);
  // Measure the artwork visible beneath the sticky controls and inside the viewport.
  const artSpace = await phone.getByTestId('panel-lab-swipe-stage').evaluate((stage) => {
    const rect = stage.getBoundingClientRect();
    const x = (rect.left + rect.right) / 2;
    let visible = 0;
    for (let y = Math.ceil(Math.max(0, rect.top)); y < Math.min(innerHeight, rect.bottom); y++) {
      if (stage.contains(document.elementFromPoint(x, y + 0.5))) visible++;
    }
    return { visible, viewport: innerHeight };
  });
  assert.ok(artSpace.visible >= artSpace.viewport / 2,
    `the panel has ${artSpace.visible}px visible in a ${artSpace.viewport}px viewport at 200% text`);
  await phone.getByTestId('panel-lab-menu-btn').click();
  await fitsPage('menu');
  await phone.keyboard.press('Escape');
  await phone.getByRole('button', { name: 'Options', exact: true }).click();
  await fitsPage('options');
  await openPage(phone, 'text');
  await phone.getByRole('dialog').getByRole('slider', { name: 'Text size', exact: true }).waitFor();
  await fitsPage('text-options');
  for (const page of ['colours', 'panels', 'voice']) {
    await openPage(phone, page);
    await fitsPage(`options-${page}`);
  }
  const speed = phone.getByRole('dialog').getByRole('slider', { name: 'Voice Speed' });
  await speed.fill('85');
  await phone.getByRole('button', { name: 'Slower voice' }).click();
  assert.equal(await phone.getByRole('dialog').getByTestId('voice-speed-value').textContent(), '0.80×');
  await speed.scrollIntoViewIfNeeded();
  await fitsPage('voice-speed');
  await inWindow(phone, 'voice-maker-local').click();
  await inWindow(phone, 'voice-maker-local').scrollIntoViewIfNeeded();
  await fitsPage('voice-makers');
  await inWindow(phone, 'voice-maker-kanapanel').click();
  await openPage(phone, 'translation');
  await inWindow(phone, 'translation-maker-own').click();
  await inWindow(phone, 'translation-service').scrollIntoViewIfNeeded();
  await fitsPage('translation-makers');
  await inWindow(phone, 'translation-maker-kanapanel').click();
  await phone.keyboard.press('Escape');
  await inWindow(phone, 'options-text').waitFor();
  await phone.keyboard.press('Escape');
  await phone.getByTestId('chapter-more-btn').click();
  await fitsPage('chapter-more');
  await phone.keyboard.press('Escape');
  await phone.getByTestId('account-btn').click();
  await fitsPage('account-menu');
  await phone.getByTestId('open-account').click();
  await phone.getByTestId('start-delete-account-btn').waitFor();
  await fitsPage('account');
  // A failed deletion says why, and keeps saying it
  await phone.route('**/api/uploads', (route) => route.fulfill({ status: 500, json: { error: 'The server is busy.' } }));
  await phone.getByTestId('start-delete-account-btn').click();
  await phone.getByLabel(/^Type DELETE/).fill('DELETE');
  await phone.getByTestId('confirm-delete-account-btn').click();
  await phone.getByTestId('account-legal-modal').getByRole('alert').waitFor();
  await phone.waitForTimeout(500);
  assert.ok(await phone.getByTestId('account-legal-modal').getByRole('alert').isVisible(), 'the error stays');
  await fitsPage('account-delete');
  await phone.unroute('**/api/uploads');
  await phone.keyboard.press('Escape');
  await phone.getByTestId('reader-mode-switch').click();
  await fitsPage('whole-pages');
  // The zoom window: Close is in reach, and the arrow keys move the enlarged picture
  await phone.getByRole('button', { name: 'Zoom panel 1 of 8' }).click();
  const lightbox = phone.getByTestId('panel-lightbox');
  for (let i = 0; i < 3; i += 1) await lightbox.getByRole('button', { name: 'Zoom in' }).click();
  assert.equal(await focused(phone), 'Zoom in', 'zooming does not move the focus');
  const scrolled = () => phone.getByTestId('lightbox-stage').evaluate((el) => [el.scrollLeft, el.scrollTop, el.scrollWidth - el.clientWidth]);
  const middle = await scrolled();
  assert.ok(middle[0] > 50 && Math.abs(middle[0] - middle[2] / 2) < 3, `the picture grows around its middle, not ${middle}`);
  await phone.keyboard.press('ArrowRight');
  await phone.keyboard.press('ArrowUp');
  const moved = await scrolled();
  assert.ok(moved[0] > middle[0] + 20 && moved[1] < middle[1], `the arrow keys move the picture: ${middle} to ${moved}`);
  await fitsPage('zoom');
  await lightbox.getByRole('button', { name: 'Close' }).click();
  await lightbox.waitFor({ state: 'detached' });
  await phone.getByTestId('listen-sentence-btn-1-1').scrollIntoViewIfNeeded();
  await fitsPage('scroll-text');
  await phone.evaluate(() => scrollTo(0, 0));
  await phone.getByTestId('open-chapters-btn').click();
  await fitsPage('chapters');
  await phone.keyboard.press('Escape');
  await phone.getByTestId('reader-mode-switch').click();
  await phone.getByRole('button', { name: 'My comics' }).last().click();
  step('with text at 200% every page fits and the comic is on the first screen');

  await desktop.getByRole('button', { name: 'My comics' }).first().click();
  await desktop.getByTestId('continue-reading').waitFor();
  await shot(desktop, 'desktop-my-comics');
  // --- Whole page: the chosen bubble's text is under the complete page, and the page stays across modes ---
  const wholeCard = desktop.getByTestId('gallery-card-whole-page-comic');
  await wholeCard.scrollIntoViewIfNeeded();
  await wholeCard.getByRole('button').first().click();
  await desktop.getByTestId('reader-mode-stream').click();
  await desktop.getByTestId('panel-stream').waitFor();
  await desktop.locator('article[data-panel-id="whole-page-comic_p4"]').evaluate((el) => el.scrollIntoView({ block: 'start', behavior: 'instant' }));
  // Straight after scrolling, the page of the panel in view opens (clicked in place, as the bar is above the page).
  const openWholePageInPlace = async () => {
    await desktop.getByTestId('chapter-more-btn').evaluate((button) => button.click());
    await desktop.getByTestId('chapter-more-whole-page').click();
  };
  await openWholePageInPlace();
  const wholeImage = desktop.getByTestId('whole-page-image');
  await wholeImage.waitFor();
  await desktop.waitForFunction((el) => el.naturalWidth > 300, await wholeImage.elementHandle());
  assert.match((await wholeImage.getAttribute('src')) ?? '', /page_2\.webp$/, 'Whole page opens the original image for the page being read');
  const { width, height } = await sharp(pageImage).metadata();
  const originalSize = await wholeImage.evaluate((image) => ({
    width: image.naturalWidth, height: image.naturalHeight, ratio: image.clientWidth / image.clientHeight,
  }));
  assert.deepEqual([originalSize.width, originalSize.height], [width, height], 'the displayed image has the complete original dimensions');
  assert.ok(Math.abs(originalSize.ratio - width / height) < 0.01, 'the original page aspect ratio is preserved');
  const wholeText = desktop.getByTestId('whole-page-text');
  await wholeText.getByText('Page 2', { exact: true }).first().waitFor();
  await desktop.getByTestId('whole-page-dialogue-text').filter({ hasText: 'ぶどう' }).waitFor();
  const wholePicture = await wholeImage.boundingBox();
  const wholeTextArea = await wholeText.boundingBox();
  assert.ok(wholeTextArea.y >= wholePicture.y + wholePicture.height - 2, 'the bubble text is under the complete page');
  await desktop.getByTestId('whole-page-bubble-1').click();
  await desktop.getByTestId('whole-page-dialogue-text').filter({ hasText: 'みかん' }).waitFor();
  await shot(desktop, 'whole-page');
  // Going back to the scrolling pages keeps the same page and panel.
  await desktop.getByTestId('reader-mode-stream').click();
  await desktop.getByTestId('panel-stream').waitFor();
  await desktop.waitForFunction(() => {
    const r = document.querySelector('article[data-panel-id="whole-page-comic_p3"]')?.getBoundingClientRect();
    return Boolean(r && r.top < innerHeight / 2 && r.bottom > 0);
  }, { timeout: 5000 });
  // The next page has no uncut image, so the panel view shows its first panel there.
  await openWholePageInPlace();
  await desktop.getByTestId('whole-page-image').waitFor();
  await desktop.getByTestId('whole-page-next-btn').click();
  await desktop.getByTestId('panel-stream').waitFor();
  assert.equal(await desktop.getByTestId('reader-mode-stream').getAttribute('aria-pressed'), 'true');
  await desktop.waitForFunction(() => {
    const r = document.querySelector('article[data-panel-id="whole-page-comic_p5"]')?.getBoundingClientRect();
    return Boolean(r && r.top < innerHeight / 2 && r.bottom > 0);
  }, { timeout: 5000 });
  step('the Whole page layout shows the chosen bubble under the complete page and keeps the page across mode switches');
  await phone.getByTestId('open-upload-pipeline-btn').click();
  await phone.getByText('AI conversions left: 0').waitFor();
  await fitsPage('upload');
  await phone.getByText('Use my own Gemini key').click();
  await shot(phone, 'upload');
  await phone.getByLabel('Gemini API key').fill(ownKey);
  await phone.getByTestId('own-key-save').click();
  await phone.getByText('Using your own Gemini key').waitFor();
  await phone.keyboard.press('Escape');
  step('the bookmark list and the upload window work');

  // --- Who makes the voice and the translation ---
  const sentTo = [];
  const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' };
  let googleRefuses = false;
  await phone.route(/generativelanguage\.googleapis\.com/, async (route) => {
    const body = route.request().postDataJSON();
    sentTo.push({ who: 'google', key: route.request().headers()['x-goog-api-key'], body });
    if (googleRefuses) return route.fulfill({ status: 400, headers: cors, body: '{"error":{"details":[{"reason":"API_KEY_INVALID"}]}}' });
    const content = body.response_format.type === 'audio'
      ? { type: 'audio', mime_type: 'audio/wav', data: wav.toString('base64') }
      : { type: 'text', text: '{"translation":"cat from Google","kanji":"猫"}' };
    await route.fulfill({ headers: cors, json: { steps: [{ type: 'model_output', content: [content] }] } });
  });
  await phone.route('http://127.0.0.1:50021/**', async (route) => {
    const url = new URL(route.request().url());
    sentTo.push({ who: 'voicevox', path: url.pathname, speaker: url.searchParams.get('speaker') });
    if (url.pathname === '/synthesis') return route.fulfill({ headers: cors, contentType: 'audio/wav', body: wav });
    await route.fulfill({ headers: cors, json: url.pathname === '/speakers'
      ? [{ name: 'Metan', styles: [{ id: 2, name: 'Normal' }, { id: 7, name: 'Calm' }] }] : { speedScale: 1 } });
  });
  await phone.route('http://127.0.0.1:11434/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    sentTo.push({ who: 'ollama', path, body: route.request().postDataJSON() });
    await route.fulfill({ headers: cors, json: path === '/v1/models'
      ? { data: [{ id: 'nomic-embed-text' }, { id: 'small-model' }] }
      : { choices: [{ message: { content: '{"translation":"cat from my computer","kanji":"猫"}' } }] } });
  });
  phone.on('request', (req) => {
    if (/\/api\/(tts|translate)/.test(req.url())) sentTo.push({ who: 'kanapanel', path: new URL(req.url()).pathname });
  });
  const chosen = (name) => sentTo.splice(0).filter((s) => s.who !== name);
  // One pretend company for each kind of interface
  const companies = {
    'api.openai.com': 'openai', 'api.elevenlabs.io': 'eleven', 'japaneast.tts.speech.microsoft.com': 'azure',
    'api.anthropic.com': 'claude', 'openrouter.ai': 'openrouter', 'api.mistral.ai': 'mistral', 'api.deepseek.com': 'deepseek',
    'api.groq.com': 'groq', 'api.x.ai': 'xai',
  };
  await phone.route((url) => url.hostname in companies, async (route) => {
    const url = new URL(route.request().url());
    const who = companies[url.hostname];
    const headers = route.request().headers();
    const key = headers['x-api-key'] ?? headers['xi-api-key'] ?? headers['ocp-apim-subscription-key'] ?? headers.authorization?.replace('Bearer ', '');
    sentTo.push({ who, key, path: url.pathname, body: route.request().postData() });
    const answer = JSON.stringify({ translation: `cat from ${who}`, kanji: '猫' });
    if (/speech|cognitiveservices\/v1$/.test(url.pathname)) return route.fulfill({ headers: cors, contentType: 'audio/mpeg', body: wav });
    const replies = [
      [/voices\/list/, [{ ShortName: 'en-US-A', DisplayName: 'A', Locale: 'en-US', Gender: 'Male' }, { ShortName: 'ja-JP-NanamiNeural', DisplayName: 'Nanami', Locale: 'ja-JP', Gender: 'Female' }]],
      [/v2\/voices/, { voices: [{ voice_id: 'v1', name: 'Hana' }] }],
      [/models/, { data: [{ id: 'text-embedding-9', display_name: 'x' }, { id: 'claude-haiku-test', display_name: 'Haiku' }, { id: 'gpt-5.4-mini' }] }],
      [/messages/, { content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: answer }] }],
      [/chat\/completions/, { choices: [{ message: { content: answer } }] }],
    ];
    await route.fulfill({ headers: cors, json: replies.find(([path]) => path.test(url.pathname))[1] });
  });
  await phone.getByTestId('continue-reading-btn').click();
  await counter(phone, '1 / 8');
  await phone.getByRole('button', { name: 'Options', exact: true }).click();
  await shot(phone, 'options');
  await openPage(phone, 'voice');
  await inWindow(phone, 'voice-maker-own').click();
  await inWindow(phone, 'preview-voice-btn').click();
  await until(() => sentTo.length > 0, 'the sound is asked from Google');
  assert.equal(sentTo[0].key, ownKey);
  assert.deepEqual(chosen('google'), [], 'with the own key only Google gets the text');
  for (const [service, label, voice] of [['openai', 'OpenAI', 'marin'], ['eleven', 'ElevenLabs', 'v1'], ['azure', 'Microsoft Azure', 'ja-JP-NanamiNeural']]) {
    await inWindow(phone, 'voice-service').selectOption(service);
    if (service === 'azure') await phone.getByRole('dialog').getByLabel('Azure region').fill('japaneast');
    await phone.getByRole('dialog').getByLabel(`${label} API key`).fill(`${service}-${ownKey}`);
    await inWindow(phone, 'own-key-save').click();
    await inWindow(phone, 'voice-status').getByText('Connected.').waitFor();
    assert.equal(await inWindow(phone, 'voice-pick').inputValue(), voice);
    assert.equal(await inWindow(phone, 'voice-option-Kore').count(), 0, 'other companies have their own voices');
    await inWindow(phone, 'preview-voice-btn').click();
    await until(() => sentTo.some((s) => s.body?.includes('漫画')), `${service} speaks`);
    assert.ok(sentTo.every((s) => s.key === `${service}-${ownKey}`), 'each company gets only its own key');
    assert.deepEqual(chosen(service), []);
  }
  await shot(phone, 'voice-company');
  await inWindow(phone, 'voice-maker-local').click();
  await inWindow(phone, 'voice-connect').click();
  await inWindow(phone, 'voice-status').getByText('Connected.').waitFor();
  await inWindow(phone, 'voice-pick').selectOption('7');
  await inWindow(phone, 'preview-voice-btn').click();
  await until(() => sentTo.some((s) => s.path === '/synthesis'), 'the own server speaks');
  assert.equal(sentTo.find((s) => s.path === '/synthesis').speaker, '7');
  assert.deepEqual(chosen('voicevox'), []);
  // A message lies above the window, beside its Close button, and Tab reaches it
  await inWindow(phone, 'voice-maker-own').click();
  googleRefuses = true;
  await inWindow(phone, 'voice-service').selectOption('gemini');
  // A voice not heard before, because sounds are kept
  await phone.getByRole('dialog').locator('[data-testid^="voice-option-"]').last().click();
  const message = phone.getByTestId('action-notice-banner');
  await message.waitFor();
  await fitsPage('message');
  const messageBox = await message.boundingBox();
  const closeBox = await phone.getByTestId('options-window').getByRole('button', { name: 'Close' }).boundingBox();
  assert.ok(messageBox.x + messageBox.width <= closeBox.x, 'a message does not cover Close');
  await phone.getByTestId('options-window').getByRole('button', { name: 'Close' }).focus();
  await phone.keyboard.press('Shift+Tab');
  assert.equal(await focused(phone), 'Close message');
  await phone.keyboard.press('Enter');
  await message.waitFor({ state: 'detached' });
  googleRefuses = false;
  await inWindow(phone, 'voice-maker-local').click();
  sentTo.length = 0;
  await openPage(phone, 'translation');
  await inWindow(phone, 'translation-maker-own').click();
  await phone.keyboard.press('Escape');
  await phone.keyboard.press('Escape');

  await phone.getByTestId('panel-bubble-hotspot-1-1').click();
  const translateAgain = async (name, expected) => {
    await phone.getByTestId('panel-lab-dialogue-text').getByRole('button').first().click();
    await phone.getByRole('button', { name: `Translate again (${name})`, exact: true }).click();
    await phone.getByTestId('inspect-translation').getByText(expected).waitFor();
  };
  await translateAgain('Google Gemini', 'cat from Google');
  await phone.getByRole('button', { name: 'Listen (My computer)', exact: true }).waitFor();
  assert.deepEqual(chosen('google'), []);
  googleRefuses = true;
  await phone.getByTestId('inspect-translate-again').click();
  await phone.getByText('Google Gemini refused your key.').waitFor();
  assert.equal(await phone.getByTestId('inspect-translation').textContent(), 'cat from Google', 'the known translation stays');
  assert.deepEqual(chosen('google'), [], 'a refused key does not send the text to anyone else');
  await shot(phone, 'translate-again');
  assert.equal(await phone.getByTestId('inspect-report').count(), 0, 'nothing to report to us about another company');

  const saveButton = phone.getByTestId('inspect-save-btn');
  assert.equal(await saveButton.textContent(), 'Save');
  await saveButton.click();
  await phone.getByTestId('inspect-saved-note').getByText('Saved to island').waitFor();
  assert.ok((await phone.getByTestId('inspect-saved-note').boundingBox()).height < 80, 'the popup keeps one line with large text');
  const buttons = await phone.getByTestId('inspection-actions').getByRole('button').all();
  const tops = await Promise.all(buttons.map(async (b) => Math.round((await b.boundingBox()).y)));
  assert.equal(new Set(tops).size, 1, 'the buttons keep one row with large text');
  assert.equal(await saveButton.textContent(), 'Saved');
  await shot(phone, 'saved-note');
  await saveButton.click();
  await phone.getByTestId('inspect-saved-note').getByText('Removed from island').waitFor();
  assert.equal(await saveButton.textContent(), 'Save');

  // A held finger names the button and does not press it
  const tooltip = phone.getByTestId('tooltip');
  const closeButton = phone.getByTestId('inspection-window').getByRole('button', { name: 'Close', exact: true });
  const corner = await closeButton.boundingBox();
  const touches = await phone.context().newCDPSession(phone);
  await touches.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: corner.x + 20, y: corner.y + 20 }] });
  await tooltip.getByText('Close', { exact: true }).waitFor();
  await touches.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await shot(phone, 'tooltip');
  await tooltip.waitFor({ state: 'detached' });
  await phone.getByTestId('inspect-listen-btn').hover();
  await tooltip.getByText('Listen (My computer)', { exact: true }).waitFor();
  await closeButton.click();
  await phone.getByTestId('inspection-window').waitFor({ state: 'detached' });
  assert.equal(await tooltip.count(), 0, 'pressing a button hides its name');
  const translate = phone.getByTestId('panel-lab-translate-btn');
  const place = await translate.boundingBox();
  await touches.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: place.x + 20, y: place.y + 20 }] });
  await tooltip.getByText('Translate', { exact: true }).waitFor();
  await touches.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await phone.waitForTimeout(300);
  assert.equal(await phone.getByTestId('inspection-window').count(), 0, 'holding a button does not press it');
  await translate.tap();
  await phone.getByTestId('inspection-window').waitFor();
  await shot(phone, 'sentence');
  await phone.keyboard.press('Escape');

  // Each place shows only the romaji and English chosen for it
  await phone.getByTestId('panel-lab-display').click();
  await openPage(phone, 'text');
  for (const key of ['sentenceRomaji', 'sentenceEnglish']) await inWindow(phone, `show-${key}`).click();
  await inWindow(phone, 'show-wordRomaji').scrollIntoViewIfNeeded();
  await shot(phone, 'what-to-show');
  await phone.keyboard.press('Escape');
  await phone.keyboard.press('Escape');
  await translate.click();
  await phone.getByTestId('inspect-show-english').waitFor();
  assert.equal(await phone.getByTestId('inspect-romaji').count() + (await phone.getByTestId('inspect-translation').count()), 0);
  await shot(phone, 'english-hidden');
  await phone.getByTestId('inspect-show-english').click();
  await phone.getByTestId('inspect-translation').getByText('It is a cat.').waitFor();
  await phone.keyboard.press('Escape');
  await dialogueText(phone).getByRole('button').first().click();
  await phone.getByTestId('inspect-romaji').waitFor();
  await phone.getByTestId('inspect-translation').waitFor();
  await phone.keyboard.press('Escape');

  for (const [service, label] of [['openai', 'OpenAI'], ['claude', 'Claude (Anthropic)'], ['openrouter', 'OpenRouter'], ['mistral', 'Mistral'], ['deepseek', 'DeepSeek'], ['groq', 'Groq'], ['xai', 'xAI (Grok)']]) {
    await phone.getByTestId('panel-lab-display').click();
    await openPage(phone, 'translation');
    await inWindow(phone, 'translation-service').selectOption(service);
    if (service !== 'openai') {
      await phone.getByRole('dialog').getByLabel(`${label} API key`).fill(`${service}-${ownKey}`);
      await inWindow(phone, 'own-key-save').click();
    }
    await inWindow(phone, 'translation-status').getByText('Connected.').waitFor();
    assert.equal(await inWindow(phone, 'translation-pick').inputValue(), service === 'claude' ? 'claude-haiku-test' : 'gpt-5.4-mini');
    await phone.keyboard.press('Escape');
    await phone.keyboard.press('Escape');
    await translateAgain(label, `cat from ${service}`);
    assert.ok(sentTo.every((s) => s.key === `${service}-${ownKey}`), 'each company gets only its own key');
    assert.deepEqual(chosen(service), []);
    await phone.keyboard.press('Escape');
  }

  await phone.getByTestId('panel-lab-display').click();
  await openPage(phone, 'translation');
  await shot(phone, 'translation-company');
  await inWindow(phone, 'translation-maker-local').click();
  await inWindow(phone, 'translation-connect').click();
  await inWindow(phone, 'translation-status').getByText('Connected.').waitFor();
  assert.equal(await inWindow(phone, 'translation-pick').inputValue(), 'small-model');
  await phone.getByRole('dialog').getByLabel('AI server address').fill('http://192.168.1.5:11434');
  await inWindow(phone, 'translation-connect').click();
  await inWindow(phone, 'translation-status').getByText(/https for another one/).waitFor();
  await phone.keyboard.press('Escape');
  await phone.keyboard.press('Escape');
  await translateAgain('My own AI', 'cat from my computer');
  assert.deepEqual(chosen('ollama'), []);
  await phone.keyboard.press('Escape');
  await phone.getByTestId('panel-lab-display').click();
  await openPage(phone, 'voice');
  await inWindow(phone, 'voice-maker-kanapanel').click();
  await openPage(phone, 'translation');
  await inWindow(phone, 'translation-maker-kanapanel').click();
  await phone.keyboard.press('Escape');
  await phone.keyboard.press('Escape');
  step('the reader chooses who makes the voice and the translation, and only that maker gets the text');

  // What AI wrote can be reported from inside the phone app
  const appBubble = app.getByTestId('panel-bubble-hotspot-1-1');
  for (let i = 0; i < 12 && !(await appBubble.isVisible()); i++) {
    await app.getByTestId('panel-lab-prev-btn').click();
    await app.waitForTimeout(150);
  }
  if (!(await dialogueText(app).count())) await appBubble.click();
  await app.getByTestId('panel-lab-translate-btn').click();
  await app.getByTestId('inspect-report').click();
  await shot(app, 'app-report');
  await app.getByTestId('report-offensive').click();
  await app.getByTestId('inspect-saved-note').filter({ hasText: 'Report sent' }).waitFor();
  const reports = await fetch(
    `http://127.0.0.1:8085/v1/projects/${projectId}/databases/${firestoreDatabaseId}/documents/aiReports`,
    { headers: { Authorization: 'Bearer owner' } }
  ).then((r) => r.json());
  assert.equal(reports.documents.length, 1);
  assert.equal(reports.documents[0].fields.reason.stringValue, 'offensive');
  assert.ok(reports.documents[0].fields.translation.stringValue);
  const refused = await phone.evaluate(async () => {
    const { sendAiReport, loadAiReports } = await import('/src/services/aiReports.ts');
    const report = { reason: 'wrong', kana: 'a', original: 'a', translation: 'a', maker: 'a' };
    return Promise.all([sendAiReport('somebodyElse', report), loadAiReports()].map((job) => job.then(() => 'allowed', () => 'refused')));
  });
  assert.deepEqual(refused, ['refused', 'refused'], 'readers cannot report as somebody else, nor read all reports');
  await app.keyboard.press('Escape');
  step('a translation is reported without leaving the app');

  // --- Language Island with very large text ---
  await dialogueText(phone).getByRole('button').first().click();
  await saveButton.click();
  await phone.keyboard.press('Escape');
  await phone.keyboard.press('Escape');
  await phone.keyboard.press('Escape');
  await phone.getByRole('button', { name: /^Island/ }).last().click();
  await phone.getByTestId('island-list').waitFor();
  await fitsPage('island');
  if (shots) await phone.screenshot({ path: `${shots}/big-island-full.png`, fullPage: true });
  await phone.getByTestId('island-export-btn').click();
  await fitsPage('island-export');
  const download = phone.waitForEvent('download');
  await phone.getByTestId('island-export').getByRole('button', { name: /^Anki/ }).click();
  assert.equal((await download).suggestedFilename(), 'kanapanel.anki.txt');
  step('Language Island fits with large text and has one Export button');

  // --- A reader and a comic of other languages ---
  await phone.getByRole('button', { name: 'My comics' }).last().click();
  await phone.getByTestId('continue-reading-btn').click();
  await phone.getByRole('button', { name: 'Options', exact: true }).click();
  await openPage(phone, 'translation');
  await inWindow(phone, 'reader-language').selectOption('th');
  await phone.locator('html[lang="th"]').waitFor({ state: 'attached' });
  await inWindow(phone, 'menus-in-english').click(); // `menus.mjs` tests the Thai menus
  await phone.locator('html[lang="en"]').waitFor({ state: 'attached' });
  await fitsPage('options-language');
  await inWindow(phone, 'translate-under-comic').click();
  await phone.keyboard.press('Escape');
  await phone.keyboard.press('Escape');
  await phone.getByTestId('panel-bubble-hotspot-1-1').tap();
  const underComic = phone.getByTestId('panel-lab-dialogue-translation');
  await underComic.getByText('Thai: 猫です。').waitFor();
  assert.equal(await underComic.locator('xpath=ancestor-or-self::*[@lang][1]').getAttribute('lang'), 'th', 'a screen reader changes its voice');
  assert.deepEqual(linesAsked, [['猫です。', '猫です。']], 'one batch preserves both dialogue positions');
  await shot(phone, 'thai-reader');
  await phone.keyboard.press('Escape');
  await phone.keyboard.press('Escape'); // the text first, then the full screen
  await phone.getByRole('button', { name: 'My comics' }).last().click();
  await openComicFilters(phone);
  await phone.getByTestId('comic-language-picker').selectOption('*');
  await phone.getByTestId('comic-language-picker').selectOption('ar');
  await showFreeComics(phone);
  const arGalleryCount = gallery.filter((comic) => comic.language === 'ar').length;
  await phone.getByRole('status').filter({ hasText: new RegExp(`^${arGalleryCount} comics found[.]$`) }).waitFor();
  await fitsPage('free-comics');
  const arabicHat = phone.getByTestId('gallery-card-free-lost-hat-ar');
  if (!(await arabicHat.count())) {
    await openComicFilters(phone);
    await phone.getByRole('searchbox', { name: 'Search comics by title, author or publisher' })
      .fill(gallery.find((comic) => comic.slug === 'free-lost-hat-ar').english);
    await closeComicFilters(phone);
  }
  await arabicHat.getByRole('button').first().click();
  await phone.getByTestId('gallery-guide-read').click();
  await counter(phone, '1 / 5');
  await phone.getByTestId('panel-bubble-hotspot-1-1').tap();
  await dialogueText(phone).filter({ hasText: 'قبعتي' }).waitFor();
  assert.deepEqual(await dialogueText(phone).evaluate((el) => [getComputedStyle(el).direction, el.closest('[lang]').lang]), ['rtl', 'ar']);
  await underComic.getByText('หมวกของฉันอยู่ไหน').waitFor();
  assert.equal(linesAsked.length, 1, 'free comics have their translations with them');
  await fitsPage('arabic-comic');
  await shot(phone, 'arabic-comic');
  await phone.getByTestId('panel-lab-display').click();
  await openPage(phone, 'translation');
  await inWindow(phone, 'translate-under-comic').click();
  await inWindow(phone, 'reader-language').selectOption('en');
  // Closes the options, the text, the enlarged bubble and the full screen, one after another
  for (let i = 0; i < 6 && (await phone.getByTestId('panel-lab-display').count()); i += 1) {
    await phone.keyboard.press('Escape');
    await phone.waitForTimeout(300);
  }
  step('lines are translated into Thai, and a free comic is found by its language and read from right to left');

  // --- Resetting asks first ---
  await phone.getByRole('button', { name: 'Options', exact: true }).click();
  await inWindow(phone, 'reset-options').click();
  await fitsPage('reset');
  assert.equal(await phone.evaluate(() => document.activeElement.textContent), 'Keep');
  await phone.keyboard.press('Enter');
  assert.equal(await focused(phone), 'reset-options');
  await phone.keyboard.press('Escape');

  // --- The phone app without an account ---
  const guest = await openDevice({ width: 393, height: 851 }, { hasTouch: true, isMobile: true }, serveApp);
  await guest.getByTestId('empty-add-comic').waitFor();
  const empty = guest.getByTestId('empty-library');
  assert.equal(await empty.getByRole('button', { name: 'KanaPanel comics' }).count(), 0);
  assert.equal(await empty.getByText('Use a link, your own PDF or page images.').count(), 0);
  await enlargeText(guest);
  await fits(guest, 'app-empty');
  assert.equal(await guest.getByRole('button', { name: /^Sign in/ }).count(), 1, 'signing in is offered once');
  await guest.getByTestId('empty-add-comic').tap();
  await guest.getByTestId('add-comic').waitFor();
  await fits(guest, 'app-add-comic');
  const guestUpload = guest.getByTestId('add-comic');
  const showPages = guestUpload.getByRole('radio', { name: /^Show the pages/ });
  const guestAi = guestUpload.getByRole('radio', { name: /^Read with AI/ });
  const pdf = fs.readFileSync('examples/rainy-day-cat.pdf');
  for (const name of ['comic.pdf', 'another-comic.pdf']) {
    await guestUpload.getByLabel('Choose comic files').setInputFiles({ name, mimeType: 'application/pdf', buffer: pdf });
    await showPages.and(guest.locator(':checked')).waitFor();
    assert.equal(await showPages.isChecked(), true, 'each PDF defaults to offline import');
    await guestAi.click();
    await guestAi.and(guest.locator(':checked')).waitFor();
    await guestUpload.getByRole('button', { name: 'Sign in with Google', exact: true }).waitFor();
    assert.equal(await guest.getByRole('alert').count(), 0, 'a PDF is not an error');
    assert.equal(await guestUpload.locator('button[type=submit], [data-testid="upload-submit-btn"]:enabled').count(), 0,
      'a guest cannot start AI conversion');
    if (name === 'comic.pdf') {
      await guest.keyboard.press('Escape');
      await guestUpload.waitFor({ state: 'detached' });
      await guest.getByTestId('empty-add-comic').tap();
    }
  }
  await fits(guest, 'app-add-pdf');
  await showPages.click();
  await guestUpload.getByText('Edit details', { exact: true }).click();
  await guestUpload.getByRole('textbox', { name: 'Title' }).scrollIntoViewIfNeeded();
  await guest.keyboard.press('Escape');
  await guestUpload.waitFor({ state: 'detached' });
  await guest.getByTestId('empty-add-comic').tap();
  await guestUpload.getByLabel('Choose comic files').setInputFiles({
    name: 'page.webp', mimeType: 'image/webp', buffer: fs.readFileSync('public/gallery/free-cat-clock-en/panel_1.webp'),
  });
  await showPages.and(guest.locator(':checked')).waitFor();
  assert.equal(await showPages.isChecked(), true, 'switching to an image restores offline import');
  await showPages.click();
  assert.equal(await showPages.isChecked(), true);
  await guestUpload.getByText('Edit details', { exact: true }).click();
  await guestUpload.getByRole('textbox', { name: 'Title' }).scrollIntoViewIfNeeded();
  await fits(guest, 'app-add-fields');
  await guest.keyboard.press('Escape');
  await guest.getByRole('button', { name: 'My comics' }).click();
  await guest.getByRole('heading', { name: 'My comics' }).waitFor();
  await fits(guest, 'app-my-comics');
  // Only active languages are shown as chips. Adding a language keeps the first one.
  const englishPill = guest.getByTestId('comic-language-en');
  const banglaPill = guest.getByTestId('comic-language-bn');
  const picker = guest.getByTestId('comic-language-picker');
  const banglaComic = guest.getByTestId('comic-free-lost-hat-bn');
  const filterToggle = guest.getByTestId('comic-filter-toggle');
  assert.equal(await picker.isVisible(), false, 'the narrow layout starts with filters collapsed');
  await openComicFilters(guest);
  const comicSearch = guest.getByTestId('comic-search-field');
  const query = comicSearch.getByRole('searchbox');
  await query.fill('القط');
  const clearSearch = comicSearch.getByRole('button', { name: 'Clear' });
  await guest.setViewportSize({ width: 320, height: 851 });
  const [fieldBox, queryBox, clearBox] = await Promise.all([comicSearch.boundingBox(), query.boundingBox(), clearSearch.boundingBox()]);
  assert.ok(queryBox.width >= 80, 'the query stays editable in the narrow layout at double text size');
  assert.ok(clearBox.x >= queryBox.x + queryBox.width, 'Clear stays at the end when the query is right to left');
  assert.ok(clearBox.x + clearBox.width <= fieldBox.x + fieldBox.width, 'Clear is inside the search border');
  await guest.setViewportSize({ width: 393, height: 851 });
  await clearSearch.click();
  assert.equal(await query.inputValue(), '');
  assert.equal(await query.evaluate((element) => element === document.activeElement), true);
  await englishPill.waitFor();
  const savedTextSearch = guest.getByTestId('local-comic-text-search');
  assert.equal(await savedTextSearch.isVisible(), false, 'saved text search stays in the advanced menu');
  const advancedSearch = guest.getByTestId('comic-filter-sheet').getByText('Advanced search', { exact: true });
  await advancedSearch.press('Enter');
  await savedTextSearch.waitFor();
  assert.equal(await guest.getByTestId('library-recommendations').count(), 0);
  assert.equal(await savedTextSearch.getByRole('searchbox').isVisible(), false);
  await savedTextSearch.getByText('Search text in saved comics', { exact: true }).press('Enter');
  await savedTextSearch.getByRole('searchbox').waitFor();
  await advancedSearch.press('Enter');
  assert.equal(await guest.getByTestId('free-comics').count(), 0, 'free comics stay out of My comics until selected');
  await guest.getByTestId('comic-free-filter').click();
  assert.equal(await picker.isVisible(), false, 'choosing free comics collapses the filter drawer');
  assert.equal(await filterToggle.evaluate((element) => element === document.activeElement), true);
  await guest.getByRole('heading', { name: 'KanaPanel comics' }).waitFor();
  const freeComic = guest.getByTestId('comic-free-lost-hat-en');
  await freeComic.waitFor();
  await guest.setViewportSize({ width: 320, height: 851 });
  const [readBox, moreBox, titleBox] = await Promise.all([
    freeComic.getByRole('button').first().boundingBox(),
    freeComic.getByTestId('comic-more-free-lost-hat-en').boundingBox(),
    freeComic.getByText('Where Is My Hat?', { exact: true }).boundingBox(),
  ]);
  assert.ok(moreBox.x >= readBox.x + readBox.width && moreBox.y === readBox.y, 'More sits at the top end of the comic row');
  assert.ok(titleBox.width >= 90, 'the comic title can wrap at double text size on a narrow phone');
  await guest.setViewportSize({ width: 393, height: 851 });
  assert.equal(await banglaPill.count(), 0);
  assert.equal(await banglaComic.count(), 0);
  await openComicFilters(guest);
  await picker.selectOption('bn');
  await banglaPill.waitFor();
  assert.equal(await englishPill.count(), 1);
  await englishPill.click();
  assert.equal(await englishPill.count(), 0);
  assert.equal(await picker.evaluate((element) => element === document.activeElement), true);
  await banglaPill.click();
  await guest.getByText('All languages', { exact: true }).filter({ visible: true }).first().waitFor();
  await closeComicFilters(guest);
  const freeResults = guest.getByTestId('free-comics');
  assert.equal(await freeResults.getByRole('combobox').count(), 1, 'the list has one page picker');
  await freeResults.getByTestId('more-free-comics').click();
  await freeResults.getByRole('status').filter({ hasText: '7–12' }).waitFor();
  assert.equal(await freeResults.getByRole('listitem').count(), 6);

  // The free comics need no account, and no answer from the server.
  await openComicFilters(guest);
  await picker.selectOption('bn');
  const bnGalleryCount = gallery.filter((comic) => comic.language === 'bn').length;
  await guest.getByRole('status').filter({ hasText: new RegExp(`^${bnGalleryCount} comics found[.]$`) }).waitFor();
  await closeComicFilters(guest);
  assert.equal(await guest.getByTestId('comic-free-lost-hat-en').count(), 0);
  await guest.reload();
  if (new URL(guest.url()).pathname === '/app') await guest.getByRole('navigation').last().getByRole('button', { name: 'Library', exact: true }).click();
  await guest.getByRole('heading', { name: 'Library', exact: true }).waitFor();
  await showFreeComics(guest);
  await fits(guest, 'app-library');
  await showFreeComics(guest);
  await openComicFilters(guest);
  await banglaPill.waitFor();
  await closeComicFilters(guest);
  await fits(guest, 'app-free-comics');
  if (!(await banglaComic.count())) {
    await openComicFilters(guest);
    await guest.getByRole('searchbox', { name: 'Search comics by title, author or publisher' })
      .fill(gallery.find((comic) => comic.slug === 'free-lost-hat-bn').english);
    await closeComicFilters(guest);
  }
  await banglaComic.getByRole('button').first().click();
  await guest.getByTestId('gallery-guide-read').click();
  await guest.waitForFunction(() => [...document.images].some(image =>
    image.src.includes('/gallery/free-lost-hat-bn/panel_1.webp') && image.naturalWidth > 300));
  const bangla = guest.getByTestId('dialogue-text').first();
  await bangla.filter({ hasText: 'আমার' }).waitFor();
  assert.equal(await bangla.evaluate((el) => el.closest('[lang]').lang), 'bn');
  await fits(guest, 'app-bangla-comic');
  await guest.getByRole('button', { name: 'Options', exact: true }).click();
  await inWindow(guest, 'open-account-legal-btn').click();
  await inWindow(guest, 'clear-local-profile-btn').click();
  await fits(guest, 'app-clear');
  await guest.getByRole('button', { name: 'Keep' }).click();
  assert.equal(await inWindow(guest, 'clear-local-status').textContent(), '', 'one tap clears nothing');
  await inWindow(guest, 'clear-local-profile-btn').click();
  await inWindow(guest, 'clear-local-profile-btn-yes').click();
  await inWindow(guest, 'clear-local-status').getByText('This device is cleared.').waitFor();
  await guest.keyboard.press('Escape');
  assert.equal(await guest.getByRole('dialog').count(), 0);
  step('the phone app starts with Add a comic, takes a PDF, and asks before it clears the device');

  const readerCookies = await phone.context().cookies();
  assert.ok(readerCookies.find((c) => c.name === 'kanapanel_session')?.httpOnly);
  assert.equal(await phone.evaluate((url) => fetch(url).then((r) => r.status), image), 200);

  // --- Every screen has an address ---
  // With less motion the page jumps at once, which shows mistakes that an animation hides
  const computer = await openDevice({ width: 1440, height: 900 }, { reducedMotion: 'reduce' });
  await computer.getByTestId('gate-sign-in').click();
  await computer.getByTestId('account-btn').waitFor();
  const pages = computer.getByRole('navigation', { name: 'Primary navigation' });
  const address = () => new URL(computer.url()).pathname;
  const navLeft = async () => Math.round((await pages.boundingBox()).x);
  await pages.getByRole('button', { name: /Island \(\d+\)/ }).waitFor();
  const inReader = await navLeft();
  await pages.getByRole('button', { name: 'My comics' }).click();
  await computer.getByRole('heading', { name: 'My comics', exact: true }).waitFor();
  assert.equal(address(), '/app/comics');
  assert.equal(await navLeft(), inReader, 'the top bar stays in place between pages');
  await pages.getByRole('button', { name: /Island/ }).click();
  assert.equal(address(), '/app/island');
  await computer.goBack();
  await computer.getByRole('heading', { name: 'My comics', exact: true }).waitFor();
  await computer.reload();
  await computer.getByRole('heading', { name: 'My comics', exact: true }).waitFor();
  await computer.setViewportSize({ width: 1440, height: 500 });
  await computer.evaluate(() => window.scrollTo(0, 300));
  await computer.getByTestId('account-btn').click();
  await computer.getByTestId('account-menu').waitFor();
  assert.ok((await computer.locator('header').boundingBox()).y === 0, 'the top bar stays in view behind a window');
  await computer.goBack();
  await computer.getByTestId('account-menu').waitFor({ state: 'detached' });
  assert.equal(address(), '/app/comics', 'Back closes the window first');
  assert.ok((await computer.evaluate(() => window.scrollY)) > 100, 'Back leaves the page behind the window where it was');
  // The browser's own text size set to "Very large": the menu grows with it and stays under the top bar
  const largeText = await computer.addStyleTag({ content: 'html{font-size:24px}' });
  await computer.getByTestId('account-btn').click();
  await computer.getByTestId('account-email').waitFor();
  await computer.getByTestId('account-email').evaluate((el) => {
    el.textContent = 'a.reader.with.long.name@example.com';
  });
  await shot(computer, 'account-menu-large-text');
  const menuLayout = await computer.getByTestId('account-menu').evaluate((menu) => ({
    top: menu.firstElementChild.getBoundingClientRect().top,
    bar: document.querySelector('header').getBoundingClientRect().bottom,
    emailLines: Math.round(
      menu.querySelector('[data-testid="account-email"]').getBoundingClientRect().height /
        parseFloat(getComputedStyle(menu.querySelector('[data-testid="account-email"]')).lineHeight)
    ),
  }));
  assert.ok(menuLayout.top >= menuLayout.bar, 'the menu does not cover the top bar');
  assert.equal(menuLayout.emailLines, 1, 'the e-mail address stays on one line');
  await computer.keyboard.press('Escape');
  await computer.getByTestId('account-menu').waitFor({ state: 'detached' });
  await largeText.evaluate((el) => el.remove());
  // A window that is closed without Back leaves nothing behind in the history
  for (const testId of ['account-btn', 'account-btn']) {
    await computer.getByTestId(testId).click();
    await computer.getByTestId('open-account').click();
    await computer.getByTestId('start-delete-account-btn').waitFor();
    await computer.keyboard.press('Escape');
    await computer.getByTestId('account-legal-modal').waitFor({ state: 'detached' });
    await computer.waitForFunction(() => !history.state?.over);
  }
  await computer.setViewportSize({ width: 1440, height: 900 });
  await computer.goBack();
  await computer.getByRole('button', { name: 'Panel Lab' }).filter({ visible: true }).first().waitFor();
  assert.equal(address(), '/app');
  // On the first page Back must not leave the website while something lies over it
  await computer.getByTestId('account-btn').click();
  await computer.getByTestId('account-menu').waitFor();
  await computer.goBack();
  await computer.getByTestId('account-menu').waitFor({ state: 'detached' });
  assert.equal(address(), '/app');
  // A chapter chosen far down the page starts at its top, also once the history is tidied up
  if (await computer.getByTestId('panel-focus-lab').count()) await computer.getByTestId('reader-mode-stream').click();
  // Three times, because a chapter that was open before is drawn at once
  for (let i = 0; i < 3; i += 1) {
    const now = await computer.getByTestId('chapter-title').textContent();
    await computer.waitForFunction(() => document.documentElement.scrollHeight > 2500);
    await computer.evaluate(() => window.scrollTo(0, 1200));
    // Not a mouse click, which would first scroll to the button
    await computer.getByTestId('open-chapters-btn').dispatchEvent('click');
    await computer.getByRole('dialog').getByRole('button', { name: now.includes('2') ? /^Chapter 1/ : /^Chapter 2/ }).first().click();
    await computer.getByRole('dialog').waitFor({ state: 'detached' });
    await computer.waitForFunction(() => !history.state?.over);
    await computer.waitForTimeout(500);
    assert.ok((await computer.evaluate(() => window.scrollY)) < 50, 'a new chapter starts at its top');
  }
  await computer.getByTestId('account-btn').click();
  await computer.getByTestId('open-pipeline-guide').click();
  await computer.getByRole('heading', { name: 'Make comics on a computer' }).waitFor();
  assert.equal(address(), '/app/guide');
  await computer.goBack();
  await computer.getByTestId('chapter-title').waitFor();
  assert.equal(address(), '/app');
  step('Back, Forward and reloading work, and the account menu opens under the photo');

  await computer.getByTestId('open-chapters-btn').click();
  const webDrawer = computer.getByTestId('chapter-drawer');
  await webDrawer.getByText('Chapter 2', { exact: true }).waitFor();

  // The phone importer publishes a file URL without a separate Firestore panels document.
  for (let i = 0; i < 4 && await lab(app).count(); i++) {
    await app.keyboard.press('Escape');
    await app.waitForTimeout(300);
  }
  await app.getByTestId('open-chapters-btn').click();
  const drawerApp = app.getByTestId('chapter-drawer');
  await drawerApp.getByText('Chapter 2', { exact: true }).waitFor();
  const third = { ...chapters[1], chapter_id: 'chapter_0003', chapter_number: 3, title: 'Chapter 3', title_kana: 'Chapter 3',
    data_url: `/${base}/chapter_0003/data.json` };
  fs.mkdirSync(`${base}/chapter_0003`);
  fs.writeFileSync(third.data_url.slice(1), JSON.stringify({ ...second, ...third }));
  await phone.evaluate(async ([series, chapter]) => {
    const { publishUserSeriesAndChaptersAtomic } = await import('/src/services/firestoreService.ts');
    const { auth } = await import('/src/firebase.ts');
    await publishUserSeriesAndChaptersAtomic(auth.currentUser.uid, series, [chapter]);
  }, [{ ...names, start_url: '', source_site: 'test', manifest_url: `/${base}/manifest.json`, chapter_count: 3 }, third]);
  const loadedThird = app.waitForResponse((response) => response.url() === site + third.data_url && response.status() === 200);
  const cutThird = app.waitForResponse((response) =>
    response.url() === site + '/api/panels/split-chapter' &&
    response.request().method() === 'POST' &&
    response.request().postDataJSON().chapterId === third.chapter_id,
  { timeout: 45_000 });
  await drawerApp.getByText('Chapter 3', { exact: true }).click();
  await loadedThird;
  await app.getByTestId('chapter-title').getByText('Chapter 3').waitFor();
  // Give the cut time to finish before waiting for the result to reach the open website.
  const thirdResponse = await cutThird;
  const thirdCut = await thirdResponse.json();
  assert.equal(thirdResponse.status(), 200, thirdCut.error);
  assert.equal(thirdCut.panels?.length, 8);
  await webDrawer.getByRole('button', { name: /^Chapter 3/ }).filter({ hasText: /8 (pages|panels)/ }).waitFor();
  await computer.context().close();
  step('the app opens a new file-backed chapter and the website receives its cut panels');

  // --- A second device resumes a plain chapter, and an older device cannot replace a newer place ---
  // Use a separate comic so the account cannot substitute the chapter already read with AI.
  const plainSlug = 'plain-test-comic';
  const waitForPlainPlace = async (panelNumber, previousRevision) => {
    let last;
    for (let attempts = 0; attempts < 150; attempts++) {
      last = await readCloudPlace(plainSlug, true);
      if (last?.panelNumber === panelNumber && last.revision !== previousRevision) return last;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    assert.fail(`the account did not save plain comic panel ${panelNumber}: ${JSON.stringify(last)}`);
  };
  const plainPages = [
    { name: 'page_001.webp', mimeType: 'image/webp', buffer: pageImage },
    { name: 'page_002.webp', mimeType: 'image/webp', buffer: pageImage },
  ];
  const importPlainTestComic = async (tab, landing) => {
    await tab.getByRole('button', { name: /^Sign in with Google/ }).first().click();
    await tab.getByTestId('account-btn').waitFor();
    await tab.getByRole('button', { name: 'My comics' }).last().click();
    await tab.getByRole('button', { name: /^Add (a )?comic/ }).first().click();
    const sheet = tab.getByRole('dialog');
    await sheet.getByLabel('Choose comic files').setInputFiles(plainPages);
    assert.equal(await sheet.getByRole('radio', { name: /^Show the pages/ }).isChecked(), true);
    await sheet.getByText('Edit details', { exact: true }).click();
    await sheet.getByLabel('Title', { exact: true }).fill('Plain Test Comic');
    await sheet.getByLabel('Chapter', { exact: true }).fill('1');
    assert.equal(await sheet.getByRole('checkbox', { name: /^Save a copy to my account/ }).isChecked(), false, 'the plain chapter stays on this device');
    await sheet.getByRole('button', { name: 'Add comic' }).click();
    await sheet.waitFor({ state: 'detached' });
    await tab.getByTestId('reader-mode-switch').waitFor();
    if (!(await lab(tab).isVisible().catch(() => false))) await tab.getByTestId('reader-mode-switch').click();
    await lab(tab).waitFor();
    await counter(tab, landing);
    if (await tab.getByTestId('panel-lab-hint').count()) await pressStart(tab);
    assert.match(await tab.getByTestId('panel-lab-status').textContent(), /No text\./);
  };

  const servePlainApp = async (context) => {
    // Run native startup while keeping Capacitor's browser plugin implementations.
    await context.addInitScript(() => { window.CapacitorCustomPlatform = { name: 'android' }; });
    return serveApp(context);
  };
  const plainA = await openDevice({ width: 390, height: 844 }, { hasTouch: true, isMobile: true }, servePlainApp);
  await importPlainTestComic(plainA, '1 / 8');
  await plainA.getByTestId('panel-lab-next-btn').click();
  await counter(plainA, '2 / 8');
  const firstPlace = await waitForPlainPlace(2);
  assert.equal(firstPlace.chapterId, 'chapter_0001', `the plain chapter saved chapter ${firstPlace.chapterId}`);
  assert.equal(firstPlace.panelNumber, 2, `the plain chapter saved panel ${firstPlace.panelNumber}`);
  assert.match(firstPlace.panelId, /^chapter_0001_/, `the plain chapter saved panel ${firstPlace.panelId}`);

  const plainB = await openDevice({ width: 390, height: 844 }, { hasTouch: true, isMobile: true }, servePlainApp);
  await importPlainTestComic(plainB, '2 / 8');
  step('a second device that reimports the plain chapter opens at the panel the account saved');

  // The second device moves on and saves a newer revision and place.
  for (let n = 3; n <= 5; n += 1) {
    await plainB.getByTestId('panel-lab-next-btn').click();
    await counter(plainB, `${n} / 8`);
  }
  const newerPlace = await waitForPlainPlace(5, firstPlace.revision);
  assert.equal(newerPlace.chapterId, 'chapter_0001', `the newer place is in chapter ${newerPlace.chapterId}`);
  assert.equal(newerPlace.panelNumber, 5, `the newer place saved panel ${newerPlace.panelNumber}`);
  assert.notEqual(newerPlace.revision, firstPlace.revision, 'the newer place has a new revision');

  // The first device has not looked at the account since, as when it was offline, and writes its older place.
  await touchPicture(plainA);
  await plainA.getByTestId('panel-lab-next-btn').click();
  await counter(plainA, '3 / 8');
  await plainA.waitForTimeout(4500);
  const afterStale = await readCloudPlace(plainSlug);
  assert.deepEqual(
    afterStale,
    newerPlace,
    `the stale device replaced the newer cloud place: ${JSON.stringify({ afterStale, newerPlace, firstPlace })}`
  );
  await counter(plainA, '3 / 8');
  await plainA.context().close();
  await plainB.context().close();
  step('an older device cannot silently replace the newer cloud place');

  // --- Sign out ---
  await phone.getByTestId('account-btn').click();
  await phone.getByTestId('account-menu').getByRole('button', { name: 'Sign out' }).click();
  await phone.getByTestId('gate-sign-in').waitFor();
  await phone.waitForFunction(() => !localStorage.getItem('kanapanel.session.v1'));
  await phone.waitForFunction((url) => fetch(url, { cache: 'no-store' }).then((r) => r.status === 401), image);
  assert.equal(await phone.evaluate(() => JSON.stringify(localStorage).includes('reader-own-key')), false);
  step('signing out closes the comics and removes the own key');

  const unexpected = problems.filter((p) => !/401|The server is busy|Failed to load resource|WebSocket|fonts\.g|permission/i.test(p));
  assert.deepEqual(unexpected, []);
  step('no errors in the browser');

  // --- Delete the account ---
  await phone.getByTestId('gate-sign-in').click();
  await phone.getByTestId('account-btn').click();
  await phone.getByTestId('open-account').click();
  const uid = await phone.evaluate(async () => (await import('/src/firebase.ts')).auth.currentUser.uid);
  const listed = (path) =>
    fetch(`http://127.0.0.1:8085/v1/projects/${projectId}/databases/${firestoreDatabaseId}/documents/${path}?pageSize=300`, {
      headers: { Authorization: 'Bearer owner' },
    }).then(async (r) => ((await r.json()).documents ?? []).map((d) => d.name.split('/documents/')[1]));
  const ofReader = async () =>
    (await Promise.all(['users', 'aiReports', ...['series', 'island', 'progress', 'bookmarks'].map((c) => `users/${uid}/${c}`)].map(listed)))
      .flat()
      .filter((path) => path.includes(uid));
  assert.ok((await ofReader()).length > 3, 'the account holds something to delete');
  await phone.getByTestId('start-delete-account-btn').click();
  await phone.getByLabel(/^Type DELETE/).fill('DELETE');
  await phone.getByTestId('confirm-delete-account-btn').click();
  await phone.getByText('Your account and its data have been deleted.').waitFor();
  assert.deepEqual(await ofReader(), [], 'nothing of the reader is left');
  assert.equal(await phone.evaluate((url) => fetch(url, { cache: 'no-store' }).then((r) => r.status), image), 401);
  step('deleting the account removes its data and says so');
} catch (err) {
  console.error(serverLog.slice(-3000), problems.slice(-10));
  for (const context of browser.contexts()) {
    for (const tab of context.pages()) await shot(tab, 'failure').catch(() => {});
  }
  throw err;
} finally {
  await browser.close();
  gemini.close();
  gemini.closeAllConnections();
  process.kill(-server.pid);
}
