// Pictures and video of the real app for Google Play and kanapanel.com, taken in an emulator with
// KanaPanel's own comic. Build the app first: npm run sync:mobile && (cd android && ./gradlew assembleDebug)
//   npm run store:pictures            phone and both tablet sizes
//   npm run store:pictures -- phone   one size
//   npm run store:video               vertical video, poster, and wide promo video in the output directory
// Options:
//   --out <dir>                       output directory (or KANAPANEL_STORE_OUTPUT; defaults to site/)
//   KANAPANEL_PROMO_OUTPUT            optional explicit destination path for the wide promo video
//   --overwrite                       allow replacing an existing wide video outside the output directory
//                                     (or set KANAPANEL_PROMO_OVERWRITE=1)
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright-core';
import sharp from 'sharp';
import { parseStoreArgs, resolveVideoOutputs } from './capturePaths.mjs';
import { APP, SCREENS, chooseComicLanguage, setFreeComicFilter, startEmulator } from './emulator.mjs';

const root = path.resolve(import.meta.dirname, '../..');
const at = (...p) => path.join(root, ...p);
const images = at('fastlane/metadata/android/en-GB/images');
const FOLDERS = { phone: 'phoneScreenshots', 'tablet-7': 'sevenInchScreenshots', 'tablet-10': 'tenInchScreenshots' };
const { what, only, outDir, overwrite } = parseStoreArgs(process.argv.slice(2));
const videoOutputs = what === 'video' ? resolveVideoOutputs({ root, outDir, overwrite }) : null;
const tmp = videoOutputs
  ? (() => {
    fs.mkdirSync(videoOutputs.outputDir, { recursive: true });
    return fs.mkdtempSync(path.join(videoOutputs.outputDir, '.capture-tmp-'));
  })()
  : fs.mkdtempSync(path.join(os.tmpdir(), 'kanapanel-store-'));
process.once('exit', () => fs.rmSync(tmp, { recursive: true, force: true }));

const phone = await startEmulator({ port: Number(process.env.PORT) || 5584 });
phone.install(at('android/app/build/outputs/apk/debug/app-debug.apk'));

// --- What a reader does ---
const id = (page, name) => page.getByTestId(name);
const shown = (locator) => locator.filter({ visible: true }).first();
const settle = (page, ms = 500) => page.waitForTimeout(ms);
async function options(page, name, change) {
  await id(page, 'panel-lab-display').click();
  const dialog = page.getByRole('dialog');
  await dialog.getByTestId('options-back').waitFor();
  if (name === 'text') {
    await dialog.getByTestId('quick-text-more').click();
  } else {
    await dialog.getByTestId('options-back').click();
    await dialog.getByTestId(`options-${name}`).click();
  }
  await change(dialog);
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await dialog.waitFor({ state: 'detached' });
}
const textSize = (px) => (dialog) => dialog.getByRole('slider', { name: 'Text size', exact: true }).fill(String(px));
const theme = (name) => (dialog) => dialog.getByRole('button', { name }).first().click();
async function next(page) {
  const now = await id(page, 'panel-lab-dialogue-text').textContent();
  await phone.tap(page, id(page, 'panel-lab-next-btn'));
  await page.waitForFunction((old) => document.querySelector('[data-testid="panel-lab-dialogue-text"]')?.textContent !== old, now);
}
const word = (page, kana) => id(page, 'panel-lab-dialogue-text').getByRole('button', { name: kana });
/** Shows the words of the first panel of the open comic, on the full screen. */
async function firstWords(page) {
  const stage = id(page, 'panel-lab-swipe-stage');
  if (!(await stage.count())) await shown(id(page, 'reader-mode-switch').or(page.getByRole('button', { name: 'Panel Lab' }))).click();
  await stage.waitFor();
  await page.evaluate(() => document.querySelector('[data-testid="panel-lab-hint"] button')?.click());
  const dialogue = id(page, 'panel-lab-dialogue-text');
  if (!(await dialogue.isVisible())) await phone.tap(page, id(page, 'panel-bubble-hotspot-1-1'));
  await dialogue.waitFor();
  // A phone goes to full screen by itself, a large tablet does not
  if (!(await id(page, 'panel-lab-display').count())) {
    await phone.tap(page, id(page, 'panel-lab-menu-btn'));
    await phone.tap(page, id(page, 'panel-lab-full-screen'));
    await page.keyboard.press('Escape');
    await page.getByRole('dialog').waitFor({ state: 'detached' });
  }
}
/** A new install with the comic open at its first panel and its words showing. */
async function begin(screen) {
  phone.shell('settings put system font_scale 1.0');
  phone.shell('cmd connectivity airplane-mode disable');
  phone.shell(`pm clear ${APP}`);
  await phone.setScreen(screen);
  const page = await phone.open();
  await shown(page.getByRole('button', { name: 'My comics' })).waitFor({ timeout: 30_000 });
  if (await id(page, 'improve-no').count()) await phone.tap(page, id(page, 'improve-no'));
  await phone.addSampleComic(page);
  await firstWords(page);
  return page;
}

