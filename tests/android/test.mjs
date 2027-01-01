// Uses the real Android app in an emulator, with real touches: adding a comic, reading, saving, no
// internet, restarting, turning the phone, 200% text, other languages, the back button and a damaged file.
//   npm run test:android              Android 15 and 17, with the debug build
//   npm run test:android -- 35 x.apk  one version, with another build
// Needs the app: npm run sync:mobile && (cd android && ./gradlew assembleDebug)
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { sampleComicZip } from '../../mobile/store/sample-comic.mjs';
import { APP, SCREENS, chooseComicLanguage, setFreeComicFilter, startEmulator } from '../../mobile/store/emulator.mjs';
import gallery from '../../src/gallery.json' with { type: 'json' };

const [api, apk = path.resolve(import.meta.dirname, '../../android/app/build/outputs/apk/debug/app-debug.apk')] = process.argv.slice(2);
if (!api) {
  // Each version in an emulator of its own, at the same time
  const runs = ['35', '37'].map((version) => new Promise((resolve) => {
    spawn(process.execPath, [import.meta.filename, version, apk], { stdio: 'inherit' }).once('exit', resolve);
  }));
  process.exit((await Promise.all(runs)).some((code) => code !== 0) ? 1 : 0);
}

const phone = await startEmulator({ api: Number(api), port: Number(process.env.PORT) || 5500 + 2 * Number(api) });
const step = (text) => console.log(`Android ${api}: ${text}`);
let page;
const id = (name) => page.getByTestId(name);
const nav = (name) => page.getByRole('button', { name }).filter({ visible: true }).first();
const words = () => id('panel-lab-dialogue-text');
const counter = (text) => id('panel-lab-counter').filter({ hasText: text }).waitFor();
const back = () => phone.shell('input keyevent KEYCODE_BACK');
const online = (yes) => phone.shell(`cmd connectivity airplane-mode ${yes ? 'disable' : 'enable'}`);
async function readGalleryComic(slug) {
  const button = id('comic-' + slug).getByRole('button').first();
  await button.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
  await phone.tap(page, button);
  const guide = id('gallery-guide-read');
  const entry = await Promise.any([
    guide.waitFor({ state: 'visible' }).then(() => 'guide'),
    id('reader-mode-switch').waitFor({ state: 'visible' }).then(() => 'reader'),
  ]);
  if (entry === 'guide') {
    await fits('the gallery reading guide at 200% text');
    await phone.tap(page, guide);
    await id('open-chapters-btn').waitFor();
  } else if (entry !== 'reader') {
    throw new Error('The gallery comic opened neither its reading guide nor its first page.');
  }
  await page.waitForFunction(slug => [...document.images].some(image =>
    image.src.includes('/gallery/' + slug + '/panel_1.webp') && image.naturalWidth > 300), slug);
  await fits('the gallery reader at 200% text');
}
async function openAgain() {
  await phone.close();
  page = await phone.open();
  await id('open-chapters-btn').waitFor();
}
/** Nothing is wider than the screen, and no button's words are cut off. */
async function fits(where) {
  await page.waitForTimeout(400);
  const wrong = await page.evaluate(() => ({
    wide: Math.max(0, document.documentElement.scrollWidth - innerWidth),
    cut: [...document.querySelectorAll('button:not([data-testid^="panel-bubble-hotspot"])')]
      .filter((b) => b.offsetParent && b.scrollWidth > b.clientWidth + 1).map((b) => b.textContent),
  }));
  assert.deepEqual(wrong, { wide: 0, cut: [] }, `${where} does not fit`);
}

