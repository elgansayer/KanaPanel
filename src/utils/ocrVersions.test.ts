import test from 'node:test';
import assert from 'node:assert/strict';
import type { ChapterData, DialogueEntry, MangaBookmark, PanelData, ReadingProgress } from '../types/reader';
import { diffOcrVersions, rollbackOcrVersion } from './ocrVersions';
import { addDialogueLine, editDialogueLine } from './readerEdits';
import { lineLanguage, lineToSave } from './comicLine';
import { makeIslandItemId } from './readerState';

/**
 * Every fixture in this file is synthetic. No real two-pass capture exists in this checkout
 * (there is no `data/` directory and no `GEMINI_API_KEY`), so the counts asserted below are
 * checks of the comparison logic, not measurements of real OCR quality.
 */

const verticalJapanese: DialogueEntry = {
  speaker_id: 'Girl',
  lang: 'ja',
  original_jp: '猫です。',
  spaced_kana: 'ねこ です。',
  vertical: true,
  bbox: [80, 620, 920, 790],
};

const thai: DialogueEntry = {
  speaker_id: 'A',
  lang: 'th',
  original_jp: 'ฝนตก',
  spaced_kana: 'ฝน ตก',
  bbox: [100, 120, 800, 700],
};

const arabic: DialogueEntry = {
  speaker_id: 'B',
  lang: 'ar',
  original_jp: 'أين قبعتي؟',
  spaced_kana: 'أين قبعتي؟',
  bbox: [120, 200, 840, 800],
};

const japanese: DialogueEntry = {
  speaker_id: 'Girl',
  original_jp: '犬です。',
  spaced_kana: 'いぬ です。',
  bbox: [100, 500, 400, 800],
};

const secondJapanese: DialogueEntry = {
  speaker_id: 'Boy',
  original_jp: '元気？',
  spaced_kana: 'げんき？',
  bbox: [500, 500, 800, 800],
};

const panel = (panelId: string, dialogues: DialogueEntry[], extra: Partial<PanelData> = {}): PanelData => ({
  panel_id: panelId,
  image_url: `/${panelId}.webp`,
  dialogues,
  ...extra,
});

function chapter(panels: PanelData[]): ChapterData {
  return {
    chapter_id: 'chapter_0001',
    chapter_number: 1,
    title: 'Chapter 1',
    title_kana: 'Chapter 1',
    updated_at: 1000,
    panels,
  };
}

test('identical chapter reports zero changes, including vertical Japanese, Thai and Arabic lines', () => {
  const panels = [panel('p1', [verticalJapanese, thai, arabic])];
  const diff = diffOcrVersions(chapter(panels), chapter(structuredClone(panels)));
  assert.deepEqual(diff.summary, {
    textChanged: 0,
    boxMoved: 0,
    reordered: 0,
    added: 0,
    removed: 0,
    bookkeepingChanged: 0,
    linesAdded: 0,
    linesRemoved: 0,
  });
  assert.equal(diff.panels.length, 1);
  const change = diff.panels[0];
  assert.equal(change.matchedBy, 'panel_id');
  assert.equal(change.textChanged, false);
  assert.equal(change.boxMoved, false);
  assert.equal(change.reordered, false);
  assert.equal(change.added, false);
  assert.equal(change.removed, false);
  assert.equal(change.linesAdded, 0);
  assert.equal(change.linesRemoved, 0);
  assert.equal(change.bookkeepingChanged, false);
  assert.equal(change.previousBox, null);
  assert.equal(change.nextBox, null);
});

test('printed text changes in vertical Japanese, Thai and Arabic lines are reported', () => {
  const previous = chapter([panel('p1', [verticalJapanese, thai, arabic])]);
  const changedJapanese = { ...verticalJapanese, original_jp: '犬です。', spaced_kana: 'いぬ です。' };
  const changedThai = { ...thai, original_jp: 'แดดออก', spaced_kana: 'แดด ออก' };
  const changedArabic = { ...arabic, original_jp: 'أين كتابي؟', spaced_kana: 'أين كتابي؟' };
  const next = chapter([panel('p1', [changedJapanese, changedThai, changedArabic])]);
  const diff = diffOcrVersions(previous, next);
  assert.equal(diff.summary.textChanged, 1);
  assert.equal(diff.panels[0].textChanged, true);
  assert.equal(diff.panels[0].boxMoved, false);
  assert.equal(diff.panels[0].added, false);
  assert.equal(diff.panels[0].removed, false);
  assert.equal(diff.panels[0].linesAdded, 0);
  assert.equal(diff.panels[0].linesRemoved, 0);
});