// --- Captions, in the style of the front page ---
const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome' });
const font = fs.readFileSync(at('site/fonts/atkinson-hyperlegible-next.woff2')).toString('base64');
async function draw(file, width, height, body, transparent = false) {
  const tab = await browser.newPage({ viewport: { width, height } });
  await tab.setContent(`<style>@font-face{font-family:A;src:url(data:font/woff2;base64,${font});font-weight:200 800}
    *{box-sizing:border-box;margin:0}body{width:${width}px;height:${height}px;overflow:hidden;font:800 60px/1.1 A;color:#000;${transparent ? '' : 'background:#ffe600'}}</style>${body}`);
  await tab.evaluate(() => document.fonts.ready.then(() => Promise.all([...document.images].map((i) => i.decode()))));
  await tab.screenshot({ path: file, omitBackground: transparent });
  await tab.close();
}
const source = (file) => `data:image/png;base64,${fs.readFileSync(file).toString('base64')}`;
async function storePicture(raw, file, { width, height }, caption) {
  const big = Math.round(width * 0.073);
  await draw(file, width, height, `<div style="height:100%;display:flex;flex-direction:column;align-items:center">
    <h1 style="font-size:${big}px;padding:${big * 0.75}px ${big * 0.6}px;min-height:${big * 3.7}px;display:grid;place-content:center;text-align:center;text-wrap:balance;letter-spacing:-.01em">${caption}</h1>
    <div style="flex:1;min-height:0;width:84%;border:${big * 0.14}px solid #000;border-bottom:0;border-radius:${big * 0.7}px ${big * 0.7}px 0 0;overflow:hidden;background:#000">
    <img src="${source(raw)}" style="width:100%;display:block"></div></div>`);
  // Play takes no transparency
  fs.writeFileSync(file, await sharp(file).removeAlpha().png({ compressionLevel: 9 }).toBuffer());
}

