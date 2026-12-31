import assert from 'node:assert/strict';
import test from 'node:test';
import type { DialogueEntry } from '../types/reader';
import { lineWords } from './comicLine';

/**
 * Records what `lineWords()` returns today for Thai, Arabic and Japanese, so that
 * counting words as vocabulary waits until the surface forms are known to be stable.
 * This probe only observes behaviour; it does not improve segmentation.
 */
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

test('Thai (AI spacing matched) words come from spaced_kana split on spaces', () => {
  const thai = line('th', 'หนาวใช่ไหม กลับบ้านกันเถอะ!', 'หนาว ใช่ไหม กลับบ้าน กันเถอะ!');
  const words = recorded(thai);
  console.log('Thai (spaced_kana):', JSON.stringify(words, null, 2));
  assert.deepEqual(words, [
    { surface: 'หนาว', kana: 'หนาว', isPunctuation: false, spaceAfter: false },
    { surface: 'ใช่ไหม', kana: 'ใช่ไหม', isPunctuation: false, spaceAfter: true },
    { surface: 'กลับบ้าน', kana: 'กลับบ้าน', isPunctuation: false, spaceAfter: false },
    { surface: 'กันเถอะ', kana: 'กันเถอะ', isPunctuation: false, spaceAfter: false },
    { surface: '!', kana: '!', isPunctuation: true, spaceAfter: false },
  ]);
});

test('Arabic words are a plain whitespace split with punctuation split off', () => {
  const arabic = line('ar', 'أين قبعتي؟');
  const words = recorded(arabic);
  console.log('Arabic (whitespace):', JSON.stringify(words, null, 2));
  assert.deepEqual(words, [
    { surface: 'أين', kana: 'أين', isPunctuation: false, spaceAfter: true },
    { surface: 'قبعتي', kana: 'قبعتي', isPunctuation: false, spaceAfter: false },
    { surface: '؟', kana: '؟', isPunctuation: true, spaceAfter: false },
  ]);
});

test('Japanese words come from resolveDialogueTokens', () => {
  const japanese = line('ja', '猫です。', 'ねこ です。');
  const words = recorded(japanese);
  console.log('Japanese (resolveDialogueTokens):', JSON.stringify(words, null, 2));
  assert.deepEqual(words, [
    { surface: 'ねこ', kana: 'ねこ', isPunctuation: false, spaceAfter: true },
    { surface: 'です。', kana: 'です。', isPunctuation: false, spaceAfter: false },
  ]);
});

test('Thai without usable AI spacing falls back to Intl.Segmenter and still covers the text', () => {
  const thai = line('th', 'ฉันหิว', 'ฉันหิว');
  const words = recorded(thai);
  console.log('Thai (Intl.Segmenter):', JSON.stringify(words, null, 2));
  // ICU data can differ between Node builds, so assert the invariant, not the segments.
  assert.ok(words.length > 0);
  assert.ok(words.every((word) => word.surface.length > 0 && word.kana.length > 0));
  const joined = words
    .filter((word) => !word.isPunctuation)
    .map((word) => word.kana)
    .join('');
  assert.equal(joined, thai.original_jp.replace(/\s+/g, ''));
});