test('a moved bubble box is reported with both boxes and is not a text change', () => {
  const previous = chapter([panel('p1', [japanese])]);
  const moved = { ...japanese, bbox: [150, 500, 450, 800] as [number, number, number, number] };
  const next = chapter([panel('p1', [moved])]);
  const diff = diffOcrVersions(previous, next);
  assert.equal(diff.summary.boxMoved, 1);
  assert.equal(diff.summary.textChanged, 0);
  const change = diff.panels[0];
  assert.equal(change.boxMoved, true);
  assert.equal(change.textChanged, false);
  assert.deepEqual(change.previousBox, [100, 500, 400, 800]);
  assert.deepEqual(change.nextBox, [150, 500, 450, 800]);
  assert.equal(change.linesAdded, 0);
  assert.equal(change.linesRemoved, 0);
});

test('same lines in a different index order reports a reading-order change', () => {
  const previous = chapter([panel('p1', [japanese, secondJapanese])]);
  const next = chapter([panel('p1', [secondJapanese, japanese])]);
  const diff = diffOcrVersions(previous, next);
  assert.equal(diff.summary.reordered, 1);
  assert.equal(diff.summary.textChanged, 0);
  assert.equal(diff.summary.boxMoved, 0);
  assert.equal(diff.panels[0].reordered, true);
  assert.equal(diff.panels[0].textChanged, false);
  assert.equal(diff.panels[0].boxMoved, false);
});

test('a new panel is reported as added', () => {
  const previous = chapter([panel('p1', [japanese])]);
  const next = chapter([panel('p1', [japanese]), panel('p2', [secondJapanese])]);
  const diff = diffOcrVersions(previous, next);
  assert.equal(diff.summary.added, 1);
  assert.equal(diff.summary.removed, 0);
  const added = diff.panels.find((change) => change.key === 'p2');
  assert.ok(added);
  assert.equal(added.added, true);
  assert.equal(added.removed, false);
  assert.equal(added.matchedBy, null);
  assert.equal(added.linesAdded, 1);
});

test('a missing panel is reported as removed', () => {
  const previous = chapter([panel('p1', [japanese]), panel('p2', [secondJapanese])]);
  const next = chapter([panel('p1', [japanese])]);
  const diff = diffOcrVersions(previous, next);
  assert.equal(diff.summary.removed, 1);
  assert.equal(diff.summary.added, 0);
  const removed = diff.panels.find((change) => change.key === 'p2');
  assert.ok(removed);
  assert.equal(removed.removed, true);
  assert.equal(removed.added, false);
  assert.equal(removed.matchedBy, null);
  assert.equal(removed.linesRemoved, 1);
});

test('reader-edit bookkeeping alone is reported separately and is not an OCR change', () => {
  const previous = chapter([panel('p1', [japanese])]);
  const bookkept = {
    ...japanese,
    reader_edited: true,
    ocr_original_jp: '猫です。',
    ocr_spaced_kana: 'ねこ です。',
  };
  const next = chapter([panel('p1', [bookkept])]);
  const diff = diffOcrVersions(previous, next);
  assert.equal(diff.panels[0].textChanged, false);
  assert.equal(diff.panels[0].boxMoved, false);
  assert.equal(diff.panels[0].reordered, false);
  assert.equal(diff.panels[0].bookkeepingChanged, true);
  assert.equal(diff.summary.textChanged, 0);
  assert.equal(diff.summary.boxMoved, 0);
  assert.equal(diff.summary.reordered, 0);
  assert.equal(diff.summary.bookkeepingChanged, 1);
  assert.equal(diff.summary.linesAdded, 0);
  assert.equal(diff.summary.linesRemoved, 0);
});

test('panels match by image_url and page_number plus panel_index when panel_id differs', () => {
  const previous = chapter([
    panel('old-1', [japanese], { image_url: '/same.webp', page_number: 1, panel_index: 0 }),
    panel('old-2', [secondJapanese], { image_url: '/other.webp', page_number: 1, panel_index: 1 }),
  ]);
  const next = chapter([
    panel('new-1', [japanese], { image_url: '/same.webp', page_number: 1, panel_index: 0 }),
    panel('new-2', [secondJapanese], { image_url: '/different.webp', page_number: 1, panel_index: 1 }),
  ]);
  const diff = diffOcrVersions(previous, next);
  assert.equal(diff.summary.added, 0);
  assert.equal(diff.summary.removed, 0);
  assert.equal(diff.panels.find((change) => change.key === 'new-1')?.matchedBy, 'image_url');
  assert.equal(diff.panels.find((change) => change.key === 'new-2')?.matchedBy, 'page_index');
});