async function pictures(size) {
  const screen = SCREENS[size];
  const taken = [];
  const take = async (page, name, caption) => {
    await page.mouse.move(0, 0); // or the name of the button under it shows
    await settle(page);
    phone.tidyStatusBar();
    const raw = path.join(tmp, `${size}-${name}.png`);
    phone.picture(raw);
    taken.push({ raw, name, caption });
  };
  const page = await begin(screen);
  await options(page, 'text', async (dialog) => {
    await textSize(size === 'phone' ? 40 : 52)(dialog);
    for (const line of ['showRomaji', 'showTranslation']) await dialog.getByTestId(`show-${line}`).click();
  });
  await take(page, 'read', 'Comics, large enough to read');
  await next(page);
  await next(page);
  await phone.tap(page, word(page, 'さむい'));
  await id(page, 'inspect-translation').waitFor();
  await take(page, 'word', 'Tap a word to hear it and see what it means');
  await id(page, 'inspect-save-btn').click();
  await page.keyboard.press('Escape');
  await next(page);
  await options(page, 'colours', theme('Yellow on Black'));
  await take(page, 'colours', 'Choose the colours that suit your eyes');
  for (const kana of ['いっしょに', 'かえろう']) {
    await phone.tap(page, word(page, kana));
    await id(page, 'inspect-save-btn').click();
    await page.keyboard.press('Escape');
  }
  await next(page);
  await options(page, 'text', async (dialog) => {
    await textSize(size === 'phone' ? 64 : 84)(dialog);
    for (const line of ['showRomaji', 'showTranslation']) await dialog.getByTestId(`show-${line}`).click();
  });
  await take(page, 'large', 'Text as large as you need');
  await options(page, 'text', textSize(40));
  // Back once hides the words, and again leaves the full screen
  for (let i = 0; i < 2; i += 1) { await page.keyboard.press('Escape'); await settle(page, 300); }
  await shown(page.getByRole('button', { name: /Island/ })).click();
  await id(page, 'island-list').waitFor();
  await take(page, 'saved', 'Keep the words you want to learn');
  await shown(page.getByRole('button', { name: 'My comics' })).click();
  await page.evaluate(() => scrollTo(0, 0));
  await id(page, 'comic-rainy-day-cat').evaluate((card) => {
    const nav = document.querySelector('nav[aria-label="Mobile navigation"]');
    const bottom = nav?.getBoundingClientRect().top || innerHeight;
    const hidden = card.getBoundingClientRect().bottom - bottom;
    window.scrollBy({ top: Math.max(0, hidden + 12), behavior: 'instant' });
  });
  await take(page, 'comics', 'Bring your own comics and read them offline');
  await chooseComicLanguage(page, 'th');
  await setFreeComicFilter(page, true);
  // On tablets the bottom navigation can cover the centre of a partially visible card.
  const comic = id(page, 'comic-free-lost-hat-th').getByRole('button').first();
  await comic.evaluate((button) => button.scrollIntoView({ block: 'center', behavior: 'instant' }));
  await phone.tap(page, comic);
  const guide = id(page, 'gallery-guide-read');
  const entry = await Promise.any([
    guide.waitFor({ state: 'visible' }).then(() => 'guide'),
    id(page, 'reader-mode-switch').waitFor({ state: 'visible' }).then(() => 'reader'),
  ]);
  if (entry === 'guide') {
    await phone.tap(page, guide);
    await id(page, 'open-chapters-btn').or(id(page, 'panel-lab-swipe-stage')).filter({ visible: true }).first().waitFor();
  } else if (entry !== 'reader') {
    throw new Error('The gallery comic opened neither its reading guide nor its first page.');
  }
  // The reader replaces the previous comic's controls when the new pages arrive.
  await page.waitForFunction(() => [...document.images].some(
    (image) => image.src.includes('/gallery/free-lost-hat-th/panel_1.webp') && image.naturalWidth > 300
  ));
  await settle(page);
  await firstWords(page);
  await options(page, 'text', (dialog) => dialog.getByTestId('show-showTranslation').click());
  await take(page, 'languages', 'Comics in any language, translated into yours');
  taken.splice(1, 0, taken.pop()); // the second picture of the listing

  const folder = path.join(images, FOLDERS[size]);
  fs.rmSync(folder, { recursive: true, force: true });
  fs.mkdirSync(folder, { recursive: true });
  await Promise.all(taken.map(({ raw, name, caption }, i) => storePicture(raw, path.join(folder, `${i + 1}_${name}.png`), screen, caption)));
  if (size === 'phone') await sharp(taken[0].raw).resize(720).webp({ quality: 86, effort: 6 }).toFile(at('site/app-read.webp'));
  console.log(`${size}: ${taken.length} pictures`);
}

