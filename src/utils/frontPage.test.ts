import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { FrontPage, frontPageTexts } from './frontPage';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kanapanel-front-page-'));
after(() => fs.rmSync(dir, { recursive: true }));

const template = `<html lang="%lang%" dir="%dir%"><link rel="canonical" href="https://kanapanel.com/%path%">
<h1>{{Read comics}}</h1><p>{{Open <a href="/app" class="main">the reader</a> now}}</p><ul>%languages%</ul><script id="texts" type="application/json">%texts%</script></html>`;
fs.writeFileSync(path.join(dir, 'index.html'), template);
fs.writeFileSync(path.join(dir, 'reader.js'), "say(t('Size: {size}', { size }));");
fs.writeFileSync(path.join(dir, 'panels.js'), 'window.panels = [{ "alt": "A cat.", "english": "Meow", "words": [["ねこ", "", "", "cat"]] }];');
fs.mkdirSync(path.join(dir, 'text'));
const write = (code: string, texts: Record<string, string>) => fs.writeFileSync(path.join(dir, 'text', `${code}.json`), JSON.stringify(texts));
write('ar', { 'Read comics': 'اقرأ القصص', 'Open <a>the reader</a> now': 'افتح <a>القارئ</a> الآن', 'A cat.': 'قطة</script>' });
write('zh-Hant', { 'Read comics': '讀漫畫' });
write('pt', { 'Read comics': 'Ler "BD"' });
const page = new FrontPage(dir, template);

test('the texts for translation come from the page and from its script, without addresses', () => {
  assert.deepEqual(frontPageTexts(dir), ['Read comics', 'Open <a>the reader</a> now', 'Size: {size}', 'A cat.', 'Meow', 'cat']);
});

test("a visitor gets the first of their languages that the page has", () => {
  assert.equal(page.languageFor('de-DE,de;q=0.9,ar;q=0.8,en;q=0.7'), 'ar');
  assert.equal(page.languageFor('en;q=0.5,pt-BR'), 'pt');
  assert.equal(page.languageFor('zh-TW,zh;q=0.9'), 'zh-Hant');
  assert.equal(page.languageFor('ar;q=0,en'), 'en');
  for (const nothing of [undefined, '', '*', 'xx', '../../etc']) assert.equal(page.languageFor(nothing), 'en');
});

test('the page is translated, keeps the addresses of its links and turns round for Arabic', () => {
  const html = page.html('ar');
  assert.match(html, /<html lang="ar" dir="rtl">/);
  assert.match(html, /<h1>اقرأ القصص<\/h1>/);
  assert.match(html, /افتح <a href="\/app" class="main">القارئ<\/a> الآن/);
  assert.match(html, /href="https:\/\/kanapanel\.com\/ar"/);
  assert.match(html, /<a href="\/ar" hreflang="ar" lang="ar" dir="rtl" aria-current="true">العربية<\/a> <span lang="en" dir="ltr">\(Arabic\)<\/span>/);
  assert.match(html, /"A cat\.":"قطة\\u003c\/script>"/, 'a text cannot end the script');
});

test('what is not translated stays English', () => {
  assert.match(page.html('zh-Hant'), /Open <a href="\/app" class="main">the reader<\/a> now/);
  assert.match(page.html('en', ''), /<html lang="en-GB" dir="ltr">.*href="https:\/\/kanapanel\.com\/"/s);
});

test('a quotation mark in a translation cannot end an attribute', () => {
  assert.match(page.html('pt'), /<h1>Ler &quot;BD&quot;<\/h1>/);
});