test('a box on one side only is not a move: the line counts as removed and added', () => {
  const previous = chapter([panel('p1', [japanese])]);
  const withoutBox = { ...japanese, bbox: undefined };
  const next = chapter([panel('p1', [withoutBox])]);
  const diff = diffOcrVersions(previous, next);
  const change = diff.panels[0];
  assert.equal(change.boxMoved, false);
  assert.equal(change.textChanged, false);
  assert.equal(change.previousBox, null);
  assert.equal(change.nextBox, null);
  assert.equal(change.linesAdded, 1);
  assert.equal(change.linesRemoved, 1);
  assert.equal(diff.summary.boxMoved, 0);
});

test('a line added to or removed from an existing panel is counted, not called a text change', () => {
  const withTwo = chapter([panel('p1', [japanese, secondJapanese])]);
  const withOne = chapter([panel('p1', [japanese])]);
  const withThree = chapter([panel('p1', [japanese, secondJapanese, thai])]);

  const removed = diffOcrVersions(withTwo, withOne).panels[0];
  assert.equal(removed.added, false);
  assert.equal(removed.removed, false);
  assert.equal(removed.linesRemoved, 1);
  assert.equal(removed.linesAdded, 0);
  assert.equal(removed.textChanged, false);
  assert.equal(removed.reordered, false);

  const added = diffOcrVersions(withTwo, withThree).panels[0];
  assert.equal(added.linesAdded, 1);
  assert.equal(added.linesRemoved, 0);
  assert.equal(added.textChanged, false);
  assert.equal(added.reordered, false);
});

test('a line read differently at the same place in the panel is a text change', () => {
  const previous = chapter([panel('p1', [japanese, secondJapanese])]);
  const next = chapter([panel('p1', [japanese, thai])]);
  const change = diffOcrVersions(previous, next).panels[0];
  assert.equal(change.textChanged, true);
  assert.equal(change.linesAdded, 0);
  assert.equal(change.linesRemoved, 0);
  assert.equal(change.reordered, false);
});

test('a reader-edited line paired with the fresh OCR line that reads its kept baseline is a text change', () => {
  const edited = { ...japanese, reader_edited: true, ocr_original_jp: '猫です。', ocr_spaced_kana: 'ねこ です。' };
  const previous = chapter([panel('p1', [edited])]);
  const fresh = { ...japanese, original_jp: '猫です。', spaced_kana: 'ねこ です。' };
  const next = chapter([panel('p1', [fresh])]);
  const diff = diffOcrVersions(previous, next);
  const change = diff.panels[0];
  assert.equal(change.textChanged, true);
  assert.equal(change.linesAdded, 0);
  assert.equal(change.linesRemoved, 0);
  assert.equal(change.bookkeepingChanged, true);
  assert.equal(change.boxMoved, false);
});

test('damaged lines are left out instead of breaking the comparison', () => {
  const damaged = [japanese, null as unknown as DialogueEntry];
  const previous = chapter([panel('p1', damaged)]);
  const next = chapter([panel('p1', [japanese])]);
  const diff = diffOcrVersions(previous, next);
  assert.deepEqual(diff.summary, {
    textChanged: 0,
    boxMoved: 0,
    reordered: 0,
    added: 0,
    removed: 0,
    bookkeepingChanged: 0,
    linesAdded: 0,
    linesRemoved: 0,
  });
});

const olderJapanese: DialogueEntry = {
  ...japanese,
  original_jp: '犬です。',
  spaced_kana: 'いぬ です。',
};

const newerJapanese: DialogueEntry = {
  ...japanese,
  original_jp: '猫です。',
  spaced_kana: 'ねこ です。',
};

