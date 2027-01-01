// Research check for issue #99: how grayscale, inversion and contrast filters on the page artwork
// change what a reader sees, measured on KanaPanel's own comics at 200% zoom in the panel lightbox.
// It changes nothing in the reader: every filter is injected into the page by this script, on the
// artwork picture only. Run with `npm run test:signed-in contrast`.
//
// The black-and-white comic is added to the copy of the gallery that `run.sh` makes, so this script
// must never run in the repository itself.
import { showFreeComics } from './freeComics.mjs';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';
import sharp from 'sharp';
import { enlargeText } from './largeText.mjs';

const PORT = 3067;
const site = `http://127.0.0.1:${PORT}`;
const step = (text) => console.log(`ok - ${text}`);
const shots = process.env.SCREENSHOTS;

/** KanaPanel's own colour gallery comic, and the same story as ink art, which this run adds. */
const COLOUR = { slug: 'free-rainy-day-cat-ja', search: 'The Cat on a Rainy Day' };
const INK = {
  slug: 'free-contrast-ink-ja',
  english: 'The Cat on a Rainy Day, ink art',
  title: '雨の日のねこ（インク）',
  reading: 'あめ の ひ の ねこ',
  search: 'ink art',
};

/** Each entry is a CSS `filter` value; `none` is the control with nothing injected. */
const VARIANTS = [
  ['control', 'none'],
  ['grayscale', 'grayscale(1)'],
  ['invert', 'invert(1)'],
  ['contrast', 'contrast(1.5)'],
  ['combined', 'grayscale(1) invert(1) contrast(1.5)'],
];

if (fs.existsSync('.git')) {
  throw new Error('Run this through `npm run test:signed-in contrast`: it adds a comic to the copy of the gallery in the run folder and must not touch the repository.');
}

/**
 * The black-and-white comic: the ink art of KanaPanel's own sample comic, drawn by
 * `mobile/store/sample-comic.mjs`. The test run works on a copy of the repository that leaves
 * `mobile/` out, so the module is looked up next to the real `node_modules` as well.
 */
