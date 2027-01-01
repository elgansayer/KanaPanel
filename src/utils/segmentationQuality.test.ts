import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import type { ChapterData, DialogueEntry } from '../types/reader';
import { lineSyncTokens, lineWords, shownLine } from './comicLine';

const line = (lang: string, text: string, spaced = text): DialogueEntry => ({
  speaker_id: 'Girl',
  lang,
  original_jp: text,
  spaced_kana: spaced,
});

type RecordedWord = {
  surface: string;
  kana: string;
  isPunctuation: boolean;
  spaceAfter: boolean;
};

/** The fields this probe records, without romaji (Arabic and Thai have none without AI input). */
const recorded = (entry: DialogueEntry): RecordedWord[] =>
  lineWords(entry).map((word) => ({
    surface: word.surface,
    kana: word.kana,
    isPunctuation: Boolean(word.isPunctuation),
    spaceAfter: word.spaceAfter,
  }));

test('Thai dictionary boundaries split OCR phrases without affecting printed spaces', () => {
  const thai = line('th', 'หนาวใช่ไหม กลับบ้านกันเถอะ!', 'หนาว ใช่ไหม กลับบ้าน กันเถอะ!');
  const words = recorded(thai);
  assert.deepEqual(words, [
    { surface: 'หนาว', kana: 'หนาว', isPunctuation: false, spaceAfter: false },
    { surface: 'ใช่', kana: 'ใช่', isPunctuation: false, spaceAfter: false },
    { surface: 'ไหม', kana: 'ไหม', isPunctuation: false, spaceAfter: true },
    { surface: 'กลับ', kana: 'กลับ', isPunctuation: false, spaceAfter: false },
    { surface: 'บ้าน', kana: 'บ้าน', isPunctuation: false, spaceAfter: false },
    { surface: 'กัน', kana: 'กัน', isPunctuation: false, spaceAfter: false },
    { surface: 'เถอะ', kana: 'เถอะ', isPunctuation: false, spaceAfter: false },
    { surface: '!', kana: '!', isPunctuation: true, spaceAfter: false },
  ]);
});

test('Arabic keeps attached clitics with their printed words and separates punctuation', () => {
  const arabic = line('ar', 'أين قبعتي؟');
  const words = recorded(arabic);
  assert.deepEqual(words, [
    { surface: 'أين', kana: 'أين', isPunctuation: false, spaceAfter: true },
    { surface: 'قبعتي', kana: 'قبعتي', isPunctuation: false, spaceAfter: false },
    { surface: '؟', kana: '؟', isPunctuation: true, spaceAfter: false },
  ]);
});

test('Japanese punctuation is kept out of the word it touches', () => {
  const japanese = line('ja', '猫です。', 'ねこ です。');
  const words = recorded(japanese);
  assert.deepEqual(words, [
    { surface: 'ねこ', kana: 'ねこ', isPunctuation: false, spaceAfter: true },
    { surface: 'です', kana: 'です', isPunctuation: false, spaceAfter: false },
    { surface: '。', kana: '。', isPunctuation: true, spaceAfter: false },
  ]);
});

test('Thai without usable AI spacing falls back to Intl.Segmenter and still covers the text', () => {
  const thai = line('th', 'ฉันหิว', 'ฉันหิว');
  const words = recorded(thai);
  // ICU data can differ between Node builds, so assert the invariant, not the segments.
  assert.ok(words.length > 0);
  assert.ok(words.every((word) => word.surface.length > 0 && word.kana.length > 0));
  const joined = words
    .filter((word) => !word.isPunctuation)
    .map((word) => word.kana)
    .join('');
  assert.equal(joined, thai.original_jp.replace(/\s+/g, ''));
});

const galleryCases = [
  ['ja', 'いっしょに帰ろう！', ['いっしょに', '帰ろう']],
  ['zh-hans', '我们一起回家吧！', ['我们', '一起', '回家', '吧']],
  ['th', 'กลับบ้านด้วยกันนะ!', ['กลับ', 'บ้าน', 'ด้วยกัน', 'นะ']],
  ['ko', '같이 집에 가자!', ['같이', '집에', '가자']],
  ['ar', 'لنذهب إلى البيت معًا!', ['لنذهب', 'إلى', 'البيت', 'معًا']],
] as const;

for (const [language, printed, expected] of galleryCases) {
  test(`Rainy Day Cat gallery words, pronunciation and speech targets agree in ${language}`, () => {
    const path = new URL(`../../public/gallery/free-rainy-day-cat-${language}/chapter.json`, import.meta.url);
    const chapter = JSON.parse(readFileSync(path, 'utf8')) as ChapterData;
    const entry = chapter.panels.flatMap(({ dialogues }) => dialogues).find(({ original_jp }) => original_jp === printed);
    assert.ok(entry, `missing gallery speech bubble in ${language}`);
    const settings = { letters: 'own', showOriginalJp: true } as const;
    const words = shownLine(entry, settings).words;
    assert.equal(words.map(({ text, spaceAfter }) => text + (spaceAfter ? ' ' : '')).join(''), printed);
    assert.deepEqual(words.filter(({ isPunctuation }) => !isPunctuation).map(({ text }) => text), expected);
    assert.ok(words.every(({ isPunctuation, word }) => isPunctuation || word?.romaji));
    assert.equal(lineSyncTokens(entry, settings).length, words.length);
  });
}