test('rollback keeps a reader edit and flags edit_conflict when the older OCR reads differently', () => {
  const newer = chapter([panel('p1', [newerJapanese])]);
  const edited = editDialogueLine(newer, 0, 0, '雨です。', { spacedKana: 'あめ です。', now: 2000 }).chapter;
  const previous = chapter([panel('p1', [olderJapanese])]);
  const result = rollbackOcrVersion(edited, previous, 3000);
  const line = result.chapter.panels[0].dialogues[0];
  assert.equal(line.original_jp, '雨です。');
  assert.equal(line.spaced_kana, 'あめ です。');
  assert.equal(line.reader_edited, true);
  assert.equal(line.edit_conflict, true);
  assert.equal(line.conflict_original_jp, '犬です。');
  assert.equal(result.conflicts, 1);
});

test('rollback keeps a reader-added bubble at its index', () => {
  const newer = chapter([panel('p1', [japanese])]);
  const added = addDialogueLine(newer, 0, {
    originalJp: 'やあ！',
    spacedKana: 'やあ！',
    lang: 'ja',
    index: 0,
    now: 2000,
  }).chapter;
  const previous = chapter([panel('p1', [japanese])]);
  const result = rollbackOcrVersion(added, previous, 3000);
  const dialogues = result.chapter.panels[0].dialogues;
  assert.equal(dialogues.length, 2);
  assert.equal(dialogues[0].reader_added, true);
  assert.equal(dialogues[0].original_jp, 'やあ！');
  assert.equal(dialogues[1].original_jp, japanese.original_jp);
});

test('rollback reports orphaned saved-item ids for lines whose text changed, not for kept edits', () => {
  const newer = chapter([panel('p1', [newerJapanese, secondJapanese])]);
  const edited = editDialogueLine(newer, 0, 1, '元気かい？', { spacedKana: 'げんき かい？', now: 2000 }).chapter;
  const previous = chapter([panel('p1', [olderJapanese, secondJapanese])]);
  const result = rollbackOcrVersion(edited, previous, 3000);
  const oldId = makeIslandItemId('sentence', lineToSave(newerJapanese), lineLanguage(newerJapanese));
  const editedLine = edited.panels[0].dialogues[1];
  const editedId = makeIslandItemId('sentence', lineToSave(editedLine), lineLanguage(editedLine));
  assert.deepEqual(result.orphanedItemIds, [oldId]);
  assert.equal(result.orphanedItemIds.includes(editedId), false);
});

test('rollback keeps panel_id values that saved progress and bookmarks point at', () => {
  const newer = chapter([panel('p1', [newerJapanese])]);
  const edited = editDialogueLine(newer, 0, 0, '雨です。', { spacedKana: 'あめ です。', now: 2000 }).chapter;
  const previous = chapter([panel('p1', [olderJapanese])]);
  const result = rollbackOcrVersion(edited, previous, 3000);
  const progress: ReadingProgress = {
    seriesSlug: 'series',
    chapterId: 'chapter_0001',
    scrollY: 0,
    panelId: 'p1',
    readChapters: [],
    updatedAt: 1000,
  };
  const bookmark: MangaBookmark = {
    id: 'bm1',
    seriesSlug: 'series',
    seriesTitle: 'Series',
    chapterId: 'chapter_0001',
    chapterNumber: 1,
    chapterTitle: 'Chapter 1',
    panelId: 'p1',
    panelNumber: 1,
    pageNumber: 1,
    snippet: '',
    savedAt: 1000,
  };
  const panelIds = result.chapter.panels.map((p) => p.panel_id);
  assert.equal(panelIds.includes(progress.panelId!), true);
  assert.equal(panelIds.includes(bookmark.panelId), true);
  const placed = result.chapter.panels.find((p) => p.panel_id === progress.panelId);
  assert.ok(placed);
  assert.equal(placed.dialogues[0].original_jp, '雨です。');
  assert.equal(placed.dialogues[0].reader_edited, true);
});

test('negative control: a hand-written rollback without mergeChapterReaderEdits loses the reader edit', () => {
  const newer = chapter([panel('p1', [newerJapanese])]);
  const edited = editDialogueLine(newer, 0, 0, '雨です。', { spacedKana: 'あめ です。', now: 2000 }).chapter;
  const previous = chapter([panel('p1', [olderJapanese])]);
  const naive: ChapterData = { ...previous };
  const naiveLine = naive.panels[0].dialogues[0];
  assert.notEqual(naiveLine.original_jp, '雨です。');
  assert.equal(naiveLine.reader_edited, undefined);
  const merged = rollbackOcrVersion(edited, previous, 3000).chapter.panels[0].dialogues[0];
  assert.equal(merged.original_jp, '雨です。');
  assert.equal(merged.reader_edited, true);
});
