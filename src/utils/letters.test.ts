import assert from 'node:assert/strict';
import test from 'node:test';
import { letterChoices, lettersShown, withLetters } from './letters';

const names = (language: string) => letterChoices(language).map(({ label }) => label);

test('every language with its own letters can also be shown in Latin ones', () => {
  assert.deepEqual(names('ja'), ['Kana', 'Kanji', 'Rōmaji']);
  assert.deepEqual(names('zh-Hans'), ['Chinese characters', 'Pinyin', 'Zhuyin (bopomofo)']);
  assert.deepEqual(names('yue'), ['Chinese characters', 'Jyutping']);
  assert.deepEqual(names('ko'), ['Hangul', 'Latin letters']);
  for (const language of ['th', 'bn', 'ar', 'ru', 'el', 'hi', 'am', 'dv']) assert.deepEqual(names(language), ['As printed', 'Latin letters']);
  for (const language of ['en', 'vi', 'tr', 'und']) assert.deepEqual(names(language), []);
});

test('the choice that was made is the one that is shown', () => {
  for (const language of ['ja', 'zh-Hant', 'ko', 'th']) {
    for (const { id } of letterChoices(language)) assert.equal(lettersShown(language, { letters: 'own', showOriginalJp: false, ...withLetters(id) }), id);
  }
});

test('a choice for one language does the nearest thing in another', () => {
  assert.equal(lettersShown('ko', { letters: 'zhuyin', showOriginalJp: true }), 'printed');
  assert.equal(lettersShown('ja', { letters: 'zhuyin', showOriginalJp: false }), 'kana');
  assert.equal(lettersShown('fr', { letters: 'latin', showOriginalJp: false }), 'printed');
});
