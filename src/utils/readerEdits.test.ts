import test from 'node:test';
import assert from 'node:assert/strict';
import type { ChapterData, DialogueEntry, PanelData } from '../types/reader';
import { repairPanels } from './chapterShape';
import { lineLanguage, lineToSave, lineWords, lineText, shownLine } from './comicLine';
import { isNewerChapter, normalizeChapterData } from './ordering';
import { makeIslandItemId } from './readerState';
import { textDirection } from './languages';
import {
  addDialogueLine,
  editDialogueLine,
  editDialogueWordBoundaries,
  mergeChapterReaderEdits,
  moveDialogueLine,
} from './readerEdits';

const japanese: DialogueEntry = {
  speaker_id: 'Girl',
  original_jp: '猫です。',
  spaced_kana: 'ねこ です。',
  romaji: 'neko desu',
  pronunciation: 'neko desɯ',
  translation_en: 'It is a cat.',
  translations: { th: 'แมว' },
  tokens: [
    { surface: '猫', kana: 'ねこ', romaji: 'neko', gloss: 'cat' },
    { surface: 'です', kana: 'です', romaji: 'desu', gloss: '' },
    { surface: '。', kana: '。', romaji: '', gloss: '' },
  ],
  bbox: [80, 620, 920, 790],
};

const thai: DialogueEntry = {
  speaker_id: 'A',
  lang: 'th',
  original_jp: 'ฝนตก',
  spaced_kana: 'ฝน ตก',
  romaji: 'fon tok',
  translation_en: 'It rains.',
  bbox: [100, 120, 800, 700],
};

const arabic: DialogueEntry = {
  speaker_id: 'B',
  lang: 'ar',
  original_jp: 'أين قبعتي؟',
  spaced_kana: 'أين قبعتي؟',
  romaji: 'ayna qubbaʿatī?',
  translation_en: 'Where is my hat?',
  bbox: [120, 200, 840, 800],
};

function chapter(panels: PanelData[] = [{ panel_id: 'p1', image_url: '/p1.webp', dialogues: [japanese] }]): ChapterData {
  return {
    chapter_id: 'chapter_0001',
    chapter_number: 1,
    title: 'Chapter 1',
    title_kana: 'Chapter 1',
    updated_at: 1000,
    panels,
  };
}

const large = (line: DialogueEntry) => shownLine(line, { letters: 'own', showOriginalJp: false });
const shown = (line: DialogueEntry) =>
  large(line).words.map((word) => word.text + (word.spaceAfter ? ' ' : '')).join('');

test('editing a line sets the new text, drops stale derived fields and keeps its language, box and speaker', () => {
  const before = chapter();
  const oldId = makeIslandItemId('sentence', lineToSave(japanese), lineLanguage(japanese));
  const { chapter: after, orphanedItemId } = editDialogueLine(before, 0, 0, '犬です。', {
    spacedKana: 'いぬ です。',
    now: 2000,
  });
  const line = after.panels[0].dialogues[0];
  assert.equal(after.updated_at, 2000);
  assert.equal(line.original_jp, '犬です。');
  assert.equal(line.spaced_kana, 'いぬ です。');
  assert.equal(line.reader_edited, true);
  assert.equal(line.ocr_original_jp, '猫です。');
  assert.equal(line.ocr_spaced_kana, 'ねこ です。');
  assert.equal(line.romaji, undefined);
  assert.equal(line.pronunciation, undefined);
  assert.equal(line.tokens, undefined);
  assert.equal(line.translation_en, undefined);
  assert.equal(line.translations, undefined);
  assert.equal(line.speaker_id, 'Girl');
  assert.deepEqual(line.bbox, japanese.bbox);
  assert.equal(lineLanguage(line), 'ja');
  assert.equal(orphanedItemId, oldId);
  assert.notEqual(makeIslandItemId('sentence', lineToSave(line), lineLanguage(line)), oldId);
});

test('a second edit keeps the first OCR baseline and a saved study item is never rewritten', () => {
  const first = editDialogueLine(chapter(), 0, 0, '犬です。', { spacedKana: 'いぬ です。', now: 2000 }).chapter;
  const second = editDialogueLine(first, 0, 0, '鳥です。', { spacedKana: 'とり です。', now: 2500 });
  const line = second.chapter.panels[0].dialogues[0];
  assert.equal(line.original_jp, '鳥です。');
  assert.equal(line.ocr_original_jp, '猫です。');
  assert.equal(line.ocr_spaced_kana, 'ねこ です。');
  assert.equal(chapter().panels[0].dialogues[0].original_jp, '猫です。');
  assert.equal(second.orphanedItemId, makeIslandItemId('sentence', 'いぬ です。', 'ja'));
});

