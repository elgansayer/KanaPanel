// Run with `node dev/components/test.mjs`. Starts Vite and opens the showcase in Chrome.
import assert from 'node:assert/strict';
import { mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

const server = await createServer({
  logLevel: 'error',
  server: { host: '127.0.0.1', port: 0, hmr: false },
});
const captureDir = process.env.KANAPANEL_SHOWCASE_CAPTURES;
if (captureDir) {
  assert.ok(path.isAbsolute(captureDir));
  await mkdir(captureDir, { recursive: true });
}

function luminance(color) {
  const values = color.match(/^rgb\((\d+), (\d+), (\d+)\)$/);
  assert.ok(values, `Expected an opaque rendered colour, got ${color}`);
  const linear = values.slice(1).map((channel) => {
    const v = Number(channel) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return linear[0] * 0.2126 + linear[1] * 0.7152 + linear[2] * 0.0722;
}

function contrast(a, b) {
  const light = luminance(a);
  const dark = luminance(b);
  return (Math.max(light, dark) + 0.05) / (Math.min(light, dark) + 0.05);
}

let browser;
try {
  await server.listen();
  const { port } = server.httpServer.address();
  browser = await chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome' });
  const page = await browser.newPage({ viewport: { width: 320, height: 800 } });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(`http://127.0.0.1:${port}/dev/components/`);
  await page.getByRole('heading', { name: 'KanaPanel component showcase' }).waitFor();

  const theme = page.getByRole('combobox', { name: 'Theme', exact: true });
  const menu = page.getByRole('combobox', { name: 'Menu language' });
  const scale = page.getByRole('switch', { name: '200% text' });
  const save = page.getByRole('button', { name: 'Save', exact: true });
  const cancel = page.getByRole('button', { name: 'Cancel', exact: true });
  const add = page.getByRole('button', { name: 'Add a comic', exact: true }).first();
  const title = page.getByRole('textbox', { name: 'Title' });
  const language = page.getByRole('combobox', { name: 'Language', exact: true });
  const translation = page.getByRole('switch', { name: 'Reveal translation' });
  assert.equal(await page.getByRole('button', { name: 'Done', exact: true }).isDisabled(), true);
  assert.equal(await page.getByRole('switch', { name: 'Word translation' }).isDisabled(), true);

  await page.keyboard.press('Tab');
  assert.equal(await theme.evaluate((node) => document.activeElement === node), true);
  await page.keyboard.press('Tab');
  assert.equal(await menu.evaluate((node) => document.activeElement === node), true);
  await page.keyboard.press('Tab');
  assert.equal(await scale.evaluate((node) => document.activeElement === node), true);
  await page.keyboard.press('Tab');
  assert.equal(await save.evaluate((node) => document.activeElement === node), true);
  assert.deepEqual(await save.evaluate((node) => {
    const style = getComputedStyle(node);
    return [style.outlineStyle, style.outlineWidth];
  }), ['solid', '3px']);
  await page.keyboard.press('Enter');
  await page.getByText('Saved', { exact: true }).waitFor();

  await cancel.click();
  await add.press('Space');
  await page.getByRole('region', { name: 'Actions' }).getByText('Add a comic', { exact: true }).waitFor();
  await title.fill('Example comic');
  await language.focus();
  await language.press('ArrowDown');
  assert.equal(await language.inputValue(), 'th');
  await translation.press('Space');
  assert.equal(await translation.isChecked(), true);
  await cancel.click();
  assert.equal(await title.inputValue(), '');
  assert.equal(await language.inputValue(), 'en');
  assert.equal(await translation.isChecked(), false);
  console.log('ok - labelled controls, keyboard order and activation, focus outline and disabled states');

  const sample = (code) => page.getByTestId(`display-sample-${code}`);
  const sampleText = (code) => sample(code).getByTestId('reading-preview').first();
  const fontWeight = (node) => node.evaluate((el) => getComputedStyle(el).fontWeight);
  assert.equal(await fontWeight(sampleText('ar')), '400');
  assert.equal(await sampleText('ar').getAttribute('dir'), 'rtl');
  assert.equal(await sampleText('ar').locator('bdi').getAttribute('dir'), 'ltr');
  assert.match(await sampleText('ar').textContent(), /١٢ KP-42/);
  assert.equal(await sampleText('ar').evaluate((el) => getComputedStyle(el).letterSpacing), 'normal');
  assert.equal(await sampleText('und').getAttribute('dir'), 'auto');
  assert.deepEqual(await sampleText('ja').locator('ruby rt').allTextContents(), ['しま', 'あさ']);
  assert.match(await sampleText('en').textContent(), /Cafe\u0301/);
  const bold = page.getByRole('switch', { name: 'Bold', exact: true });
  await bold.press('Space');
  assert.equal(await bold.isChecked(), true);
  for (const code of ['en', 'ja', 'th', 'ar', 'zh-Hans', 'zh-Hant', 'ko', 'hi', 'und']) {
    assert.equal(await sampleText(code).getAttribute('lang'), code);
    assert.equal(await fontWeight(sampleText(code)), '700');
  }
  assert.equal(await bold.evaluate((node) => document.activeElement === node), true);
  await bold.press('Space');
  assert.equal(await fontWeight(sampleText('th')), '400');
  console.log('ok - live font weight, native script tags, RTL identifier isolation, ruby and fallback');
  const leadingLatin = page.getByTestId('leading-latin');
  assert.equal(await leadingLatin.getAttribute('lang'), 'ar');
  assert.equal(await leadingLatin.getAttribute('dir'), 'auto');
  assert.equal(await leadingLatin.evaluate((el) => getComputedStyle(el).direction), 'ltr');
  assert.equal(await page.getByTestId('neutral-arabic').evaluate((el) => getComputedStyle(el).direction), 'rtl');

  const script = page.getByRole('combobox', { name: 'Example script' });
  const below = page.getByRole('switch', { name: 'Below the line' });
  await below.press('Space');
  assert.equal(await sampleText('ja').locator('ruby').count(), 0);
  const kana = sample('ja').getByTestId('reading-preview-kana');
  assert.equal(await kana.getAttribute('lang'), 'ja');
  assert.match(await kana.textContent(), /しま.*の.*あさ/);
  await script.selectOption('kana');
  assert.equal(await kana.count(), 0);
  assert.equal(await sampleText('ja').getAttribute('lang'), 'ja');
  assert.match(await sampleText('ja').textContent(), /しま.*の.*あさ/);
  assert.doesNotMatch(await sampleText('ja').textContent(), /[島朝]/);
  await script.selectOption('latin');
  for (const code of ['ja', 'th', 'ar', 'ko', 'hi']) {
    assert.equal(await sampleText(code).getAttribute('lang'), `${code}-Latn`);
    assert.equal(await sampleText(code).getAttribute('dir'), 'ltr');
  }
  assert.equal(await sampleText('ar').locator('bdi').textContent(), 'KP-42');
  assert.match(await sampleText('ja').textContent(), /shima no asa/);
  for (const code of ['zh-Hans', 'zh-Hant']) {
    assert.equal(await sampleText(code).getAttribute('lang'), 'zh-Latn');
    assert.match(await sampleText(code).textContent(), /dǎo shàng de zǎo chén/);
  }
  await script.selectOption('zhuyin');
  for (const code of ['zh-Hans', 'zh-Hant']) {
    assert.equal(await sampleText(code).getAttribute('lang'), 'zh-Bopo');
    assert.match(await sampleText(code).textContent(), /ㄉㄠˇ/);
  }
  assert.equal(await sampleText('ko').getAttribute('lang'), 'ko');
  await script.selectOption('printed');
  await below.press('Space');
  console.log('ok - fallback examples follow the selected script and below-line readings');

  const reading = page.getByRole('tab', { name: 'Reading' });
  const writing = page.getByRole('tab', { name: 'Writing' });
  await reading.press('ArrowRight');
  assert.equal(await writing.getAttribute('aria-selected'), 'true');
  assert.equal(await reading.getAttribute('tabindex'), '-1');
  assert.equal(await writing.evaluate((el) => document.activeElement === el), true);
  await page.getByRole('tabpanel', { name: 'Writing' }).waitFor();
  const sampleInput = page.getByRole('textbox', { name: 'Sample text' });
  await sampleInput.fill('لُغَةٌ');
  assert.equal(await sampleInput.evaluate((el) => getComputedStyle(el).direction), 'rtl');
  await writing.press('Home');
  assert.equal(await reading.getAttribute('aria-selected'), 'true');
  assert.equal(await reading.evaluate((el) => document.activeElement === el), true);
  await menu.selectOption('ar');
  await page.locator('html[lang="ar"][dir="rtl"]').waitFor({ state: 'attached' });
  assert.equal(await leadingLatin.evaluate((el) => getComputedStyle(el).direction), 'ltr');
  await reading.press('ArrowLeft');
  assert.equal(await writing.getAttribute('aria-selected'), 'true');
  await writing.press('Home');
  await menu.selectOption('en');
  await page.locator('html[lang="en"][dir="ltr"]').waitFor({ state: 'attached' });
  console.log('ok - shared tabs support focus, arrow keys and RTL, and text fields follow typed script');

  const initialSize = await page.locator('html').evaluate((node) => parseFloat(getComputedStyle(node).fontSize));
  await scale.press('Space');
  await page.waitForFunction((size) => parseFloat(getComputedStyle(document.documentElement).fontSize) === size * 2, initialSize);
  const scaleLabelLines = await scale.evaluate((button) => {
    const range = document.createRange();
    range.selectNodeContents([...button.childNodes].find((node) => node.nodeType === Node.TEXT_NODE));
    return new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size;
  });
  assert.ok(scaleLabelLines <= 2, 'the switch indicator leaves room for the label at 320px and 200% text');
  const scrollBehavior = (localChoice) => page.evaluate(async (reduced) => {
    const { setReaderReduceMotion, readingScrollBehavior } = await import('/src/utils/readerMotion.ts');
    setReaderReduceMotion(reduced);
    return [readingScrollBehavior(), getComputedStyle(document.documentElement).scrollBehavior];
  }, localChoice);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  assert.deepEqual(await scrollBehavior(true), ['instant', 'auto']);
  await page.reload();
  await page.evaluate(async () => { await import('/src/utils/readerMotion.ts'); });
  await page.locator('html[data-reduce-motion]').waitFor({ state: 'attached' });
  // A reload resets the showcase controls. Restore the test scale before checking themes.
  await scale.press('Space');
  await page.waitForFunction((size) => parseFloat(getComputedStyle(document.documentElement).fontSize) === size * 2, initialSize);
  assert.deepEqual(await scrollBehavior(false), ['smooth', 'smooth']);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  assert.deepEqual(await scrollBehavior(false), ['instant', 'auto']);

  const themes = {
    'dark-hc': 'rgb(0, 0, 0)',
    'yellow-black': 'rgb(0, 0, 0)',
    'light-hc': 'rgb(255, 255, 255)',
    sepia: 'rgb(245, 236, 215)',
  };
  const bodyText = { 'dark-hc': '#ffffff', 'yellow-black': '#ffe600', 'light-hc': '#000000', sepia: '#231a10' };
  for (const [code, direction] of [['en', 'ltr'], ['th', 'ltr'], ['ar', 'rtl']]) {
    await menu.selectOption(code);
    await page.locator(`html[lang="${code}"][dir="${direction}"]`).waitFor({ state: 'attached' });
    if (code !== 'en') {
      const messages = JSON.parse(await readFile(new URL(`../../public/menus/${code}.json`, import.meta.url), 'utf8'));
      await page.getByRole('textbox', { name: messages.Title }).waitFor();
      await page.getByRole('button', { name: messages.Save, exact: true }).waitFor();
    }
    for (const [name, background] of Object.entries(themes)) {
      await theme.selectOption(name);
      await page.waitForFunction(({ name, background, text }) => {
        const html = document.documentElement;
        const style = getComputedStyle(html);
        return html.dataset.theme === name && style.backgroundColor === background
          && style.getPropertyValue('--reader-text').trim() === text;
      }, { name, background, text: bodyText[name] });
      const wide = await page.evaluate(() => {
        const selectors = 'html, .showcase, .showcase-panel, .showcase-actions, .showcase-settings, [data-testid="reading-preview"]';
        const overflowing = [...document.querySelectorAll(selectors)].filter((node) => node.scrollWidth > node.clientWidth + 1);
        return overflowing.map((node) => node.className || node.tagName);
      });
      assert.deepEqual(wide, [], `${name} in ${code} overflows at 320px and 200% text`);
      if (code === 'en') {
        const pair = await page.evaluate(async () => {
          await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
          const actions = document.querySelector('.showcase-panel[aria-labelledby="actions-heading"]');
          const surface = getComputedStyle(actions).backgroundColor;
          const primary = getComputedStyle(actions.querySelector('.button-main'));
          const ordinary = getComputedStyle(actions.querySelector('.button:not(.button-main)'));
          const sample = document.querySelector('[data-testid="reading-preview"]');
          const probe = document.createElement('span');
          probe.style.color = 'var(--reader-focus)';
          actions.append(probe);
          const focus = getComputedStyle(probe).color;
          probe.remove();
          return {
            reading: [getComputedStyle(sample).color, getComputedStyle(sample.closest('.showcase-panel')).backgroundColor],
            primary: [primary.color, primary.backgroundColor],
            ordinary: [ordinary.color, ordinary.backgroundColor],
            boundary: [ordinary.borderTopColor, surface],
            focus: [focus, surface],
          };
        });
        const measured = Object.fromEntries(Object.entries(pair).map(([label, colors]) => [label, contrast(...colors)]));
        for (const [label, ratio] of Object.entries(measured)) {
          assert.ok(ratio >= (label === 'boundary' || label === 'focus' ? 3 : 4.5), `${name} ${label}: ${ratio}`);
        }
        console.log(`ok - ${name} contrast ${Object.entries(measured).map(([label, ratio]) => `${label} ${ratio.toFixed(2)}`).join(', ')}`);
      }
      if (captureDir) {
        await page.screenshot({ path: path.join(captureDir, `${code}-${name}-320-200.png`), animations: 'disabled' });
      }
    }
  }
  await scale.press('Space');
  await page.setViewportSize({ width: 1280, height: 900 });
  if (captureDir) await page.screenshot({ path: path.join(captureDir, 'ar-sepia-1280-100.png'), animations: 'disabled' });
  await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' });
  await menu.focus();
  assert.equal(await reading.getAttribute('aria-selected'), 'true');
  const outline = await reading.evaluate((node) => {
    const style = getComputedStyle(node);
    return [style.outlineStyle, style.outlineWidth];
  });
  assert.equal(await reading.evaluate((node) => node !== document.activeElement), true);
  assert.equal(outline[0], 'solid');
  assert.ok(parseFloat(outline[1]) >= 2, 'selected tabs keep a visible boundary in forced colours');
  if (captureDir) await page.screenshot({ path: path.join(captureDir, 'ar-forced-colours-1280-100.png'), animations: 'disabled' });
  assert.deepEqual(errors, []);
  console.log('ok - four themes, English, Thai and Arabic RTL, reduced motion and 200% text without horizontal overflow');
} finally {
  await browser?.close();
  await server.close();
}
