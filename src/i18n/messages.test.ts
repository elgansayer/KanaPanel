import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { chapterName, pictureText, plural, setMessages, t } from './messages';

afterEach(() => setMessages('en', {}));

test('a text without a translation is shown in English, with its gaps filled', () => {
  setMessages('th', { Options: 'ตัวเลือก' });
  assert.equal(t('Options'), 'ตัวเลือก');
  assert.equal(t('Panel {panelNumber}', { panelNumber: 3 }), 'Panel 3');
  assert.equal(plural(1, '{count} page', '{count} pages'), '1 page');
  assert.equal(plural(2, '{count} page', '{count} pages'), '2 pages');
});

test('numbers use the plural forms of the language', () => {
  setMessages('ar', { '{count} pages': { zero: 'لا صفحات', one: 'صفحة واحدة', two: 'صفحتان', few: '{count} صفحات', many: '{count} صفحة', other: '{count} صفحة' } });
  assert.equal(plural(0, '{count} page', '{count} pages'), 'لا صفحات');
  assert.equal(plural(2, '{count} page', '{count} pages'), 'صفحتان');
  assert.equal(plural(5, '{count} page', '{count} pages'), '5 صفحات');
  assert.equal(plural(11, '{count} page', '{count} pages'), '11 صفحة');
});

test("KanaPanel's own chapter names are translated, and those of a comic are not", () => {
  setMessages('de', { 'Chapter {chapterNumber}': 'Kapitel {chapterNumber}' });
  assert.equal(chapterName('Chapter 5'), 'Kapitel 5');
  assert.equal(chapterName('Chapter 10.5'), 'Kapitel 10.5');
  assert.equal(chapterName('Chapter of Sorrow'), 'Chapter of Sorrow');
});

test('the saved English description of a page is read in the language of the menus', () => {
  setMessages('de', {
    'Chapter {chapterNumber}': 'Kapitel {chapterNumber}',
    'Page {pageNumber}': 'Seite {pageNumber}',
    'Panel {panelNumber}': 'Bild {panelNumber}',
    'A cat sleeps.': 'Eine Katze schläft.',
  });
  assert.equal(pictureText('My comic, chapter 2, page 3, panel 1'), 'My comic, Kapitel 2, Seite 3, Bild 1');
  assert.equal(pictureText('Chapter 2 — Page 3, Panel 1'), 'Kapitel 2, Seite 3, Bild 1');
  assert.equal(pictureText('Page 4'), 'Seite 4');
  assert.equal(pictureText('A cat sleeps.'), 'Eine Katze schläft.');
  assert.equal(pictureText('Somebody else wrote this.'), 'Somebody else wrote this.');
});
