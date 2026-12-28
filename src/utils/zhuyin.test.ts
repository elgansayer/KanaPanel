import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pinyinToZhuyin } from './zhuyin';

test('pinyin becomes zhuyin, with the tones', () => {
  const words: [string, number, string][] = [
    ['māo', 1, 'ㄇㄠ'], ['nǐ', 1, 'ㄋㄧˇ'], ['hěn', 1, 'ㄏㄣˇ'], ['ba', 1, '˙ㄅㄚ'], ['yīdìng', 2, 'ㄧ ㄉㄧㄥˋ'], ['xiàyǔ', 2, 'ㄒㄧㄚˋ ㄩˇ'],
    ['zhèlǐ', 2, 'ㄓㄜˋ ㄌㄧˇ'], ['shì', 1, 'ㄕˋ'], ['lǜsè', 2, 'ㄌㄩˋ ㄙㄜˋ'], ['jūnzǐ', 2, 'ㄐㄩㄣ ㄗˇ'], ['xiōngdì', 2, 'ㄒㄩㄥ ㄉㄧˋ'],
    ['zhuāngzi', 2, 'ㄓㄨㄤ ˙ㄗ'], ['wǎnshang', 2, 'ㄨㄢˇ ˙ㄕㄤ'], ['yuányīn', 2, 'ㄩㄢˊ ㄧㄣ'], ['érzi', 2, 'ㄦˊ ˙ㄗ'], ['wèng', 1, 'ㄨㄥˋ'],
  ];
  for (const [pinyin, characters, zhuyin] of words) assert.equal(pinyinToZhuyin(pinyin, characters), zhuyin, pinyin);
});

test('the number of characters decides where a syllable ends', () => {
  assert.equal(pinyinToZhuyin('xiān', 1), 'ㄒㄧㄢ');
  assert.equal(pinyinToZhuyin('Xī’ān', 2), 'ㄒㄧ ㄢ');
  assert.equal(pinyinToZhuyin('fāngàn', 2), 'ㄈㄤ ㄢˋ');
});

test('what is not pinyin stays as it is', () => {
  for (const word of ['OK', 'zzz', '', '3']) assert.equal(pinyinToZhuyin(word, 1), null, word);
});
