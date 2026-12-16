import test from 'node:test';
import assert from 'node:assert/strict';
import {
  exportLanguageIslandCsv,
  hasKnownWordTranslation,
  kanaToRomaji,
  kanaTokenToRomaji,
  lookupWordGloss,
  resolveDialogueTokens,
} from './japaneseLanguage';

test('kanaTokenToRomaji converts hiragana, katakana, digraphs, gemination, and particles accurately', () => {
  assert.equal(kanaTokenToRomaji('は'), 'wa');
  assert.equal(kanaTokenToRomaji('へ'), 'e');
  assert.equal(kanaTokenToRomaji('を'), 'o');
  assert.equal(kanaTokenToRomaji('ちきゅう'), 'chikyuu');
  assert.equal(kanaTokenToRomaji('ヒーロー'), 'hiiroo');
  assert.equal(kanaTokenToRomaji('ワンパン'), 'wanpan');
  assert.equal(kanaTokenToRomaji('くそっ'), 'kuso');
  assert.equal(kanaTokenToRomaji('やった'), 'yatta');
  assert.equal(kanaTokenToRomaji('スーパー'), 'suupaa');
});

test('kanaToRomaji converts full spaced-kana sentences cleanly', () => {
  assert.equal(
    kanaToRomaji('しゅみ で ヒーロー を やっている もの だ 。'),
    'shumi de hiiroo o yatteiru mono da.'
  );
  assert.equal(
    kanaToRomaji('おれ は ちきゅう の いし から うまれた ！'),
    'ore wa chikyuu no ishi kara umareta!'
  );
});

test('resolveDialogueTokens preserves word glosses and skips punctuation for glossing', () => {
  const tokens = resolveDialogueTokens({
    speaker_id: 'Speaker 2',
    spaced_kana: 'しゅみ で ヒーロー を やっている もの だ 。',
    original_jp: '趣味でヒーローをやっている者だ。',
  });
  assert.equal(tokens.length, 8);
  assert.equal(tokens[0].kana, 'しゅみ');
  assert.equal(tokens[0].romaji, 'shumi');
  assert.equal(tokens[0].gloss, 'hobby');
  assert.equal(tokens[2].kana, 'ヒーロー');
  assert.equal(tokens[2].gloss, 'hero');
  assert.equal(tokens[7].isPunctuation, true);
});

test('lookupWordGloss resolves known words cleanly and returns empty string for unknown words', () => {
  const known = lookupWordGloss('とつじょ');
  assert.equal(known.kanji, '突如');
  assert.equal(known.gloss, 'suddenly; all of a sudden');
  assert.equal(hasKnownWordTranslation(known.gloss), true);

  const unknown = lookupWordGloss('めずらしいことば');
  assert.equal(unknown.gloss, '');
  assert.equal(hasKnownWordTranslation(unknown.gloss), false);
});

test('exportLanguageIslandCsv produces valid escaped UTF-8 CSV', () => {
  const csv = exportLanguageIslandCsv([
    {
      kind: 'word',
      kana: 'ちきゅう',
      originalJp: '地球',
      romaji: 'chikyuu',
      translation: 'the Earth',
      seriesTitle: 'ワンパンマン',
      chapterTitle: '第1話 一撃',
    },
  ]);
  assert.ok(csv.includes('Type,Spaced Kana,Original Japanese,Romaji,Translation,Series,Chapter'));
  assert.ok(csv.includes('"word","ちきゅう","地球","chikyuu","the Earth"'));
});