async function video() {
  const page = await begin(SCREENS.phone);
  await options(page, 'text', textSize(36));
  await id(page, 'panel-lab-hide-text-btn').click();
  await page.mouse.move(0, 0);
  phone.tidyStatusBar();
  phone.shell('settings put system show_touches 1');
  const raw = path.join(tmp, 'raw.mp4');
  const captions = [];
  await phone.record(raw, async () => {
    const started = Date.now();
    const say = async (text) => { captions.push([(Date.now() - started) / 1000, text]); await settle(page, 1200); };
    await say('One panel at a time');
    await settle(page, 1200);
    await say('Tap a bubble for its words');
    await phone.tap(page, id(page, 'panel-bubble-hotspot-1-1'));
    await settle(page, 2500);
    await say('Tap a word for its meaning');
    await phone.tap(page, word(page, 'あめ'));
    await settle(page, 3000);
    await phone.tap(page, page.getByRole('dialog').getByRole('button', { name: /close/i }).first());
    await settle(page, 700);
    await say('Swipe to go on');
    await phone.swipe(page, id(page, 'panel-lab-swipe-stage'), -220);
    await settle(page, 2000);
    await phone.swipe(page, id(page, 'panel-lab-swipe-stage'), -220);
    await settle(page, 1800);
    await say('Translate the whole bubble');
    await phone.tap(page, id(page, 'panel-lab-translate-btn'));
    await settle(page, 3000);
    await phone.tap(page, page.getByRole('dialog').getByRole('button', { name: /close/i }).first());
    await settle(page, 700);
    await say('Make the text as large as you need');
    await phone.tap(page, id(page, 'panel-lab-display'));
    await settle(page, 900);
    const dialog = page.getByRole('dialog');
    await phone.tap(page, dialog.getByTestId('quick-text-more'));
    const slider = dialog.getByRole('slider', { name: 'Text size', exact: true });
    for (let px = 38; px <= 60; px += 2) { await slider.fill(String(px)); await settle(page, 60); }
    await settle(page, 500);
    await phone.tap(page, page.getByRole('dialog').getByRole('button', { name: 'Close', exact: true }));
    await settle(page, 2500);
    await say('Choose your colours');
    await phone.tap(page, id(page, 'panel-lab-display'));
    await settle(page, 700);
    await phone.tap(page, page.getByRole('dialog').getByTestId('options-back'));
    await settle(page, 500);
    await phone.tap(page, page.getByRole('dialog').getByTestId('options-colours'));
    await settle(page, 700);
    await phone.tap(page, page.getByRole('dialog').getByRole('button', { name: /Yellow/i }).first());
    await settle(page, 900);
    await phone.tap(page, page.getByRole('dialog').getByRole('button', { name: 'Close', exact: true }));
    await settle(page, 2500);
  });
  phone.shell('settings put system show_touches 0');

  const ffmpeg = (...args) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...args], { stdio: 'inherit' });
  const h264 = (crf) => ['-c:v', 'libx264', '-preset', 'slow', '-crf', String(crf), '-pix_fmt', 'yuv420p', '-movflags', '+faststart'];
  const { vertical, poster, wide } = videoOutputs;
  fs.mkdirSync(path.dirname(wide), { recursive: true });
  ffmpeg('-i', raw, '-vf', 'fps=30,scale=720:-2', '-an', ...h264(27), vertical);
  ffmpeg('-ss', String(captions[2][0]), '-i', raw, '-frames:v', '1', path.join(tmp, 'poster.png'));
  await sharp(path.join(tmp, 'poster.png')).resize(720).webp({ quality: 84 }).toFile(poster);

  // The wide one has the phone on the right and says what is happening on the left
  const cards = captions.map(([from, text], i) => ({ from, to: captions[i + 1]?.[0] ?? 999, text, file: path.join(tmp, `card-${i}.png`) }));
  const card = (text) => `<div style="height:100%;padding:0 780px 0 120px;display:grid;align-content:center;gap:40px">
    <div style="display:flex;align-items:center;gap:22px;font-size:54px"><img src="${source(at('site/icon.png'))}" width="92" style="border:5px solid #000;border-radius:22px">KanaPanel</div>
    <p style="font-size:120px;letter-spacing:-.015em;text-wrap:balance">${text}</p></div>
    <div style="position:absolute;left:1236px;top:36px;width:584px;height:1008px;border-radius:60px;background:#000"></div>`;
  await Promise.all(cards.map(({ file, text }) => draw(file, 1920, 1080, card(text))));
  const layers = cards.map(({ from, to }, i) => `[v${i}][${i + 1}]overlay=enable='between(t,${from},${to})'[v${i + 1}]`);
  ffmpeg('-i', raw, ...cards.flatMap(({ file }) => ['-i', file]), '-filter_complex',
    `color=0xffe600:s=1920x1080:r=30[v0];${layers.join(';')};[0]fps=30,scale=-2:960[app];[v${cards.length}][app]overlay=1258:60:shortest=1`,
    '-an', ...h264(18), wide);
  console.log(`${vertical}, ${poster}, and ${wide}`);
}

try {
  if (what === 'video') await video();
  else for (const size of only ? [only] : Object.keys(SCREENS)) await pictures(size);
} catch (err) {
  phone.picture(path.join(os.tmpdir(), 'kanapanel-capture-failed.png'));
  console.error(`The screen when it went wrong: ${os.tmpdir()}/kanapanel-capture-failed.png`);
  throw err;
} finally {
  await browser.close();
}
process.exit(0);