test('vertical Japanese, Thai and Arabic edits still show and split into words with their direction', () => {
  const vertical: ChapterData = chapter([
    { panel_id: 'p1', image_url: '/p1.webp', dialogues: [{ ...japanese, bbox: [30, 640, 970, 760] }] },
  ]);
  const editedJapanese = editDialogueLine(vertical, 0, 0, '雨です。', { spacedKana: 'あめ です。' }).chapter;
  const jaLine = editedJapanese.panels[0].dialogues[0];
  assert.deepEqual(jaLine.bbox, [30, 640, 970, 760]);
  assert.ok(jaLine.bbox![2] - jaLine.bbox![0] > jaLine.bbox![3] - jaLine.bbox![1]);
  assert.equal(lineText(jaLine, { showOriginalJp: false }), 'あめ です。');
  assert.ok(lineWords(jaLine).length > 0);
  assert.ok(large(jaLine).words.length > 0);

  const mixed = chapter([{ panel_id: 'p1', image_url: '/p1.webp', dialogues: [thai, arabic] }]);
  const editedThai = editDialogueLine(mixed, 0, 0, 'ฝนตกหนัก', { spacedKana: 'ฝน ตก หนัก' }).chapter.panels[0].dialogues[0];
  assert.equal(lineLanguage(editedThai), 'th');
  assert.equal(textDirection(lineLanguage(editedThai)), 'ltr');
  assert.equal(shown(editedThai), 'ฝนตกหนัก');
  assert.ok(lineWords(editedThai).length > 0);

  const editedArabic = editDialogueLine(mixed, 0, 1, 'أين كتابي؟').chapter.panels[0].dialogues[1];
  assert.equal(lineLanguage(editedArabic), 'ar');
  assert.equal(textDirection(lineLanguage(editedArabic)), 'rtl');
  assert.equal(shown(editedArabic), 'أين كتابي؟');
  assert.deepEqual(lineWords(editedArabic).filter((word) => !word.isPunctuation).map((word) => word.surface), ['أين', 'كتابي']);
});

test('a chapter without edit fields round-trips unchanged through repairPanels and normalizeChapterData', () => {
  const original = chapter();
  const repaired = repairPanels(original.panels, original.chapter_id);
  assert.deepEqual(repaired, original.panels);
  const normalized = normalizeChapterData(original);
  assert.deepEqual(normalized, original);
  assert.deepEqual(normalized.panels[0].dialogues[0], japanese);
  assert.equal('reader_edited' in normalized.panels[0].dialogues[0], false);
});

test('a damaged edit field is dropped without throwing and valid edit fields survive repair', () => {
  const damaged = {
    panel_id: 'p1',
    image_url: '/p1.webp',
    dialogues: [{ ...japanese, reader_edited: 'yes', ocr_original_jp: 12, edit_conflict: null }],
  };
  const repaired = repairPanels([damaged], 'chapter_0001');
  const line = repaired[0].dialogues[0];
  assert.equal(line.original_jp, '猫です。');
  assert.equal(line.reader_edited, undefined);
  assert.equal(line.ocr_original_jp, undefined);
  assert.equal(line.edit_conflict, undefined);

  const valid = editDialogueLine(chapter(), 0, 0, '犬です。', { spacedKana: 'いぬ です。' }).chapter;
  assert.deepEqual(repairPanels(valid.panels, valid.chapter_id), valid.panels);
  assert.deepEqual(repairPanels(valid.panels, valid.chapter_id)[0].dialogues[0], valid.panels[0].dialogues[0]);
});

test('adding a missing region normalizes its box and inserts it at the chosen reading-order index', () => {
  const before = chapter([
    { panel_id: 'p1', image_url: '/p1.webp', dialogues: [japanese, { ...arabic, speaker_id: 'C' }] },
  ]);
  const { chapter: after, line } = addDialogueLine(before, 0, {
    originalJp: 'مرحبا',
    lang: 'ar',
    speakerId: 'D',
    bbox: [300, 700, 500, 200],
    index: 1,
    now: 3000,
  });
  assert.ok(line);
  assert.deepEqual(after.panels[0].dialogues.map((entry) => entry.original_jp), ['猫です。', 'مرحبا', 'أين قبعتي؟']);
  assert.equal(line!.reader_edited, true);
  assert.equal(line!.reader_added, true);
  assert.deepEqual(line!.bbox, [300, 200, 500, 700]);
  assert.equal(line!.lang, 'ar');
  assert.equal(after.updated_at, 3000);
});