async function buildInk() {
  const folder = `public/gallery/${INK.slug}`;
  const base = `/gallery/${INK.slug}`;
  fs.mkdirSync(folder, { recursive: true });
  const candidates = [path.resolve('mobile/store/sample-comic.mjs')];
  try {
    candidates.push(path.join(path.dirname(fs.realpathSync('node_modules')), 'mobile/store/sample-comic.mjs'));
  } catch {
    // No node_modules link to follow; the first candidate may still be there.
  }
  const file = candidates.find((candidate) => fs.existsSync(candidate));
  let panels;
  let boxes;
  let source;
  if (file) {
    const sample = await import(pathToFileURL(file).href);
    panels = await sample.drawPanels();
    boxes = sample.PANELS;
    source = 'ink art drawn by mobile/store/sample-comic.mjs';
  } else {
    // No ink art on this machine: the black-and-white comic is the colour one turned grey, and says so.
    panels = [];
    for (let i = 1; i <= 5; i += 1) {
      panels.push(await sharp(`public/gallery/${COLOUR.slug}/panel_${i}.webp`).greyscale().webp({ lossless: true }).toBuffer());
    }
    boxes = JSON.parse(fs.readFileSync(`public/gallery/${COLOUR.slug}/chapter.json`, 'utf8')).panels.map((panel) => ({
      speaker: panel.dialogues[0].speaker_id,
      box: panel.dialogues[0].bbox,
      original: panel.dialogues[0].original_jp,
      english: panel.dialogues[0].translation_en,
      alt: panel.alt,
      words: panel.dialogues[0].tokens.map(({ surface, kana, romaji, gloss }) => [surface, kana, romaji, gloss]),
    }));
    source = 'greyscale of the colour gallery panels (no ink art on this machine)';
  }
  panels.forEach((image, i) => fs.writeFileSync(`${folder}/panel_${i + 1}.webp`, image));
  fs.writeFileSync(`${folder}/chapter.json`, JSON.stringify({
    chapter_id: 'chapter_0001', chapter_number: 1, title: INK.title, title_kana: INK.reading,
    panel_split_mode: 'python', updated_at: 1798804800000,
    panels: boxes.map(({ speaker, box, original, english, alt, words }, i) => ({
      panel_id: `${INK.slug}_p${i + 1}`, page_number: 1, panel_index: i + 1, alt, is_panel_cut: true,
      image_url: `${base}/panel_${i + 1}.webp`,
      dialogues: [{
        speaker_id: speaker, bbox: box, original_jp: original, translation_en: english,
        spaced_kana: words.map(([surface, kana]) => (kana ? ` ${kana}` : surface)).join('').trim(),
        romaji: words.map(([, , romaji]) => romaji).filter(Boolean).join(' '),
        tokens: words.filter(([, kana]) => kana).map(([surface, kana, romaji, gloss]) => ({ surface, kana, romaji, gloss })),
      }],
    })),
  }));
  fs.writeFileSync(`${folder}/manifest.json`, JSON.stringify({
    series_slug: INK.slug, english_title: INK.english, series_title: INK.title,
    chapters: [{
      chapter_id: 'chapter_0001', chapter_number: 1, title: INK.title, title_kana: INK.reading,
      panel_count: boxes.length, data_url: `${base}/chapter.json`, has_spaced_kana: true,
    }],
  }));
  // The list of KanaPanel's own free comics, in this run's copy only.
  const list = JSON.parse(fs.readFileSync('src/gallery.json', 'utf8'));
  assert.ok(!list.some((entry) => entry.slug === INK.slug), 'the ink comic is not already in the gallery');
  list.push({ slug: INK.slug, language: 'ja', english: INK.english, title: INK.title, reading: INK.reading });
  fs.writeFileSync('src/gallery.json', `${JSON.stringify(list, null, 2)}\n`);
  return source;
}

const inkSource = await buildInk();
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

/** Opens a comic through its guide and confirms the guide reaches the reader. */
async function openComic(tab, comic) {
  const { slug } = comic;
  await tab.goto(`${site}/app/comics`);
  // The list of free comics is paged, so the comic is looked for by name.
  await tab.getByRole('searchbox', { name: 'Search comics by title, author or publisher' }).fill(comic.search);
  // On a phone the language picker is behind "Find comics".
  const picker = tab.getByTestId('comic-language-picker');
  if (!(await picker.isVisible())) await tab.getByTestId('comic-filter-toggle').click();
  // Show every language first, so Japanese is always one of the choices.
  if (await picker.locator('option[value="*"]').count()) await picker.selectOption('*');
  await picker.selectOption('ja');
  await showFreeComics(tab);
  await tab.getByTestId(`gallery-card-${slug}`).getByRole('button').first().click();
  await tab.getByTestId('gallery-guide-read').waitFor();
  await tab.getByTestId('gallery-guide-read').click();
  await tab.getByTestId('dialogue-text').first().waitFor();
  await tab.waitForFunction((src) => [...document.images].some((img) => img.src.endsWith(src) && img.naturalWidth > 0), `/gallery/${slug}/panel_1.webp`);
}

/** The picture, the stage and the window, in CSS pixels. */
const geometry = (tab) =>
  tab.evaluate(() => {
    const stage = document.querySelector('[data-testid="lightbox-stage"]');
    const img = stage.querySelector('img');
    const s = stage.getBoundingClientRect();
    const i = img.getBoundingClientRect();
    return {
      // The part of the stage that shows the picture: no scroll bar on its edges.
      stage: { left: s.left, top: s.top, right: s.left + stage.clientWidth, bottom: s.top + stage.clientHeight },
      img: { left: i.left, top: i.top, right: i.right, bottom: i.bottom, width: i.width, height: i.height },
      window: { width: innerWidth, height: innerHeight },
      natural: { width: img.naturalWidth, height: img.naturalHeight },
    };
  });

