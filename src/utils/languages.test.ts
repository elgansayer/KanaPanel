import assert from 'node:assert/strict';
import test from 'node:test';
import { cleanLanguage, isReadersLanguage, lettersJoin, menusFor, readerLanguages, readingDirection, savedLanguage, speechLocale, textDirection, titleLanguage, usesLatinLetters } from './languages';
import { languageLabel } from '../i18n/languageNames';

test('cleanLanguage keeps the language and drops the country, except for the two ways to write Chinese', () => {
  assert.equal(cleanLanguage('th-TH'), 'th');
  assert.equal(cleanLanguage('bn_BD'), 'bn');
  assert.equal(cleanLanguage('EN'), 'en');
  assert.equal(cleanLanguage('zh'), 'zh-Hans');
  assert.equal(cleanLanguage('zh-TW'), 'zh-Hant');
  assert.equal(cleanLanguage('zh-Hans-SG'), 'zh-Hans');
  assert.equal(cleanLanguage('tl'), 'fil');
  assert.equal(cleanLanguage('qu'), 'qu', 'a language outside the list is still a language');
});

test('cleanLanguage refuses names, codes for no language and anything that is not text', () => {
  for (const raw of ['Japanese', 'und', 'mul', 'zxx', '', ' ', 'x', 'th"; drop', null, undefined, 7, {}]) {
    assert.equal(cleanLanguage(raw), null, String(raw));
  }
});

test('a language has its English name first and then its own', () => {
  assert.equal(languageLabel('th'), 'Thai (ไทย)');
  assert.equal(languageLabel('bn'), 'Bangla (বাংলা)');
  assert.equal(languageLabel('en'), 'English');
});

test('every language to choose is a clean code, is listed once and has a name', () => {
  const { mine, withMenus, withoutMenus } = readerLanguages('br');
  assert.deepEqual(mine, ['br']);
  assert.ok(withMenus.includes('th') && withMenus.includes('bn') && !withoutMenus.includes('br'));
  const all = [...mine, ...withMenus, ...withoutMenus];
  assert.equal(new Set(all).size, all.length);
  assert.ok(all.length > 250, `${all.length} languages`);
  for (const code of all) {
    assert.equal(cleanLanguage(code), code);
    assert.notEqual(languageLabel(code), code);
  }
});

test('a reader whose language has no menus gets the next one of their phone, or English', () => {
  assert.equal(menusFor('th'), 'th');
  assert.equal(menusFor('br'), 'en');
});

test('voices get a country', () => {
  assert.equal(speechLocale('ja'), 'ja-JP');
  assert.equal(speechLocale('th'), 'th-TH');
  assert.equal(speechLocale('bn'), 'bn-BD');
  assert.equal(speechLocale('zh-Hant'), 'zh-TW');
});

test('scripts decide direction and letter spacing', () => {
  assert.equal(textDirection('ar'), 'rtl');
  assert.equal(textDirection('ur'), 'rtl');
  assert.equal(textDirection('th'), 'ltr');
  assert.ok(lettersJoin('bn') && lettersJoin('hi') && lettersJoin('fa'));
  assert.ok(!lettersJoin('ja') && !lettersJoin('en'));
  assert.ok(usesLatinLetters('vi') && !usesLatinLetters('ru'));
});

test('a reader of one kind of Chinese needs no translation of the other', () => {
  assert.ok(isReadersLanguage('zh-Hans', 'zh-Hant'));
  assert.ok(isReadersLanguage('th', 'th'));
  assert.ok(!isReadersLanguage('ja', 'th'));
});

test('a title is read in the language of the comic only if it is written in it', () => {
  assert.equal(titleLanguage('หมวกของฉันอยู่ไหน', 'th'), 'th');
  assert.equal(titleLanguage('Where Is My Hat?', 'th'), undefined);
  assert.equal(titleLanguage('El sombrero', 'es'), 'es');
  assert.equal(titleLanguage('Chapter 1', 'es'), undefined, 'the words of KanaPanel are English');
  assert.equal(titleLanguage('My pages', 'und'), undefined);
});

test('a saved comic keeps "not known", which is not the same as an old comic without a language', () => {
  assert.equal(savedLanguage('und'), 'und');
  assert.equal(savedLanguage(undefined), undefined);
  assert.equal(savedLanguage('th'), 'th');
  assert.equal(savedLanguage('nonsense!'), undefined);
});

test('the reading direction follows text from another script and keeps the locale for neutral text', () => {
  assert.equal(readingDirection('ar', 'KP-42 صَبَاحٌ'), 'auto');
  assert.equal(readingDirection('ar', '«صَبَاحٌ KP-42»'), 'rtl');
  assert.equal(readingDirection('ar', '١٢…'), 'rtl');
  assert.equal(readingDirection('en', '12…'), 'ltr');
  assert.equal(readingDirection('ar-Latn', 'ṣabāḥun'), 'ltr');
  assert.equal(readingDirection('en', 'صَبَاحٌ'), 'auto');
  assert.equal(readingDirection('und', '𐎠'), 'auto');
});