test('a line can move earlier and later in reading order without losing its edit', () => {
  const before = chapter([
    { panel_id: 'p1', image_url: '/p1.webp', dialogues: [japanese, thai, arabic] },
  ]);
  const moved = moveDialogueLine(before, 0, 2, 0, 4000);
  assert.deepEqual(moved.panels[0].dialogues.map((entry) => entry.original_jp), ['أين قبعتي؟', '猫です。', 'ฝนตก']);
  assert.equal(moved.updated_at, 4000);
  assert.equal(moveDialogueLine(before, 0, 0, 0).updated_at, 1000);
});

test('a later OCR run keeps a matching edit silently and reads untouched lines again', () => {
  const existing = editDialogueLine(
    chapter([
      { panel_id: 'p1', image_url: '/p1.webp', dialogues: [japanese, thai] },
    ]),
    0,
    0,
    '犬です。',
    { spacedKana: 'いぬ です。', now: 2000 }
  ).chapter;
  const fresh: ChapterData = {
    ...chapter([
      {
        panel_id: 'p1',
        image_url: '/p1.webp',
        dialogues: [
          { ...japanese, translation_en: 'fresh OCR' },
          { ...thai, original_jp: 'ฝนไม่ตก', spaced_kana: 'ฝน ไม่ ตก', translation_en: 'It does not rain.' },
        ],
      },
    ]),
    updated_at: 5000,
  };
  const { chapter: merged, conflicts } = mergeChapterReaderEdits(fresh, existing, 6000);
  assert.equal(conflicts, 0);
  const lines = merged.panels[0].dialogues;
  assert.equal(lines[0].original_jp, '犬です。');
  assert.equal(lines[0].edit_conflict, undefined);
  assert.equal(lines[0].conflict_original_jp, undefined);
  assert.equal(lines[1].original_jp, 'ฝนไม่ตก');
  assert.equal(lines[1].translation_en, 'It does not rain.');
  assert.equal(merged.updated_at, 6000);
});

test('a later OCR run that reads an edited line differently keeps the edit and flags a conflict', () => {
  const existing = editDialogueLine(
    chapter([{ panel_id: 'p1', image_url: '/p1.webp', dialogues: [japanese, thai] }]),
    0,
    0,
    '犬です。',
    { spacedKana: 'いぬ です。', now: 2000 }
  ).chapter;
  const fresh: ChapterData = {
    ...chapter([
      {
        panel_id: 'p1',
        image_url: '/p1.webp',
        dialogues: [
          { ...japanese, original_jp: '鳥です。', spaced_kana: 'とり です。' },
          { ...thai, original_jp: 'ฝนไม่ตก', spaced_kana: 'ฝน ไม่ ตก' },
        ],
      },
    ]),
    updated_at: 5000,
  };
  const { chapter: merged, conflicts } = mergeChapterReaderEdits(fresh, existing, 6000);
  assert.equal(conflicts, 1);
  const line = merged.panels[0].dialogues[0];
  assert.equal(line.original_jp, '犬です。');
  assert.equal(line.spaced_kana, 'いぬ です。');
  assert.equal(line.ocr_original_jp, '猫です。');
  assert.equal(line.reader_edited, true);
  assert.equal(line.edit_conflict, true);
  assert.equal(line.conflict_original_jp, '鳥です。');
  assert.equal(line.conflict_spaced_kana, 'とり です。');
  assert.equal(merged.panels[0].dialogues[1].original_jp, 'ฝนไม่ตก');
});

test('reader-added bubbles survive a later OCR run', () => {
  const existing = addDialogueLine(
    chapter([{ panel_id: 'p1', image_url: '/p1.webp', dialogues: [japanese] }]),
    0,
    { originalJp: 'مرحبا', lang: 'ar', bbox: [200, 200, 400, 600], index: 0, now: 2000 }
  ).chapter;
  const fresh = chapter([{ panel_id: 'p1', image_url: '/p1.webp', dialogues: [{ ...japanese, translation_en: 'new' }] }]);
  const { chapter: merged, conflicts } = mergeChapterReaderEdits(fresh, existing, 3000);
  assert.equal(conflicts, 0);
  assert.deepEqual(merged.panels[0].dialogues.map((line) => line.original_jp), ['مرحبا', '猫です。']);
  assert.equal(merged.panels[0].dialogues[0].reader_added, true);
  assert.equal(merged.panels[0].dialogues[1].translation_en, 'new');
});

