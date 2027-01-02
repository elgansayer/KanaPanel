import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { hasPitchOrToneGuide, hasPronunciationGuide, pronunciationGuide, type PronunciationInput } from './pronunciation';
import { englishStress, japaneseMora, japanesePitch, parseEnglishLexicon, parseJapaneseLexicon } from './pronunciationLexicon';
import { vietnameseTones } from './pronunciationTones';

const units = (input: PronunciationInput) => pronunciationGuide(input)?.patterns[0].units;
const data = (name: string) => readFileSync(new URL(`../data/pronunciation/${name}.txt`, import.meta.url), 'utf8');

test('matches Kanjium spelling and reading, and distinguishes the pitch of homophones after a particle', () => {
  const index = parseJapaneseLexicon(data('kanjium-accents'));
  assert.ok(index.byText.size > 80_000);
  const bridge = japanesePitch(index, '橋', 'ハシ')!;
  assert.deepEqual(bridge.patterns[0].units.map(unit => unit.contour), [[0], [4]]);
  assert.deepEqual(bridge.patterns[0].particle, { text: 'が', contour: [0] });
  assert.equal(bridge.patterns[0].spokenExample, '橋が');
  const cold = japanesePitch(index, '寒い', 'さむい')!;
  assert.deepEqual(cold.patterns[0].particle, { text: '…', contour: [0] });
  assert.equal(cold.patterns[0].spokenExample, undefined);
  assert.equal(bridge.patterns[0].pitchPattern, 'odaka');
  assert.deepEqual(japanesePitch(index, '端', 'はし')?.patterns[0].particle?.contour, [4]);
  assert.equal(japanesePitch(index, '箸', 'はし')?.patterns[0].pitchPattern, 'atamadaka');
  assert.ok(bridge.comparisons?.some(comparison => comparison.pattern.accent === 0));
  assert.equal(japanesePitch(index, '橋'), undefined);
  assert.equal(japanesePitch(index, '橋', 'ばし'), undefined);
  assert.deepEqual(japaneseMora('キャッシューン'), ['きゃ', 'っ', 'しゅ', 'ー', 'ん']);
});

test('keeps numeric Kanjium variants and drops malformed or category-dependent positions', () => {
  const lexicon = parseJapaneseLexicon('飴\tあめ\t0,1,7\n飴\tあめ\t0\n雨\tあめ\t(名)1\ninvalid\t\t1');
  assert.deepEqual(japanesePitch(lexicon, '飴')?.patterns.map(pattern => pattern.accent), [0, 1]);
  assert.equal(japanesePitch(lexicon, '雨', 'あめ'), undefined);
  assert.equal(japanesePitch(lexicon, 'invalid'), undefined);
});

test('uses CMUdict vowels and stress with unknown and alternate pronunciations', () => {
  const index = parseEnglishLexicon(data('cmudict'));
  assert.ok(index.size > 120_000);
  assert.deepEqual(englishStress(index, 'pronunciation')?.patterns[0].units.map(unit => unit.stress), [
    undefined, 'secondary', undefined, 'primary', undefined,
  ]);
  assert.ok(englishStress(index, 'record')!.patterns.length > 1);
  assert.equal(englishStress(index, 'kanapanelunknown'), undefined);
});

test('derives Mandarin tones only for a usable reading of the given word', () => {
  assert.deepEqual(units({ lang: 'zh-Hans', text: '北京', romanization: 'Běijīng' })?.map(unit => unit.tone), [3, 1]);
  assert.deepEqual(units({ lang: 'zh-Hant', text: '謝謝', romanization: 'xièxie' })?.map(unit => unit.tone), [4, 5]);
  assert.deepEqual(units({ lang: 'zh', text: '媽媽', romanization: 'ma1ma5' })?.map(unit => unit.tone), [1, 5]);
  assert.deepEqual(units({ lang: 'zh', text: '西安', romanization: "Xī'ān" })?.map(unit => unit.tone), [1, 1]);
  assert.equal(units({ lang: 'zh', text: '北京', romanization: 'beijing' }), undefined);
  assert.equal(units({ lang: 'zh', text: '北京', romanization: 'bǎo' }), undefined);
  assert.equal(units({ lang: 'zh', text: '北', romanization: 'bshǎng' }), undefined);
});

test('derives numbered Jyutping and rejects missing tones', () => {
  assert.deepEqual(units({ lang: 'yue', text: '香港', romanization: 'hoeng1 gong2' })?.map(unit => unit.tone), [1, 2]);
  assert.equal(units({ lang: 'yue', text: '香港', romanization: 'hoeng1 gong' }), undefined);
  assert.equal(units({ lang: 'yue', text: '港', romanization: 'gong7' }), undefined);
});