/** Scrolls the stage so the bubble of `box` (`[ymin, xmin, ymax, xmax]`, 0..1000) is in the middle of it. */
const centreBubble = (tab, box) =>
  tab.evaluate(([ymin, xmin, ymax, xmax]) => {
    const stage = document.querySelector('[data-testid="lightbox-stage"]');
    const img = stage.querySelector('img');
    const i = img.getBoundingClientRect();
    const s = stage.getBoundingClientRect();
    stage.scrollLeft += i.left + ((xmin + xmax) / 2000) * i.width - (s.left + s.width / 2);
    stage.scrollTop += i.top + ((ymin + ymax) / 2000) * i.height - (s.top + s.height / 2);
  }, box);

/** A part of `rect` that is inside the stage and inside the window, as whole pixels, or null. */
function visiblePart(rect, geo) {
  // Four pixels in from the stage, so that a scroll bar drawn over the picture is never measured.
  const left = Math.max(Math.ceil(rect.left), Math.ceil(geo.stage.left) + 4, 0);
  const top = Math.max(Math.ceil(rect.top), Math.ceil(geo.stage.top) + 4, 0);
  const right = Math.min(Math.floor(rect.right), Math.floor(geo.stage.right) - 4, geo.window.width);
  const bottom = Math.min(Math.floor(rect.bottom), Math.floor(geo.stage.bottom) - 4, geo.window.height);
  if (right - left < 2 || bottom - top < 2) return null;
  return { left, top, width: right - left, height: bottom - top };
}

/** Where the bubble of `box` is on the picture, in CSS pixels. */
function bubbleRect(geo, box) {
  const [ymin, xmin, ymax, xmax] = box;
  const { img } = geo;
  return {
    left: img.left + (xmin / 1000) * img.width,
    top: img.top + (ymin / 1000) * img.height,
    right: img.left + (xmax / 1000) * img.width,
    bottom: img.top + (ymax / 1000) * img.height,
  };
}

const srgb = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
/** WCAG relative luminance of an sRGB colour given in 0..1. */
const luminance = (r, g, b) => 0.2126 * srgb(r) + 0.7152 * srgb(g) + 0.0722 * srgb(b);
const ratio = (a, b) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);

/** What the browser paints inside `rect` of a screenshot: luminance range, colour, and edge strength. */
async function measure(png, rect) {
  const { data, info } = await sharp(png).extract(rect).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const channels = info.channels;
  const count = info.width * info.height;
  const lum = new Float64Array(count);
  const histogram = new Map();
  let sumChroma = 0;
  let maxChroma = 0;
  let colourful = 0;
  for (let p = 0; p < count; p += 1) {
    const r = data[p * channels] / 255;
    const g = data[p * channels + 1] / 255;
    const b = data[p * channels + 2] / 255;
    lum[p] = luminance(r, g, b);
    const chroma = Math.max(r, g, b) - Math.min(r, g, b);
    sumChroma += chroma;
    if (chroma > maxChroma) maxChroma = chroma;
    if (chroma > 0.1) colourful += 1;
    const key = (Math.round(r * 63) << 12) | (Math.round(g * 63) << 6) | Math.round(b * 63);
    histogram.set(key, (histogram.get(key) ?? 0) + 1);
  }
  let edges = 0;
  let edgeCount = 0;
  for (let y = 0; y < info.height - 1; y += 1) {
    for (let x = 0; x < info.width - 1; x += 1) {
      const p = y * info.width + x;
      edges += Math.hypot(Math.abs(lum[p + 1] - lum[p]), Math.abs(lum[p + info.width] - lum[p]));
      edgeCount += 1;
    }
  }
  const sorted = Float64Array.from(lum).sort();
  const at = (q) => sorted[Math.min(count - 1, Math.max(0, Math.round(q * (count - 1))))];
  const darkest = at(0.01);
  const lightest = at(0.99);
  const top = [...histogram.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([key, pixels]) => {
    const r = ((key >> 12) & 63) / 63;
    const g = ((key >> 6) & 63) / 63;
    const b = (key & 63) / 63;
    return {
      rgb: [r, g, b].map((v) => Math.round(v * 255)),
      share: Number((pixels / count).toFixed(3)),
      luminance: Number(luminance(r, g, b).toFixed(4)),
    };
  });
  return {
    pixels: count,
    size: `${info.width}x${info.height}`,
    darkest: Number(darkest.toFixed(4)),
    lightest: Number(lightest.toFixed(4)),
    contrastRatio: Number(ratio(lightest, darkest).toFixed(2)),
    meanChroma: Number((sumChroma / count).toFixed(4)),
    maxChroma: Number(maxChroma.toFixed(4)),
    colourfulShare: Number((colourful / count).toFixed(4)),
    distinctColours: histogram.size,
    meanEdgeStep: Number((edges / edgeCount).toFixed(5)),
    topColours: top,
  };
}