test('a re-split that moves a page into panels carries edited lines to the panel that now holds them', () => {
  const existing: ChapterData = {
    ...chapter([
      {
        panel_id: 'page_1',
        image_url: '/page_1.webp',
        page_number: 1,
        panel_bbox: [0, 0, 1000, 1000],
        dialogues: [
          { ...japanese, original_jp: '犬です。', spaced_kana: 'いぬ です。', reader_edited: true, ocr_original_jp: '猫です。', ocr_spaced_kana: 'ねこ です。', bbox: [50, 700, 300, 950] },
        ],
      },
    ]),
    updated_at: 2000,
  };
  const fresh: ChapterData = {
    ...chapter([
      {
        panel_id: 'page_1_p1',
        image_url: '/page_1_p1.webp',
        page_number: 1,
        panel_index: 1,
        is_panel_cut: true,
        panel_bbox: [0, 500, 500, 1000],
        dialogues: [{ ...japanese, original_jp: '猫です。', spaced_kana: 'ねこ です。', bbox: [100, 400, 600, 900] }],
      },
      {
        panel_id: 'page_1_p2',
        image_url: '/page_1_p2.webp',
        page_number: 1,
        panel_index: 2,
        is_panel_cut: true,
        panel_bbox: [500, 500, 1000, 1000],
        dialogues: [{ ...thai, bbox: [100, 200, 600, 800] }],
      },
    ]),
    updated_at: 5000,
  };
  const { chapter: merged, conflicts } = mergeChapterReaderEdits(fresh, existing, 6000);
  assert.equal(conflicts, 0);
  assert.equal(merged.panels[0].dialogues[0].original_jp, '犬です。');
  assert.deepEqual(merged.panels[0].dialogues[0].bbox, [100, 400, 600, 900]);
  assert.equal(merged.panels[1].dialogues[0].original_jp, 'ฝนตก');
});

test('word corrections survive serialized chapter loading and can be reset without changing translations', () => {
  const before = chapter();
  const joined = editDialogueWordBoundaries(before, 0, 0, [], 2000);
  const reopened = normalizeChapterData(JSON.parse(JSON.stringify(joined)));
  const line = reopened.panels[0].dialogues[0];
  assert.deepEqual(line.word_boundaries, []);
  assert.equal(line.translation_en, japanese.translation_en);
  assert.equal(line.pronunciation, japanese.pronunciation);
  assert.equal(shown(line), 'ねこです。');
  assert.equal(isNewerChapter(reopened, before), true);
  const reset = editDialogueWordBoundaries(reopened, 0, 0, undefined, 3000);
  assert.equal(reset.panels[0].dialogues[0].word_boundaries, undefined);
  assert.equal(isNewerChapter(reset, reopened), true);
  assert.equal(shown(reset.panels[0].dialogues[0]), 'ねこ です。');
});

test('a fresh OCR reading keeps user cuts only if the printed text still matches', () => {
  const before = chapter();
  const joined = editDialogueWordBoundaries(before, 0, 0, [], 2000);
  const fresh = chapter([{ panel_id: 'p1', image_url: '/p1.webp', dialogues: [{ ...japanese, romaji: 'neko desu.', translation_en: 'A cat.' }] }]);
  const sameText = mergeChapterReaderEdits(fresh, joined, 3000);
  assert.deepEqual(sameText.chapter.panels[0].dialogues[0].word_boundaries, []);
  assert.equal(sameText.chapter.panels[0].dialogues[0].translation_en, 'A cat.');
  const changed = chapter([{ panel_id: 'p1', image_url: '/p1.webp', dialogues: [{ ...japanese, original_jp: '犬です。' }] }]);
  const differentText = mergeChapterReaderEdits(changed, joined, 3000);
  assert.equal(differentText.chapter.panels[0].dialogues[0].word_boundaries, undefined);
  assert.equal(differentText.chapter.panels[0].dialogues[0].original_jp, '犬です。');
  assert.equal(differentText.conflicts, 0);
});