test('provides Thai and Hanoi Vietnamese lexical tone guides', () => {
  assert.deepEqual(units({ lang: 'th', text: 'สวัสดี' })?.map(unit => unit.tone), ['low', 'low', 'mid']);
  assert.deepEqual(units({ lang: 'th', text: 'ภาษา' })?.map(unit => unit.tone), ['mid', 'rising']);
  assert.deepEqual(units({ lang: 'th', text: 'อย่า' })?.map(unit => unit.tone), ['low']);
  assert.deepEqual(units({ lang: 'th', text: 'อยู่' })?.map(unit => unit.tone), ['low']);
  assert.deepEqual(units({ lang: 'th', text: 'หมา' })?.map(unit => unit.tone), ['rising']);
  assert.deepEqual(units({ lang: 'th', text: 'หนี' })?.map(unit => unit.tone), ['rising']);
  assert.equal(units({ lang: 'th', text: 'กลุ่ม' }), undefined);
  assert.equal(units({ lang: 'vi', text: 'mã' })?.[0].voice, 'glottalized');
  assert.equal(units({ lang: 'vi', text: 'mạ' })?.[0].tone, 'nặng');
  assert.equal(units({ lang: 'vi', text: 'đẹp' })?.[0].voice, undefined);
  assert.equal(units({ lang: 'vi', text: 'hello' }), undefined);
  // Southern (Ho Chi Minh City) citation contours merge hỏi and ngã without Hanoi glottalization.
  const saigonHoi = vietnameseTones('hỏi', 'saigon')?.[0];
  const saigonNga = vietnameseTones('ngã', 'saigon')?.[0];
  assert.deepEqual(saigonHoi?.contour, saigonNga?.contour);
  assert.equal(saigonNga?.voice, undefined);
});

test('Spanish and Russian show stress from writing or a matched marked reading', () => {
  const stress = (input: PronunciationInput) => units(input)?.find(unit => unit.stress === 'primary')?.text;
  assert.equal(stress({ lang: 'es', text: 'camión' }), 'ó');
  assert.equal(stress({ lang: 'es', text: 'casa' }), 'a');
  assert.equal(stress({ lang: 'es', text: 'robot' }), 'o');
  assert.equal(stress({ lang: 'ru', text: 'вперёд' }), 'ё');
  assert.equal(stress({ lang: 'ru', text: 'молоко', reading: 'молоко́' }), 'о́');
  assert.equal(stress({ lang: 'ru', text: 'молоко', reading: 'по́ле' }), undefined);
  assert.equal(stress({ lang: 'ru', text: 'молоко' }), undefined);
});

test('shows Arabic vowel lengths and verified Korean sound changes independently of Latin letters', () => {
  assert.deepEqual(units({ lang: 'ar', text: 'كتاب', reading: 'كِتَاب' })?.filter(unit => unit.vowelLength)
    .map(unit => [unit.sound, unit.vowelLength]), [['i', 'short'], ['ā', 'long']]);
  assert.equal(units({ lang: 'ar', text: 'كتاب', romanization: 'kitāb' }), undefined);
  assert.equal(units({ lang: 'ko', text: '국물' })?.map(unit => unit.text).join(''), '궁물');
  assert.equal(units({ lang: 'ko', text: '학년' })?.map(unit => unit.text).join(''), '항년');
  assert.equal(units({ lang: 'ko', text: '박물관' })?.map(unit => unit.text).join(''), '방물관');
  assert.equal(units({ lang: 'ko', text: '한라산' })?.map(unit => unit.text).join(''), '할라산');
  assert.equal(units({ lang: 'ko', text: '먹는' })?.map(unit => unit.text).join(''), '멍는');
  assert.equal(units({ lang: 'ko', text: '입학' })?.map(unit => unit.text).join(''), '이팍');
  assert.equal(units({ lang: 'ko', text: '닫히다' })?.map(unit => unit.text).join(''), '다치다');
  assert.equal(units({ lang: 'ko', text: '없어요' }), undefined);
  assert.equal(units({ lang: 'ko', text: '없는' }), undefined);
});

test('never concatenates lexical tones into sentence intonation', () => {
  assert.equal(hasPronunciationGuide('ja-JP'), true);
  assert.equal(hasPronunciationGuide('zh-Hant'), true);
  assert.equal(hasPronunciationGuide('el'), false);
  assert.equal(pronunciationGuide({ lang: 'zh', text: '你好', romanization: 'nǐhǎo', scope: 'sentence' }), undefined);
});

test('pitch and tone controls belong to the guide languages that draw a contour', () => {
  for (const language of ['ja-JP', 'zh-Hant', 'yue', 'th', 'vi']) {
    assert.ok(hasPitchOrToneGuide(language));
    assert.ok(hasPronunciationGuide(language));
  }
  for (const language of ['en', 'es', 'ru', 'ar', 'ko']) {
    assert.equal(hasPitchOrToneGuide(language), false);
    assert.ok(hasPronunciationGuide(language));
  }
});