/** The reader's own text: its colours, its contrast against what is behind it, and its size. */
const textState = (tab) =>
  tab.evaluate(() => {
    const parse = (value) => (value.match(/[\d.]+/g) ?? []).map(Number);
    const linear = (v) => {
      const c = v / 255;
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    };
    const luminanceOf = ([r, g, b]) => 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
    const read = (el) => {
      if (!el) return null;
      const style = getComputedStyle(el);
      const colour = parse(style.color);
      let behind = null;
      for (let node = el; node && !behind; node = node.parentElement) {
        const candidate = parse(getComputedStyle(node).backgroundColor);
        if (candidate.length === 4 && candidate[3] === 0) continue;
        if (candidate.length >= 3) behind = candidate.slice(0, 3);
      }
      const a = luminanceOf(colour);
      const b = behind ? luminanceOf(behind) : 0;
      const box = el.getBoundingClientRect();
      return {
        colours: {
          color: style.color,
          background: behind ? `rgb(${behind.join(', ')})` : 'none',
          contrastRatio: Number(((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)).toFixed(2)),
          fontSize: style.fontSize,
        },
        layout: {
          width: Math.round(box.width),
          left: Math.round(box.left),
          right: Math.round(box.right),
          cut: el.scrollWidth > el.clientWidth + 1,
        },
      };
    };
    const stream = document.querySelector('[data-testid="dialogue-text"]');
    const inLightbox = document.querySelector('[data-testid="panel-lightbox"] .reader-dialogue');
    const holder = document.querySelector('[data-testid="panel-lightbox"] .reader-dialogue')?.parentElement?.parentElement;
    return {
      stream: read(stream),
      lightbox: read(inLightbox),
      lightboxTextScrolls: holder ? holder.scrollHeight > holder.clientHeight + 1 : null,
    };
  });

/** Only the colours of the reader's own text, which every variant must leave alone. */
const textColours = (text) => ({ stream: text.stream?.colours, lightbox: text.lightbox?.colours });

/** The picture's own computed filter, and how many other elements in the lightbox have one. */
const filterState = (tab) =>
  tab.evaluate(() => {
    const img = document.querySelector('[data-testid="lightbox-stage"] img');
    const others = [...document.querySelectorAll('[data-testid="panel-lightbox"] *')].filter((el) => el !== img && getComputedStyle(el).filter !== 'none');
    return { image: getComputedStyle(img).filter, others: others.length };
  });

/** The middle relative luminance inside `rect` of a screenshot. */
async function medianLuminance(png, rect) {  const { data, info } = await sharp(png).extract(rect).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const values = [];
  for (let p = 0; p < info.width * info.height; p += 1) {
    values.push(luminance(data[p * info.channels] / 255, data[p * info.channels + 1] / 255, data[p * info.channels + 2] / 255));
  }
  values.sort((a, b) => a - b);
  return values[Math.floor(values.length / 2)];
}

