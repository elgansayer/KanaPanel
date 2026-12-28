import test from 'node:test';
import assert from 'node:assert/strict';
import {
  exportLanguageIslandCsv,
  hasKnownWordTranslation,
  kanaToRomaji,
  kanaTokenToRomaji,
  lookupWordGloss,
  normalizeSpacedKana,
  resolveDialogueTokens,
  segmentOriginalJpTokens,
  shouldInsertSpaceBetweenTokens,
} from './japaneseLanguage';

test('kanaTokenToRomaji converts hiragana, katakana, digraphs, gemination, and particles accurately', () => {
  assert.equal(kanaTokenToRomaji('は'), 'wa');
  assert.equal(kanaTokenToRomaji('へ'), 'e');
  assert.equal(kanaTokenToRomaji('を'), 'o');
  assert.equal(kanaTokenToRomaji('ちきゅう'), 'chikyuu');
  assert.equal(kanaTokenToRomaji('ヒーロー'), 'hiiroo');
  assert.equal(kanaTokenToRomaji('パンチ'), 'panchi');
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

test('normalizeSpacedKana heals split verb conjugations, screams, small kana, prolonged marks, and punctuation spacing', () => {
  assert.equal(
    normalizeSpacedKana('また いちげき で おわ っ ち ま っ た'),
    'また いちげき で おわっちまった'
  );
  assert.equal(
    normalizeSpacedKana('くそったれ え え え え え え え え え え え え'),
    'くそったれええええええええええええ'
  );
  assert.equal(
    normalizeSpacedKana('ぐっ は あ あ あ あ あ あ あ あ'),
    'ぐっはああああああああ'
  );
  assert.equal(
    normalizeSpacedKana('もの すごい ごうおん と ゆれ が つづい て い ます ！！'),
    'もの すごい ごうおん と ゆれ が つづいています！！'
  );
  assert.equal(
    normalizeSpacedKana('きょう も めんせつ だっ た が みごと に おとさ れ た よ'),
    'きょう も めんせつ だった が みごと に おとされた よ'
  );
  assert.equal(
    normalizeSpacedKana('なん か ぜんぶ ど ー で も よく なっ て'),
    'なん か ぜんぶ どーでも よく なって'
  );
  assert.equal(
    normalizeSpacedKana('あれれ 〜？ きみ は にげ なく て も いい の か な 〜 ぷくぷくぷく ( わらい )'),
    'あれれ〜？ きみ は にげなくても いい の か な〜 ぷくぷくぷく (わらい)'
  );
  assert.equal(
    normalizeSpacedKana('さいきょう の ちから ぁああ ！'),
    'さいきょう の ちからぁああ！'
  );
  assert.equal(normalizeSpacedKana('うっ … !?'), 'うっ…!?');
  assert.equal(normalizeSpacedKana('ぬ ――― っ'), 'ぬ―――っ');
  assert.equal(
    normalizeSpacedKana('なに か きもい へん な の が で た ぞ'),
    'なに か きもい へん な の が でた ぞ'
  );
  assert.equal(
    normalizeSpacedKana('それ に いま は べつ の えもの を さがし て い て ね'),
    'それ に いま は べつ の えもの を さがしていて ね'
  );
});

test('shouldInsertSpaceBetweenTokens avoids stray spaces before closing punctuation and after opening brackets', () => {
  assert.equal(shouldInsertSpaceBetweenTokens('おわっちまった', '！'), false);
  assert.equal(shouldInsertSpaceBetweenTokens('(', 'わらい'), false);
  assert.equal(shouldInsertSpaceBetweenTokens('わらい', ')'), false);
  assert.equal(shouldInsertSpaceBetweenTokens('！', 'つぎ'), true);
  assert.equal(shouldInsertSpaceBetweenTokens('パンチ', 'で'), true);
});

test('segmentOriginalJpTokens produces clean word segments for Show Kanji highlighting', () => {
  const segs = segmentOriginalJpTokens('また一撃で終わっちまった！');
  assert.ok(segs.length >= 4);
  assert.equal(segs[segs.length - 1].text, '！');
  assert.equal(segs[segs.length - 1].isPunctuation, true);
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
      seriesTitle: 'サンプル作品',
      chapterTitle: '第1話 始まり',
    },
    { kind: 'word', kana: 'แมว', originalJp: 'แมว', romaji: 'maeo', translation: 'cat', lang: 'th', seriesTitle: '', chapterTitle: '' },
  ]);
  assert.ok(csv.includes('Type,Spaced Kana,Original,Pronunciation,Translation,Series,Chapter,Language'));
  assert.ok(csv.includes('"word","ちきゅう","地球","chikyuu","the Earth","サンプル作品","第1話 始まり","Japanese"'));
  assert.ok(csv.includes('"cat","","","Thai"'));
});
