import assert from 'node:assert/strict';
import test from 'node:test';
import type { ChapterData, DialogueEntry, PanelData, ReaderSettings } from '../types/reader';
import { chapterWordCounts, searchTranscriptLines, transcriptKey, transcriptLines, transcriptMarks, transcriptText, wordCountsAreReliable } from './chapterTranscript';
import { addDialogueLine, editDialogueLine, mergeChapterReaderEdits } from './readerEdits';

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

const settings = (more: Partial<Pick<ReaderSettings, 'showOriginalJp' | 'showTranslation' | 'hideTranslationUntilTapped' | 'readerLanguage'>> = {}) => ({
  showOriginalJp: false,
  showTranslation: false,
  hideTranslationUntilTapped: false,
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

test('only revealed lines match in hide-until-tapped mode', () => {
  const lines = transcriptLines(chapter);
  const hidden = settings({ showTranslation: true, hideTranslationUntilTapped: true });
  const revealedKeys = new Set([transcriptKey('p2', 0)]);
  assert.deepEqual(searchTranscriptLines(lines, 'greeting', hidden), []);
  assert.deepEqual(searchTranscriptLines(lines, 'greeting', { ...hidden, showTranslation: false }, revealedKeys), []);

  const revealed = searchTranscriptLines(lines, 'greeting', hidden, revealedKeys);
  assert.equal(revealed.length, 1);
  assert.equal(revealed[0].panel.panel_id, 'p2');
  assert.equal(revealed[0].lineNumber, 0);

  const otherLine = searchTranscriptLines(
    lines,
    'greeting',
    hidden,
    new Set([transcriptKey('p1', 0)])
  );
  assert.deepEqual(otherLine, []);
});

test('a reader-edited line shows and searches its corrected text, not the old OCR text', () => {
  const edited = editDialogueLine(chapter, 0, 0, '犬です。', { now: 10 }).chapter;
  const lines = transcriptLines(edited);
  const entry = lines[0];
  assert.equal(entry.line.ocr_original_jp, '猫です。');
  assert.equal(transcriptText(entry.line, settings()), '犬です。');
  assert.deepEqual(transcriptMarks(entry.line), { edited: true, added: false, conflict: false });
  assert.equal(searchTranscriptLines(lines, '犬です。', settings({ showOriginalJp: true })).length, 1);
  assert.deepEqual(searchTranscriptLines(lines, '猫です。', settings({ showOriginalJp: true })), []);
  assert.deepEqual(searchTranscriptLines(lines, '猫です。', settings({ showOriginalJp: false })), []);
});

test('a reader-added bubble appears at its inserted index and matches its own text', () => {
  const added = addDialogueLine(chapter, 0, { originalJp: '鳥です。', index: 1, now: 10 }).chapter;
  const lines = transcriptLines(added);
  assert.equal(lines.length, 4);
  assert.equal(lines[1].panel.panel_id, 'p1');
  assert.equal(lines[1].lineNumber, 1);
  assert.equal(transcriptText(lines[1].line, settings()), '鳥です。');
  assert.deepEqual(transcriptMarks(lines[1].line), { edited: true, added: true, conflict: false });
  const found = searchTranscriptLines(lines, '鳥です。', settings({ showOriginalJp: true }));
  assert.equal(found.length, 1);
  assert.equal(found[0].panel.panel_id, 'p1');
  assert.equal(found[0].lineNumber, 1);
});

test('chapterWordCounts counts Japanese words as lineWords() gives them', () => {
  const lines = transcriptLines({
    ...chapter,
    panels: [panel('jp', [line(undefined, '猫です。', 'ねこ です。')])],
  });
  const counts = chapterWordCounts(lines);
  assert.equal(counts.length, 2);
  assert.deepEqual(counts.find((entry) => entry.word === 'ねこ'), {
    word: 'ねこ',
    language: 'ja',
    count: 1,
    lines: [lines[0]],
  });
  assert.deepEqual(counts.find((entry) => entry.word === 'です'), {
    word: 'です',
    language: 'ja',
    count: 1,
    lines: [lines[0]],
  });
});

test('chapterWordCounts counts Thai dictionary words and leaves out punctuation', () => {
  const lines = transcriptLines({
    ...chapter,
    panels: [panel('th', [line('th', 'หนาวใช่ไหม กลับบ้านกันเถอะ!', 'หนาว ใช่ไหม กลับบ้าน กันเถอะ!')])],
  });
  const counts = chapterWordCounts(lines);
  assert.deepEqual(counts.map((entry) => entry.word).sort(), ['กลับ', 'บ้าน', 'กัน', 'เถอะ', 'หนาว', 'ใช่', 'ไหม'].sort());
  assert.ok(counts.every((entry) => entry.count === 1 && entry.language === 'th'));
  assert.ok(!counts.some((entry) => entry.word === '!'));
});

test('chapterWordCounts counts Arabic words while wordCountsAreReliable reports Arabic as unreliable', () => {
  const lines = transcriptLines({
    ...chapter,
    panels: [panel('ar', [line('ar', 'أين قبعتي؟')])],
  });
  const counts = chapterWordCounts(lines);
  assert.deepEqual(counts.map((entry) => entry.word).sort(), ['أين', 'قبعتي'].sort());
  assert.ok(counts.every((entry) => entry.count === 1 && entry.language === 'ar'));
  assert.ok(!counts.some((entry) => entry.word === '؟'));
  assert.equal(wordCountsAreReliable('ar'), false);
  assert.equal(wordCountsAreReliable('th'), true);
  assert.equal(wordCountsAreReliable('ja'), true);
});

test('chapterWordCounts skips every punctuation token', () => {
  const lines = transcriptLines({
    ...chapter,
    panels: [
      panel('jp', [line('ja', '猫。', 'ねこ 。')]),
      panel('th', [line('th', 'หนาว!', 'หนาว !')]),
      panel('ar', [line('ar', 'أين؟')]),
    ],
  });
  const words = chapterWordCounts(lines).map((entry) => entry.word);
  assert.ok(words.includes('ねこ'));
  assert.ok(words.includes('หนาว'));
  assert.ok(words.includes('أين'));
  assert.ok(!words.some((word) => ['。', '!', '؟'].includes(word)));
});

test('chapterWordCounts returns nothing for an empty chapter', () => {
  assert.deepEqual(chapterWordCounts(transcriptLines({ ...chapter, panels: [] })), []);
  assert.deepEqual(chapterWordCounts([]), []);
});

test('chapterWordCounts puts the most frequent word first and keeps each line once', () => {
  const first = panel('p1', [line('ja', '猫', 'ねこ'), line('ja', '犬', 'いぬ')]);
  const second = panel('p2', [line('ja', '猫', 'ねこ')]);
  const lines = transcriptLines({ ...chapter, panels: [first, second] });
  const counts = chapterWordCounts(lines);
  assert.equal(counts[0].word, 'ねこ');
  assert.equal(counts[0].count, 2);
  assert.deepEqual(counts[0].lines.map((entry) => [entry.panel.panel_id, entry.lineNumber]), [['p1', 0], ['p2', 0]]);

  const repeated = transcriptLines({ ...chapter, panels: [panel('p3', [line('en', 'cat cat')])] });
  const repeatedCounts = chapterWordCounts(repeated);
  assert.equal(repeatedCounts.find((entry) => entry.word === 'cat')?.count, 2);
  assert.equal(repeatedCounts.find((entry) => entry.word === 'cat')?.lines.length, 1);
});

test('a conflicted line keeps and searches the reader text, not the newer OCR text', () => {
  const edited = editDialogueLine(chapter, 0, 0, '犬です。', { now: 10 }).chapter;
  const freshOcr: ChapterData = {
    ...chapter,
    panels: [
      panel('p1', [
        line(undefined, '鳥です。', 'とり です。', { translation_en: 'Bird' }),
        line('th', 'หนาวใช่ไหม กลับบ้านกันเถอะ!'),
      ]),
      chapter.panels[1],
    ],
  };
  const merged = mergeChapterReaderEdits(freshOcr, edited, 20).chapter;
  const lines = transcriptLines(merged);
  const target = lines[0];
  assert.equal(target.line.edit_conflict, true);
  assert.equal(target.line.conflict_original_jp, '鳥です。');
  assert.equal(transcriptText(target.line, settings()), '犬です。');
  assert.deepEqual(transcriptMarks(target.line), { edited: true, added: false, conflict: true });
  assert.equal(searchTranscriptLines(lines, '犬です。', settings({ showOriginalJp: true })).length, 1);
  assert.deepEqual(searchTranscriptLines(lines, '鳥です。', settings({ showOriginalJp: true })), []);
  assert.deepEqual(searchTranscriptLines(lines, '鳥です。', settings({ showOriginalJp: false })), []);
});