/**
 * Which colours of the artwork meet in grayscale. Every pixel of the unfiltered picture is paired with
 * the same pixel of the grayscale picture, so the grey each colour becomes is the browser's own, not a
 * formula of this script. Two colours are compared when they are at least 40 apart in sRGB (0..441),
 * at least one of them is a real colour (chroma 0.1 or more) and each covers at least 0.04% of the
 * crop; a pair is reported when their greys are within 0.05 relative luminance. Those numbers are a
 * definition for reporting, not a judgement about legibility.
 */
async function colourCollapse(controlPng, grayPng, rect) {
  const before = await sharp(controlPng).extract(rect).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const after = await sharp(grayPng).extract(rect).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  assert.deepEqual([before.info.width, before.info.height], [after.info.width, after.info.height], 'both pictures are the same size');
  const count = before.info.width * before.info.height;
  const groups = new Map();
  for (let p = 0; p < count; p += 1) {
    const r = before.data[p * before.info.channels];
    const g = before.data[p * before.info.channels + 1];
    const b = before.data[p * before.info.channels + 2];
    const key = ((r >> 2) << 12) | ((g >> 2) << 6) | (b >> 2);
    let group = groups.get(key);
    if (!group) {
      group = { pixels: 0, r: 0, g: 0, b: 0, grey: 0 };
      groups.set(key, group);
    }
    group.pixels += 1;
    group.r += r;
    group.g += g;
    group.b += b;
    group.grey += luminance(after.data[p * after.info.channels] / 255, after.data[p * after.info.channels + 1] / 255, after.data[p * after.info.channels + 2] / 255);
  }
  const colours = [...groups.values()]
    .filter((group) => group.pixels / count >= 0.0004)
    .map((group) => {
      const rgb = [group.r, group.g, group.b].map((sum) => Math.round(sum / group.pixels));
      return {
        rgb,
        share: Number((group.pixels / count).toFixed(5)),
        chroma: Number(((Math.max(...rgb) - Math.min(...rgb)) / 255).toFixed(3)),
        grey: Number((group.grey / group.pixels).toFixed(4)),
      };
    })
    .sort((x, y) => y.share - x.share);
  const pairs = [];
  const inPairs = new Set();
  for (let i = 0; i < colours.length; i += 1) {
    for (let j = i + 1; j < colours.length; j += 1) {
      const [x, y] = [colours[i], colours[j]];
      const apart = Math.hypot(x.rgb[0] - y.rgb[0], x.rgb[1] - y.rgb[1], x.rgb[2] - y.rgb[2]);
      const greyApart = Math.abs(x.grey - y.grey);
      if (apart >= 40 && greyApart <= 0.05 && Math.max(x.chroma, y.chroma) >= 0.1) {
        pairs.push({ a: x.rgb, b: y.rgb, apart: Math.round(apart), greyApart: Number(greyApart.toFixed(4)), share: Number((x.share + y.share).toFixed(5)) });
        inPairs.add(i);
        inPairs.add(j);
      }
    }
  }
  pairs.sort((p, q) => q.share - p.share);
  return {
    coloursCounted: colours.length,
    pairs: pairs.length,
    shareOfPixelsInPairs: Number([...inPairs].reduce((sum, index) => sum + colours[index].share, 0).toFixed(5)),
    largestColours: colours.slice(0, 8),
    pairsLargestFirst: pairs.slice(0, 6),
  };
}