try {
  await phone.setScreen(SCREENS.phone);
  phone.shell('settings put system font_scale 1.0');
  phone.shell('settings put system user_rotation 0');
  phone.install(apk);
  phone.shell(`pm clear ${APP}`);
  phone.shell('logcat -b crash -c');
  online(true);
  page = await phone.open();
  await page.waitForLoadState();
  await id('setup-wizard').waitFor({ timeout: 30_000 });
  assert.equal(await page.locator('html').getAttribute('data-density'), 'standard');
  assert.equal(await page.locator('html').evaluate(root => root.style.getPropertyValue('--app-text-scale')), '');
  await phone.tap(page, id('skip-setup'));
  await id('setup-wizard').waitFor({ state: 'detached' });
  await page.getByRole('heading', { name: /No comics yet|Welcome|KanaPanel/ }).first().waitFor({ timeout: 30_000 });
  step('a new install opens with no comics');
  // Only in a build with a PostHog key
  if (await id('improve-question').count()) {
    await phone.tap(page, id('improve-no'));
    await id('improve-question').waitFor({ state: 'detached' });
    step('the question about error reports goes away after a no');
  }

  await nav('My comics').click();
  await page.getByRole('button', { name: /^Add (a )?comic/ }).first().click();
  const upload = page.getByRole('dialog');
  await upload.getByRole('button', { name: 'Choose comic files' }).waitFor();
  await upload.getByLabel('Choose comic files').setInputFiles({
    name: 'broken.kanapanel.zip', mimeType: 'application/zip', buffer: Buffer.from('this is not a zip file'),
  });
  await page.getByRole('dialog').getByRole('alert').waitFor();
  await fits('the message about a damaged file');
  await page.keyboard.press('Escape');
  await page.getByRole('dialog').waitFor({ state: 'detached' });
  step('a damaged comic file is refused with a message');

  if (Number(api) === 35) {
    const url = 'https://comics.example/rainy-day-cat.kanapanel.zip';
    const body = Buffer.from(await sampleComicZip());
    await page.route(url, (route) => route.fulfill({
      contentType: 'application/zip', headers: { 'Access-Control-Allow-Origin': '*' }, body,
    }));
    await nav(/Add (a )?comic/).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByText('Add from a link').click();
    await dialog.locator('input[type=url]').fill(url);
    await dialog.getByRole('button', { name: 'Read this link' }).click();
    await dialog.getByText('1 chapter found').waitFor();
    await dialog.getByRole('button', { name: 'Add comic' }).click();
    await id('open-chapters-btn').waitFor({ timeout: 30_000 });
    step('a direct comic link opens the downloaded comic without signing in');
  } else {
    await phone.addSampleComic(page);
  }
  if (!(await id('panel-lab-counter').count())) await nav(/Panel Lab/).click();
  await counter('1/5');
  await phone.tap(page, id('panel-bubble-hotspot-1-1'));
  await words().filter({ hasText: 'あめ' }).waitFor();
  await id('panel-lab-display').click();
  const displayOptions = page.getByRole('dialog');
  await displayOptions.getByTestId('appearance-studyScale').waitFor();
  await displayOptions.getByTestId('quick-text-more').click();
  const wordRomanization = displayOptions.getByTestId('show-wordRomaji');
  assert.equal(await wordRomanization.getAttribute('aria-checked'), 'true');
  await wordRomanization.click();
  assert.equal(await displayOptions.getByTestId('show-wordPronunciationGuide').getAttribute('aria-checked'), 'true');
  await displayOptions.getByRole('button', { name: 'Close', exact: true }).click();
  await displayOptions.waitFor({ state: 'detached' });
  await phone.tap(page, words().getByRole('button', { name: 'あめ', exact: true }));
  const rainGuide = id('pronunciation-guide');
  await rainGuide.getByText('Tokyo pitch accent', { exact: true }).waitFor();
  await rainGuide.getByText('The pitch drops after the first mora.', { exact: false }).waitFor();
  assert.equal(await id('inspect-romaji').count(), 0);
  await fits('the pitch accent for rain');
  back();
  await rainGuide.waitFor({ state: 'detached' });
  step('a Japanese word shows its Tokyo pitch accent with romanization turned off');
  await phone.swipe(page, id('panel-lab-swipe-stage'), -220);
  await words().filter({ hasText: 'にゃあ' }).waitFor();
  await phone.tap(page, words().getByRole('button', { name: 'にゃあ' }));
  await id('inspect-translation').filter({ hasText: 'meow' }).waitFor();
  // The window opens on Close, so this is how a screen reader says the meaning
  await page.getByRole('status').filter({ hasText: 'にゃあ. meow' }).waitFor({ state: 'attached' });
  await phone.tap(page, id('inspect-listen-btn'));
  await phone.tap(page, id('inspect-save-btn'));
  await id('inspect-saved-note').filter({ hasText: 'Saved to island' }).waitFor();
  step('a comic is added, read by tapping and swiping, and a word is saved');

  back();
  await id('inspect-translation').waitFor({ state: 'detached' });
  back();
  await words().waitFor({ state: 'detached' });
  back();
  await nav('My comics').waitFor();
  await phone.sleep(300);
  await nav('My comics').click({ timeout: 5000 });
  step('the back button closes one thing at a time');

  await nav('Reader').click();
  await counter('2/5');
  await phone.sleep(1500); // the place is saved shortly after it changes
  online(false);
  await openAgain();
  await counter('2/5');
  await page.waitForFunction(() => [...document.querySelectorAll('img')].some((i) => i.naturalWidth > 300));
  await nav(/Island/).click();
  await id('island-list').getByRole('button', { name: 'にゃあ', exact: true }).click();
  await id('inspect-translation').filter({ hasText: 'meow' }).waitFor();
  await back();
  await id('inspection-window').waitFor({ state: 'detached' });
  await id('island-export-btn').click();
  const exportSheet = id('island-export');
  await exportSheet.getByText('All (1)', { exact: true }).waitFor();
  await exportSheet.getByTestId('island-export-study-pack').click();
  let chooser = false;
  for (let attempt = 0; attempt < 20 && !chooser; attempt += 1) {
    chooser = /mResumedActivity:.*ChooserActivity|topResumedActivity=.*ChooserActivity/i.test(phone.shell('dumpsys activity activities'));
    if (!chooser) await phone.sleep(250);
  }
  assert.ok(chooser, 'the Android share sheet opens for the offline Island pack');
  const pack = JSON.parse(phone.shell(`run-as ${APP} cat cache/kanapanel.v2.island-pack.json`));
  const [saved] = pack.islands.flatMap((island) => island.items);
  assert.deepEqual([pack.version, pack.language, saved.text, saved.translation.en], [2, 'ja', 'にゃあ', 'meow']);
  back();
  await exportSheet.waitFor({ state: 'detached' });
  step('offline Island export hands an intact v2 file to the native share sheet');
  await nav('Reader').click();
  await counter('2/5');
  step('without internet, after a restart, the comic opens at the same panel and the word is still saved');

  await nav('My comics').click();
  assert.equal(await id('free-comics').count(), 0, 'the default library excludes free comics');
  await setFreeComicFilter(page, true);
  await chooseComicLanguage(page, 'th');
  const galleryCount = gallery.filter((comic) => comic.language === 'th').length;
  await page.getByRole('status').filter({ hasText: new RegExp(`^${galleryCount} comics found[.]$`) }).waitFor();
  await readGalleryComic('free-lost-hat-th');
  await counter('1/5');
  await phone.tap(page, id('panel-bubble-hotspot-1-1'));
  await words().getByRole('button', { name: 'หมวก' }).waitFor();
  assert.equal(await words().evaluate((el) => el.closest('[lang]').lang), 'th');
  await page.waitForFunction(() => [...document.querySelectorAll('img')].some((i) => i.src.includes('/gallery/') && i.naturalWidth > 300));
  for (const place of ['2/5', '3/5']) {
    await phone.swipe(page, id('panel-lab-swipe-stage'), -220);
    await counter(place);
  }
  await phone.sleep(1500); // the place is saved shortly after it changes
  await openAgain();
  await counter('3/5');
  await phone.tap(page, page.locator('[data-testid^="panel-bubble-hotspot-"]').filter({ visible: true }).first());
  await words().waitFor();
  back();
  await words().waitFor({ state: 'detached' });
  await page.keyboard.press('Escape');
  await page.locator('[data-testid="panel-focus-lab"][data-full-screen="false"]').waitFor();
  await nav('My comics').click();
  // Thai is still selected. Check progress from each library filter.
  await setFreeComicFilter(page, true);
  await id('comic-free-lost-hat-th').getByText('Continue reading · Panel 3').waitFor();
  await setFreeComicFilter(page, false);
  await chooseComicLanguage(page);
  await id('comic-rainy-day-cat').getByText('Continue reading · Panel 2').click();
  await counter('2/5');
  // The app opens the comic that was read last, and reading is going to another panel
  await phone.swipe(page, id('panel-lab-swipe-stage'), -220);
  await counter('3/5');
  await phone.swipe(page, id('panel-lab-swipe-stage'), 220);
  await counter('2/5');
  step('a free Thai comic is found by its language and opens without internet, also after a restart');

  phone.shell('settings put system accelerometer_rotation 0');
  phone.shell('settings put system user_rotation 1');
  await page.waitForFunction(() => innerWidth > innerHeight);
  await counter('2/5');
  await fits('the reader on its side');
  phone.shell('settings put system user_rotation 0');
  await page.waitForFunction(() => innerWidth < innerHeight);
  await counter('2/5');
  step('turning the phone keeps the place');

  phone.shell('settings put system font_scale 2.0');
  await openAgain();
  await counter('2/5');
  await fits('the reader at 200% text');
  const offlineNotice = id('action-notice-status').filter({ hasText: 'Offline. Saved comics still work.' });
  await offlineNotice.waitFor({ state: 'attached' });
  await nav('Options').click();
  const reduceMotion = () => page.getByRole('dialog').getByTestId('reduce-motion');
  assert.equal(await reduceMotion().isChecked(), false);
  await reduceMotion().click();
  assert.equal(await reduceMotion().isChecked(), true);
  await page.locator('html[data-reduce-motion]').waitFor({ state: 'attached' });
  await page.getByRole('dialog').getByTestId('options-text').click();
  await id('action-notice-banner').waitFor({ state: 'hidden' });
  await offlineNotice.waitFor({ state: 'attached' });
  await fits('the text options at 200%');
  const weight = (el) => el.evaluate(node => getComputedStyle(node).fontWeight);
  const preview = () => page.getByRole('dialog').getByTestId('reading-preview');
  assert.equal(await weight(preview()), '400');
  await page.getByRole('dialog').getByRole('button', { name: 'Bold', exact: true }).click();
  assert.equal(await weight(preview()), '700');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await counter('2/5');
  await page.waitForFunction(() =>
    JSON.parse(localStorage.getItem('kanapanel.settings.v1::guest') ?? '{}').fontWeight === 700);
  // Leave the app as a reader would before killing the process for a cold restart.
  phone.shell('input keyevent KEYCODE_HOME');
  await phone.sleep(6000);
  await openAgain();
  await counter('2/5');
  await nav('Options').click();
  assert.equal(await reduceMotion().isChecked(), true);
  await page.locator('html[data-reduce-motion]').waitFor({ state: 'attached' });
  await reduceMotion().click();
  assert.equal(await reduceMotion().isChecked(), false);
  await page.getByRole('dialog').getByTestId('options-text').click();
  assert.equal(await weight(preview()), '700');
  await page.getByRole('dialog').getByRole('button', { name: 'Regular', exact: true }).click();
  assert.equal(await weight(preview()), '400');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  step('bold text and the local motion choice survive an offline restart at the same panel');
  await nav('My comics').click();
  await fits('My comics at 200% text');
  await nav(/Island/).click();
  await fits('saved words at 200% text');
  await nav('Reader').click();
  await phone.tap(page, id('panel-bubble-hotspot-2-1'));
  await words().getByRole('button', { name: 'にゃあ' }).waitFor();
  await phone.tap(page, words().getByRole('button', { name: 'にゃあ' }));
  await id('inspect-translation').waitFor();
  await fits('a word at 200% text');
  phone.shell('settings put system font_scale 1.0');
  step('at 200% text every page fits');

  // A new install on a phone in another language, without internet
  phone.shell('settings put system font_scale 2.0');
  online(false);
  for (const [language, direction] of [['th', 'ltr'], ['ar', 'rtl']]) {
    await phone.close();
    phone.shell(`pm clear ${APP}`);
    phone.shell(`cmd locale set-app-locales ${APP} --user 0 --locales ${language}`);
    page = await phone.open();
    await page.locator(`html[lang="${language}"][dir="${direction}"]`).waitFor({ state: 'attached', timeout: 30_000 });
    const messages = await page.evaluate((code) => fetch(`/menus/${code}.json`).then((res) => res.json()), language);
    await fits(`the first screen in ${language} at 200% text`);
    await nav(messages['My comics']).click();
    await fits(`My comics in ${language} at 200% text`);
    const addComic = nav(messages['Add a comic']);
    await addComic.evaluate((button) => button.scrollIntoView({ block: 'center', behavior: 'instant' }));
    const button = await addComic.elementHandle();
    await page.waitForFunction((el) => {
      const { x, y, width, height } = el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(x + width / 2, y + height / 2));
    }, button);
    await button.evaluate((el) => {
      window.__addComicTouch = null;
      el.addEventListener('pointerdown', ({ clientX, clientY }) => {
        window.__addComicTouch = { clientX, clientY };
      }, { once: true });
    });
    const tap = await phone.tap(page, addComic);
    const uploadDialog = page.getByRole('dialog');
    try {
      await uploadDialog.waitFor();
    } catch (error) {
      const geometry = await button.evaluate((el) => {
        const { x, y, width, height } = el.getBoundingClientRect();
        return {
          button: { x, y, width, height },
          viewport: { width: innerWidth, height: innerHeight, ratio: devicePixelRatio },
          pointer: window.__addComicTouch,
        };
      });
      console.error('Localized Add comic touch:', { language, tap, ...geometry });
      throw error;
    }
    await uploadDialog.getByText(messages['Add from a link'], { exact: true }).click();
    await page.locator('input[type=url]').waitFor();
    await fits(`adding a link in ${language} at 200% text`);
    await page.keyboard.press('Escape');
    await page.getByRole('dialog').waitFor({ state: 'detached' });
    await chooseComicLanguage(page, language);
    await setFreeComicFilter(page, true);
    assert.equal(await id('comic-filter-toggle').getAttribute('aria-expanded'), 'false');
    await readGalleryComic(`free-lost-hat-${language}`);
    // A picture that is on the phone is there at once, and must not stay behind "Loading"
    await page.waitForFunction(() => [...document.querySelectorAll('article img')].some((i) => i.src.includes('/gallery/') && getComputedStyle(i).opacity === '1'));
    await id('reader-mode-switch').click();
    await phone.tap(page, id('panel-lab-hint').getByRole('button'));
    await counter('1/5');
    await phone.swipe(page, id('panel-lab-swipe-stage'), -220);
    await counter('2/5');
    back(); // out of the full screen
    await nav(messages.Options).click();
    await id('options-text').filter({ visible: true }).click();
    await id('letters-latin').filter({ visible: true }).click();
    await fits(`the text options in ${language} at 200% text`);
    await id('options-back').filter({ visible: true }).click();
    await id('options-translation').filter({ visible: true }).click();
    await fits(`the language options in ${language} at 200% text`);
    await id('menus-in-english').filter({ visible: true }).click();
    await page.locator('html[lang="en"][dir="ltr"]').waitFor({ state: 'attached' });
    back(); // from the page to the menu of the options
    await id('options-text').filter({ visible: true }).waitFor();
    back();
    await page.getByRole('dialog').waitFor({ state: 'detached' });
    await phone.tap(page, page.locator('[data-testid^="panel-bubble-hotspot-"]').filter({ visible: true }).first());
    await words().waitFor();
    assert.equal(await words().evaluate((el) => el.closest('[lang]').lang), `${language}-Latn`);
  }
  phone.shell(`cmd locale set-app-locales ${APP} --user 0 --locales`);
  phone.shell('settings put system font_scale 1.0');
  online(true);
  step('on a Thai and on an Arabic phone the menus are Thai and Arabic from the start, also without internet, and comics can be shown in Latin letters');

  assert.deepEqual(phone.crashes(), []);
  step('no crashes');
} catch (err) {
  const file = path.join(os.tmpdir(), `kanapanel-android-${api}.png`);
  phone.picture(file);
  console.error(`Android ${api}: the screen when it went wrong is in ${file}\n${phone.crashes().join('\n')}`);
  console.error(err);
  process.exit(1);
}
process.exit(0);
