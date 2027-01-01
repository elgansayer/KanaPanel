import assert from 'node:assert/strict';
import test from 'node:test';
import type { ChapterData, DialogueEntry, PanelData, ReaderSettings } from '../types/reader';
import { searchTranscriptLines, transcriptKey, transcriptLines } from './chapterTranscript';

const line = (lang: string | undefined, text: string, spaced = text, more: Partial<DialogueEntry> = {}): DialogueEntry => ({
  speaker_id: 'Girl', lang, original_jp: text, spaced_kana: spaced, ...more,
});

const panel = (panel_id: string, dialogues: DialogueEntry[]): PanelData => ({
  panel_id,
  image_url: `${panel_id}.png`,
  dialogues,
});

const chapter: ChapterData = {
  chapter_id: 'chapter-1',
  chapter_number: 1,
  title: 'Test chapter',
  panels: [
    panel('p1', [
      line(undefined, '猫です。', 'ねこ です。', { translation_en: 'Cat' }),
      line('th', 'หนาวใช่ไหม กลับบ้านกันเถอะ!'),
    ]),
    panel('p2', [
      line('ar', 'مرحبا بالعالم', 'مرحبا بالعالم', { translation_en: 'Greeting' }),
    ]),
  ],
};

const settings = (more: Partial<Pick<ReaderSettings, 'showOriginalJp' | 'showTranslation' | 'readerLanguage'>> = {}) => ({
  showOriginalJp: false,
  showTranslation: false,
  readerLanguage: 'en',
  ...more,
});

test('transcriptLines flattens panels with one-based panel and zero-based line numbers', () => {
  const lines = transcriptLines(chapter);
  assert.equal(lines.length, 3);
  assert.deepEqual(lines.map((entry) => [entry.panel.panel_id, entry.panelNumber, entry.lineNumber]), [
    ['p1', 1, 0],
    ['p1', 1, 1],
    ['p2', 2, 0],
  ]);
});

test('a Japanese line matches its kana when showOriginalJp is false and its kanji when true', () => {
  const lines = transcriptLines(chapter);
  const kana = searchTranscriptLines(lines, 'ねこ', settings({ showOriginalJp: false }));
  assert.equal(kana.length, 1);
  assert.equal(kana[0].panelNumber, 1);
  assert.equal(kana[0].lineNumber, 0);
  assert.equal(kana[0].line.original_jp, '猫です。');

  const kanji = searchTranscriptLines(lines, '猫', settings({ showOriginalJp: true }));
  assert.equal(kanji.length, 1);
  assert.equal(kanji[0].panelNumber, 1);
  assert.equal(kanji[0].lineNumber, 0);
});

test('Thai and Arabic lines match their own text without Japanese-specific settings', () => {
  const lines = transcriptLines(chapter);
  const thai = searchTranscriptLines(lines, 'กลับบ้าน', settings());
  assert.equal(thai.length, 1);
  assert.equal(thai[0].panelNumber, 1);
  assert.equal(thai[0].lineNumber, 1);

  const arabic = searchTranscriptLines(lines, 'بالعالم', settings());
  assert.equal(arabic.length, 1);
  assert.equal(arabic[0].panelNumber, 2);
  assert.equal(arabic[0].lineNumber, 0);
});

test('a line with no translation does not throw or match a translation-only word', () => {
  const lines = transcriptLines(chapter);
  assert.doesNotThrow(() => searchTranscriptLines(lines, 'translationword', settings({ showTranslation: true })));
  assert.deepEqual(searchTranscriptLines(lines, 'translationword', settings({ showTranslation: true })), []);
});

test('a translation matches only when showTranslation is true, case-insensitively', () => {
  const lines = transcriptLines(chapter);
  assert.deepEqual(searchTranscriptLines(lines, 'greeting', settings({ showTranslation: false })), []);
  const shown = searchTranscriptLines(lines, 'GrEeTiNg', settings({ showTranslation: true }));
  assert.equal(shown.length, 1);
  assert.equal(shown[0].panelNumber, 2);
  assert.equal(shown[0].lineNumber, 0);
});

test('an empty or whitespace-only query returns every line', () => {
  const lines = transcriptLines(chapter);
  assert.equal(searchTranscriptLines(lines, '', settings()).length, 3);
  assert.equal(searchTranscriptLines(lines, '   \t\n ', settings()).length, 3);
});

test('case-insensitive matching uses toLocaleLowerCase on text in any case', () => {
  const upper = transcriptLines({
    ...chapter,
    panels: [panel('p3', [line('en', 'Rainy Day')])],
  });
  const found = searchTranscriptLines(upper, 'RAINY DAY', settings());
  assert.equal(found.length, 1);
  assert.equal(found[0].panel.panel_id, 'p3');
});

test('a revealed line translation matches even when showTranslation is off', () => {
  const lines = transcriptLines(chapter);
  assert.deepEqual(searchTranscriptLines(lines, 'greeting', settings({ showTranslation: false })), []);

  const revealed = searchTranscriptLines(
    lines,
    'greeting',
    settings({ showTranslation: false }),
    new Set([transcriptKey('p2', 0)])
  );
  assert.equal(revealed.length, 1);
  assert.equal(revealed[0].panel.panel_id, 'p2');
  assert.equal(revealed[0].lineNumber, 0);

  const otherLine = searchTranscriptLines(
    lines,
    'greeting',
    settings({ showTranslation: false }),
    new Set([transcriptKey('p1', 0)])
  );
  assert.deepEqual(otherLine, []);
});