const measurements = [];
let failed = false;
try {
  for (let i = 0; ; i += 1) {
    if (await fetch(`${site}/api/health`).then((r) => r.ok, () => false)) break;
    assert.ok(i < 120, `the server did not start:\n${serverLog}`);
    await new Promise((r) => setTimeout(r, 500));
  }
  step(`the black-and-white comic is ${inkSource}; the colour one is public/gallery/${COLOUR.slug}`);
  for (const comic of [COLOUR, INK]) {
    for (const file of ['manifest.json', 'chapter.json', 'panel_1.webp']) {
      assert.ok(fs.existsSync(`public/gallery/${comic.slug}/${file}`), `${comic.slug} has ${file}`);
    }
  }
  step('both comics are in the gallery of this run');

  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, serviceWorkers: 'block', locale: 'en-GB' });
  context.setDefaultTimeout(20_000);
  await context.addInitScript(() => localStorage.setItem('test_reader', 'contrast'));
  const tab = await context.newPage();
  tab.on('pageerror', (err) => console.error('page error:', err.message));
  await tab.goto(`${site}/app`);
  await tab.getByTestId('gate-sign-in').click();
  await tab.getByTestId('account-btn').waitFor();
  await tab.getByTestId('improve-question').waitFor({ state: 'visible', timeout: 5000 }).catch(() => {});
  if (await tab.getByTestId('improve-question').isVisible().catch(() => false)) await tab.getByTestId('improve-no').click();
  step('signed in as a test reader');

  if (shots) fs.mkdirSync(shots, { recursive: true });
  for (const comic of [COLOUR, INK]) {
    await openComic(tab, comic);
    const chapter = JSON.parse(fs.readFileSync(`public/gallery/${comic.slug}/chapter.json`, 'utf8'));
    const box = chapter.panels[0].dialogues[0].bbox;
    await tab.getByRole('button', { name: `Zoom panel 1 of ${chapter.panels.length}` }).first().click();
    await tab.getByTestId('panel-lightbox').waitFor();
    const zoomIn = tab.getByTestId('panel-lightbox').getByRole('button', { name: 'Zoom in' });
    for (let i = 0; i < 4 && (await tab.getByTestId('lightbox-zoom-level').innerText()) !== '200%'; i += 1) await zoomIn.click();
    assert.equal(await tab.getByTestId('lightbox-zoom-level').innerText(), '200%', 'the lightbox shows the picture at 200%');
    await tab.waitForFunction(() => document.querySelector('[data-testid="lightbox-stage"] img').naturalWidth > 0);
    await centreBubble(tab, box);
    await tab.waitForTimeout(300);
    step(`${comic.slug}: panel 1 is open in the lightbox at 200% with its bubble in view`);

    // One style element, changed for each variant; it only ever names the picture inside the stage.
    await tab.evaluate(() => {
      const style = document.createElement('style');
      style.id = 'contrast-probe';
      document.head.append(style);
    });
    const setFilter = (value) =>
      tab.evaluate((css) => {
        document.getElementById('contrast-probe').textContent =
          css === 'none' ? '' : `[data-testid="lightbox-stage"] img { filter: ${css} }`;
      }, value);

    let controlText = null;
    let controlOthers = null;
    let controlBubble = null;
    let controlPicture = null;
    for (const [name, css] of VARIANTS) {
      await setFilter(css);
      await tab.waitForTimeout(250);
      const filters = await filterState(tab);
      const text = await textState(tab);
      const geo = await geometry(tab);
      const whole = bubbleRect(geo, box);
      const bubble = visiblePart(whole, geo);
      const picture = visiblePart(geo.img, geo);
      assert.ok(bubble, `${comic.slug} ${name}: part of the bubble is on screen`);
      assert.ok(picture, `${comic.slug} ${name}: part of the picture is on screen`);
      const png = await tab.screenshot();
      const row = {
        comic: comic.slug,
        art: comic.slug === INK.slug ? inkSource : `colour gallery comic public/gallery/${COLOUR.slug}`,
        variant: name,
        css,
        computedFilter: filters.image,
        otherFilteredElements: filters.others,
        zoom: await tab.getByTestId('lightbox-zoom-level').innerText(),
        pictureOnScreen: Number(((picture.width * picture.height) / (geo.img.width * geo.img.height)).toFixed(3)),
        bubbleOnScreen: Number(((bubble.width * bubble.height) / ((whole.right - whole.left) * (whole.bottom - whole.top))).toFixed(3)),
        bubble: await measure(png, bubble),
        picture: await measure(png, picture),
        text,
      };
      measurements.push(row);
      console.log(`measure ${JSON.stringify(row)}`);
      if (shots) await sharp(png).jpeg({ quality: 90 }).toFile(path.join(shots, `${comic.slug}-${name}.jpg`));

      if (name === 'control') {
        assert.equal(filters.image, 'none', 'with nothing injected the picture has no filter');
        controlOthers = filters.others;
        controlText = textColours(text);
        controlBubble = { png, rect: bubble };
        controlPicture = { png, rect: picture };
        step(`${comic.slug}: with no filter the picture's computed filter is none, ${filters.others} other elements in the lightbox have a filter, and the reader text is ${JSON.stringify(controlText)}`);
      } else {
        assert.equal(filters.image, css, `${name} reaches the picture`);
        assert.equal(filters.others, controlOthers, `${name} filters nothing but the picture`);
        assert.deepEqual(textColours(text), controlText, `${name} leaves the reader's own text exactly as it was`);
        step(`${comic.slug} ${name}: computed filter ${filters.image}, reader text colours unchanged`);
      }
      if (name === 'grayscale') {
        assert.ok(row.picture.maxChroma < 0.05, `grayscale leaves no colour on the picture (max chroma ${row.picture.maxChroma})`);
        row.grayscaleCollapse = await colourCollapse(controlPicture.png, png, controlPicture.rect);
        console.log(`measure ${JSON.stringify({ comic: comic.slug, variant: 'grayscale-collapse', ...row.grayscaleCollapse })}`);
        step(`${comic.slug}: grayscale leaves at most ${row.picture.maxChroma} chroma on the picture; ${row.grayscaleCollapse.pairs} pairs of its colours become the same grey`);
      }
      if (name === 'invert') {
        const inverted = await medianLuminance(png, bubble);
        const plain = await medianLuminance(controlBubble.png, controlBubble.rect);
        assert.ok(inverted < plain, `inversion turns the white bubble dark (${inverted} against ${plain})`);
        step(`${comic.slug}: inversion turns the bubble's middle luminance from ${plain.toFixed(3)} to ${inverted.toFixed(3)}`);
      }
    }

    // The same control picture with the reader's text at 200%, as on a phone set to large text.
    await setFilter('none');
    await enlargeText(tab);
    await tab.waitForTimeout(300);
    const bigText = await textState(tab);
    const bigPng = await tab.screenshot();
    if (shots) await sharp(bigPng).jpeg({ quality: 90 }).toFile(path.join(shots, `${comic.slug}-control-bigtext.jpg`));
    const big = { comic: comic.slug, variant: 'control-bigtext', css: 'none', text: bigText };
    measurements.push(big);
    console.log(`measure ${JSON.stringify(big)}`);
    step(`${comic.slug}: with 200% reader text the lightbox text is ${bigText.lightbox.colours.fontSize}, contrast ${bigText.lightbox.colours.contrastRatio} against ${bigText.lightbox.colours.background}, cut off: ${bigText.lightbox.layout.cut}, area scrolls: ${bigText.lightboxTextScrolls}`);
    await tab.reload();
  }

  if (shots) fs.writeFileSync(path.join(shots, 'measurements.json'), `${JSON.stringify(measurements, null, 2)}\n`);
  console.log(`measured ${measurements.length} rows`);
  await context.close();
} catch (err) {
  console.error(serverLog.slice(-3000));
  for (const tab of browser.contexts().flatMap((c) => c.pages())) console.error(tab.url(), (await tab.locator('body').innerText()).slice(0, 400));
  failed = true;
  throw err;
} finally {
  await browser.close();
  process.kill(-server.pid);
  if (failed) process.exitCode = 1;
}
