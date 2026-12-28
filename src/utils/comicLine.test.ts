import assert from 'node:assert/strict';
import test from 'node:test';
import type { DialogueEntry } from '../types/reader';
import {
  linePronunciation,
  lineText,
  lineTranslation,
  lineWords,
  mainLanguage,
  needsTranslation,
  shownTranslation,
  showsKanji,
  withTranslation,
} from './comicLine';

const line = (lang: string | undefined, text: string, spaced = text, more: Partial<DialogueEntry> = {}): DialogueEntry => ({
  speaker_id: 'Girl', lang, original_jp: text, spaced_kana: spaced, ...more,
});
/** Puts the words together the way they are shown. */
const shown = (entry: DialogueEntry) => lineWords(entry).map((w) => w.kana + (w.spaceAfter ? ' ' : '')).join('');
const tappable = (entry: DialogueEntry) => lineWords(entry).filter((w) => !w.isPunctuation).map((w) => w.kana);

test('a line without a language is Japanese, as in every comic saved before 1.3.0', () => {
  const old = line(undefined, '猫です。', 'ねこ です。');
  assert.equal(shown(old), 'ねこ です。');
  assert.equal(linePronunciation(old), 'neko desu.');
  assert.ok(showsKanji(old, { showOriginalJp: true }));
  assert.equal(lineText(old, { showOriginalJp: true }), '猫です。');
});

test('until a line is translated for the reader, its English translation is shown', () => {
  const old = line(undefined, '猫', 'ねこ', { translation_en: 'Cat' });
  assert.deepEqual(shownTranslation(old, 'fr'), { text: 'Cat', lang: 'en' });
  assert.ok(needsTranslation(old, 'fr'));
  assert.deepEqual(shownTranslation(withTranslation(old, 'fr', 'Chat'), 'fr'), { text: 'Chat', lang: 'fr' });
  assert.equal(shownTranslation(old, 'ja'), null);
  assert.equal(shownTranslation(line('en', 'Cat', 'Cat', { translation_en: 'Cat' }), 'fr'), null);
  assert.equal(needsTranslation(withTranslation(old, 'zh-Hans', '猫咪'), 'zh-Hant'), false, 'the other Chinese script will do');
});

test('Thai has tappable words but no spaces that the comic does not have', () => {
  const thai = line('th', 'หนาวใช่ไหม กลับบ้านกันเถอะ!', 'หนาว ใช่ไหม กลับบ้าน กันเถอะ!');
  assert.deepEqual(tappable(thai), ['หนาว', 'ใช่ไหม', 'กลับบ้าน', 'กันเถอะ']);
  assert.equal(shown(thai), 'หนาวใช่ไหม กลับบ้านกันเถอะ!');
});

test('Thai words are found on the device when the AI did not mark them, or changed the text', () => {
  for (const spaced of ['ฉันหิว', 'ฉัน หิวข้าว']) {
    const thai = line('th', 'ฉันหิว', spaced);
    assert.deepEqual(tappable(thai), ['ฉัน', 'หิว']);
    assert.equal(shown(thai), 'ฉันหิว');
  }
});

test('Bangla, Arabic and English keep their own spaces and punctuation', () => {
  for (const [lang, text, words] of [
    ['bn', 'আরে, বৃষ্টি পড়ছে।', ['আরে', 'বৃষ্টি', 'পড়ছে']],
    ['ar', 'أين قبعتي؟', ['أين', 'قبعتي']],
    ['en', '“Wait… don’t go!”', ['Wait', 'don’t', 'go']],
  ] as const) {
    assert.deepEqual(tappable(line(lang, text)), words);
    assert.equal(shown(line(lang, text)), text);
  }
});

test('only Japanese has a kanji view', () => {
  assert.equal(showsKanji(line('zh-Hans', '下雨了。'), { showOriginalJp: true }), false);
  assert.equal(lineText(line('zh-Hans', '下雨了。', '下雨 了。'), { showOriginalJp: false }), '下雨了。');
});

test('no pronunciation is made up for other languages', () => {
  assert.equal(linePronunciation(line('th', 'ฝน')), '');
  assert.equal(linePronunciation(line('th', 'ฝน', 'ฝน', { romaji: 'fon' })), 'fon');
});

test('a translation belongs to the language of its reader', () => {
  const japanese = line(undefined, '猫', 'ねこ', { translation_en: 'cat' });
  assert.equal(lineTranslation(japanese, 'en'), 'cat');
  assert.equal(lineTranslation(japanese, 'th'), '', 'English must not be shown as Thai');
  assert.ok(needsTranslation(japanese, 'th'));
  const both = withTranslation(japanese, 'th', 'แมว');
  assert.equal(lineTranslation(both, 'th'), 'แมว');
  assert.equal(lineTranslation(both, 'en'), 'cat');
  assert.ok(!needsTranslation(both, 'th'));
});

test('a reader needs no translation of a comic in their own language', () => {
  assert.ok(!needsTranslation(line('th', 'ฝน'), 'th'));
});

test('a comic has the language of most of its lines', () => {
  assert.equal(mainLanguage([{ dialogues: [{ lang: 'th' }, {}] }, { dialogues: [{ lang: 'th' }] }]), 'th');
  assert.equal(mainLanguage([{ dialogues: [{}] }]), 'ja');
  assert.equal(mainLanguage([{ dialogues: [] }]), null);
});
