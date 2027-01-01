import type { ChapterData, DialogueEntry, NormalizedBox2D, PanelData } from '../types/reader';
import { cleanWordBoundaries, lineLanguage, lineToSave } from './comicLine';
import { normalizeSpacedKana } from './japaneseLanguage';
import { JAPANESE } from './languages';
import { mapPageBubbleToPanelBox, normalizeBox2d } from './panelSplitter';
import { makeIslandItemId } from './readerState';

/** A reader's correction to a line, or a speech bubble the reader added when OCR missed it. */

export interface EditDialogueOptions {
  spacedKana?: string;
  speakerId?: string;
  /** Moves the box too, when the reader changed it. `null` removes it. */
  bbox?: NormalizedBox2D | null;
  now?: number;
}

export interface EditDialogueResult {
  chapter: ChapterData;
  /** The saved sentence item of the old text, which is left untouched. */
  orphanedItemId: string | null;
}

export interface AddDialogueInput {
  originalJp: string;
  spacedKana?: string;
  lang?: string;
  speakerId?: string;
  bbox?: NormalizedBox2D;
  /** Where in the panel's reading order the bubble sits, from 0. */
  index?: number;
  now?: number;
}

export interface AddDialogueResult {
  chapter: ChapterData;
  line: DialogueEntry | null;
}

export interface MergeEditsResult {
  chapter: ChapterData;
  /** How many reader edits later OCR read differently. */
  conflicts: number;
}

const raisedTime = (chapter: ChapterData, now: number | undefined): number =>
  Math.max(now ?? Date.now(), (chapter.updated_at ?? 0) + 1);

const trimmed = (value: string | undefined): string => (value ?? '').trim();

function editText(originalJp: string, spacedKana: string | undefined, language: string) {
  const original = trimmed(originalJp);
  const reading = trimmed(spacedKana) || original;
  return {
    original_jp: original,
    spaced_kana: language === JAPANESE ? normalizeSpacedKana(reading) || original : reading,
  };
}

function withUpdatedChapter(chapter: ChapterData, panelIndex: number, dialogues: DialogueEntry[], now: number | undefined): ChapterData {
  return {
    ...chapter,
    updated_at: raisedTime(chapter, now),
    panels: chapter.panels.map((panel, i) => (i === panelIndex ? { ...panel, dialogues } : panel)),
  };
}

/**
 * Applies a reader's correction to one line. The old OCR text is kept on the line, derived readings,
 * pronunciation, tokens and translations are dropped for refilling, and a saved study item is never
 * rewritten: its old id comes back as `orphanedItemId` instead.
 */
export function editDialogueLine(
  chapter: ChapterData,
  panelIndex: number,
  lineIndex: number,
  originalJp: string,
  options: EditDialogueOptions = {}
): EditDialogueResult {
  const panel = chapter.panels[panelIndex];
  const line = panel?.dialogues[lineIndex];
  if (!panel || !line || !trimmed(originalJp)) return { chapter, orphanedItemId: null };

  const language = lineLanguage(line);
  const text = editText(originalJp, options.spacedKana, language);
  const oldText = lineToSave(line);
  const newText = language === JAPANESE ? text.spaced_kana : text.original_jp;
  const oldId = oldText ? makeIslandItemId('sentence', oldText, language) : null;
  const newId = makeIslandItemId('sentence', newText, language);
  const orphanedItemId = oldId && oldId !== newId ? oldId : null;

  const editedBefore = line.reader_edited === true;
  const ocrOriginal = editedBefore ? line.ocr_original_jp : (line.ocr_original_jp ?? line.original_jp);
  const ocrSpaced = editedBefore ? line.ocr_spaced_kana : (line.ocr_spaced_kana ?? line.spaced_kana);

  const {
    romaji: _romaji,
    pronunciation: _pronunciation,
    tokens: _tokens,
    word_boundaries: previousBoundaries,
    translation_en: _translationEn,
    translations: _translations,
    google_translated_languages: _translationAttribution,
    edit_conflict: _editConflict,
    conflict_original_jp: _conflictOriginal,
    conflict_spaced_kana: _conflictSpaced,
    ...kept
  } = line;
  const next: DialogueEntry = {
    ...kept,
    original_jp: text.original_jp,
    spaced_kana: text.spaced_kana,
    ...(line.original_jp === text.original_jp && previousBoundaries && { word_boundaries: previousBoundaries }),
    ...(options.speakerId !== undefined && { speaker_id: options.speakerId.trim() }),
    ...(options.bbox !== undefined && {
      bbox: options.bbox === null ? undefined : (normalizeBox2d(options.bbox) ?? line.bbox),
    }),
    reader_edited: true,
    ...(ocrOriginal !== undefined && { ocr_original_jp: ocrOriginal }),
    ...(ocrSpaced !== undefined && { ocr_spaced_kana: ocrSpaced }),
  };

  const dialogues = panel.dialogues.map((item, i) => (i === lineIndex ? next : item));
  return { chapter: withUpdatedChapter(chapter, panelIndex, dialogues, options.now), orphanedItemId };
}

/** Puts a reader's word boundaries through the existing chapter save and OCR merge. */
export function editDialogueWordBoundaries(
  chapter: ChapterData,
  panelIndex: number,
  lineIndex: number,
  boundaries: readonly number[] | undefined,
  now?: number,
): ChapterData {
  const panel = chapter.panels[panelIndex];
  const line = panel?.dialogues[lineIndex];
  if (!panel || !line) return chapter;
  const cuts = cleanWordBoundaries(line, boundaries);
  if (JSON.stringify(cuts) === JSON.stringify(line.word_boundaries)) return chapter;

  const { word_boundaries: _old, ...kept } = line;
  const next: DialogueEntry = {
    ...kept,
    ...(cuts && { word_boundaries: cuts }),
  };
  return withUpdatedChapter(chapter, panelIndex, panel.dialogues.map((item, index) => index === lineIndex ? next : item), now);
}

/** Adds a reader-made line at a chosen point of the panel's reading order. */
export function addDialogueLine(chapter: ChapterData, panelIndex: number, input: AddDialogueInput): AddDialogueResult {
  const panel = chapter.panels[panelIndex];
  const original = trimmed(input.originalJp);
  if (!panel || !original) return { chapter, line: null };

  const language = trimmed(input.lang) || JAPANESE;
  const text = editText(original, input.spacedKana, language);
  const bbox = input.bbox ? normalizeBox2d(input.bbox) : null;
  const line: DialogueEntry = {
    speaker_id: trimmed(input.speakerId),
    lang: language,
    original_jp: text.original_jp,
    spaced_kana: text.spaced_kana,
    ...(bbox ? { bbox } : {}),
    reader_edited: true,
    reader_added: true,
    ocr_original_jp: '',
    ocr_spaced_kana: '',
  };
  const dialogues = [...panel.dialogues];
  const index = Math.max(0, Math.min(dialogues.length, Math.round(input.index ?? dialogues.length)));
  dialogues.splice(index, 0, line);
  return { chapter: withUpdatedChapter(chapter, panelIndex, dialogues, input.now), line };
}

/** Moves a line earlier or later in the reading order of its panel. */
export function moveDialogueLine(
  chapter: ChapterData,
  panelIndex: number,
  fromIndex: number,
  toIndex: number,
  now?: number
): ChapterData {
  const panel = chapter.panels[panelIndex];
  if (!panel || !panel.dialogues[fromIndex]) return chapter;
  const dialogues = [...panel.dialogues];
  const [line] = dialogues.splice(fromIndex, 1);
  const to = Math.max(0, Math.min(dialogues.length, Math.trunc(toIndex)));
  if (to === fromIndex) return chapter;
  dialogues.splice(to, 0, line);
  return withUpdatedChapter(chapter, panelIndex, dialogues, now);
}

function intersectionRatio(a: NormalizedBox2D, b: NormalizedBox2D): number {
  const y0 = Math.max(a[0], b[0]);
  const x0 = Math.max(a[1], b[1]);
  const y1 = Math.min(a[2], b[2]);
  const x1 = Math.min(a[3], b[3]);
  if (y1 <= y0 || x1 <= x0) return 0;
  const overlap = (y1 - y0) * (x1 - x0);
  const smallest = Math.max(1, Math.min((a[2] - a[0]) * (a[3] - a[1]), (b[2] - b[0]) * (b[3] - b[1])));
  return overlap / smallest;
}

export function panelBoxToPage(lineBox: NormalizedBox2D, panelBox: NormalizedBox2D): NormalizedBox2D {
  const height = panelBox[2] - panelBox[0];
  const width = panelBox[3] - panelBox[1];
  if (height <= 0 || width <= 0) return lineBox;
  return (normalizeBox2d([
    panelBox[0] + (lineBox[0] * height) / 1000,
    panelBox[1] + (lineBox[1] * width) / 1000,
    panelBox[0] + (lineBox[2] * height) / 1000,
    panelBox[1] + (lineBox[3] * width) / 1000,
  ]) ?? lineBox) as NormalizedBox2D;
}

function samePanel(oldPanel: PanelData, nextPanel: PanelData): boolean {
  return Boolean(oldPanel.panel_id && oldPanel.panel_id === nextPanel.panel_id);
}

interface LocatedLine {
  target: number;
  line: DialogueEntry;
  oldLineIndex: number;
}

function locateLine(
  panels: PanelData[],
  oldPanel: PanelData,
  oldPanelIndex: number,
  line: DialogueEntry,
  oldLineIndex: number
): LocatedLine {
  const exact = panels.findIndex((panel) => samePanel(oldPanel, panel) || panel.image_url === oldPanel.image_url);
  if (exact >= 0) {
    return { target: exact, line, oldLineIndex };
  }
  const page = oldPanel.page_number;
  const samePage = panels
    .map((panel, index) => ({ panel, index }))
    .filter(({ panel }) => page !== undefined && panel.page_number === page);
  if (samePage.length > 0) {
    if (line.bbox) {
      const pageBox = oldPanel.panel_bbox ? panelBoxToPage(line.bbox, oldPanel.panel_bbox) : line.bbox;
      let best: { index: number; box: NormalizedBox2D | null; score: number } | null = null;
      for (const { panel, index } of samePage) {
        if (panel.panel_bbox) {
          const mapped = mapPageBubbleToPanelBox(pageBox, panel.panel_bbox);
          const score = mapped ? intersectionRatio(mapped, line.bbox) + 1 : 0;
          if (mapped && (!best || score > best.score)) best = { index, box: mapped, score };
        } else if (oldPanel.panel_bbox || oldPanel.panel_index === panel.panel_index) {
          if (!best) best = { index, box: line.bbox, score: 0.5 };
        }
      }
      if (best) return { target: best.index, line: { ...line, ...(best.box ? { bbox: best.box } : {}) }, oldLineIndex };
    }
    const byIndex = samePage.find(({ panel }) => panel.panel_index === oldPanel.panel_index) ?? samePage[0];
    return { target: byIndex.index, line, oldLineIndex };
  }
  const fallback = Math.min(Math.max(0, oldPanelIndex), Math.max(0, panels.length - 1));
  return { target: fallback, line, oldLineIndex };
}

export function matchesOcrBaseline(edited: DialogueEntry, ocrLine: DialogueEntry): boolean {
  const baseOriginal = edited.ocr_original_jp ?? edited.original_jp;
  const baseSpaced = edited.ocr_spaced_kana ?? edited.spaced_kana;
  return ocrLine.original_jp === baseOriginal && ocrLine.spaced_kana === baseSpaced;
}

function withConflict(line: DialogueEntry, conflict: DialogueEntry | null): DialogueEntry {
  const {
    edit_conflict: _oldConflict,
    conflict_original_jp: _oldOriginal,
    conflict_spaced_kana: _oldSpaced,
    ...kept
  } = line;
  return {
    ...kept,
    edit_conflict: true,
    ...(conflict && { conflict_original_jp: conflict.original_jp, conflict_spaced_kana: conflict.spaced_kana }),
  };
}

function withoutConflict(line: DialogueEntry): DialogueEntry {
  if (!line.edit_conflict && line.conflict_original_jp === undefined && line.conflict_spaced_kana === undefined) return line;
  const {
    edit_conflict: _oldConflict,
    conflict_original_jp: _oldOriginal,
    conflict_spaced_kana: _oldSpaced,
    ...kept
  } = line;
  return kept;
}

function mergePanelLines(panel: PanelData, incoming: LocatedLine[]): { dialogues: DialogueEntry[]; conflicts: number } {
  const lines = [...panel.dialogues];
  const claimed = new Map<number, DialogueEntry>();
  const unmatched: LocatedLine[] = [];
  let conflicts = 0;

  for (const record of [...incoming].sort((a, b) => a.oldLineIndex - b.oldLineIndex)) {
    const line = record.line;
    if (line.reader_added) {
      unmatched.push(record);
      continue;
    }
    const candidates = lines.map((_, index) => index).filter((index) => !claimed.has(index));
    if (line.word_boundaries && !line.reader_edited) {
      // Word positions apply to this exact printed line. Keep new OCR readings and metadata.
      const sameText = (index: number) => lines[index].original_jp === line.original_jp &&
        lineLanguage(lines[index]) === lineLanguage(line);
      const match = candidates.find((index) => index === record.oldLineIndex && sameText(index)) ?? candidates.find(sameText);
      if (match !== undefined) claimed.set(match, { ...lines[match], word_boundaries: line.word_boundaries });
      continue;
    }
    let match =
      candidates.find((index) => index === record.oldLineIndex && matchesOcrBaseline(line, lines[index])) ??
      candidates.find((index) => matchesOcrBaseline(line, lines[index]));
    let conflict = false;
    if (match === undefined) {
      match =
        candidates.find((index) => index === record.oldLineIndex) ??
        candidates.find((index) => line.bbox && lines[index].bbox && intersectionRatio(line.bbox, lines[index].bbox!) > 0);
      conflict = true;
    }
    if (match === undefined) {
      const noOcrLine = withConflict(line, null);
      conflicts += 1;
      unmatched.push({ ...record, line: noOcrLine });
      continue;
    }
    const merged = conflict ? withConflict(line, lines[match]) : withoutConflict(line);
    if (conflict) conflicts += 1;
    claimed.set(match, merged);
  }

  const result = lines.map((line, index) => claimed.get(index) ?? line);
  for (const record of unmatched) {
    const at = Math.max(0, Math.min(result.length, record.oldLineIndex));
    result.splice(at, 0, record.line);
  }
  return { dialogues: result, conflicts };
}

/**
 * Merges reader edits from `existing` into a fresh OCR chapter. Reader-edited lines keep their text and
 * reader-added bubbles stay; untouched lines take the new OCR output. When new OCR reads an edited line
 * differently, the edit is kept and marked for review.
 */
export function mergeChapterReaderEdits(
  ocrChapter: ChapterData,
  existing: ChapterData,
  now?: number
): MergeEditsResult {
  const edited = existing.panels.some((panel) => panel.dialogues.some((line) => line.reader_edited || line.reader_added || line.word_boundaries));
  if (!edited) return { chapter: ocrChapter, conflicts: 0 };

  const incoming = new Map<number, LocatedLine[]>();
  existing.panels.forEach((panel, panelIndex) => {
    panel.dialogues.forEach((line, lineIndex) => {
      if (!line.reader_edited && !line.reader_added && !line.word_boundaries) return;
      const located = locateLine(ocrChapter.panels, panel, panelIndex, line, lineIndex);
      incoming.set(located.target, [...(incoming.get(located.target) ?? []), located]);
    });
  });

  let conflicts = 0;
  const panels = ocrChapter.panels.map((panel, index) => {
    const records = incoming.get(index);
    if (!records?.length) return panel;
    const merged = mergePanelLines(panel, records);
    conflicts += merged.conflicts;
    return { ...panel, dialogues: merged.dialogues };
  });

  return {
    chapter: {
      ...ocrChapter,
      panels,
      updated_at: Math.max(now ?? Date.now(), ocrChapter.updated_at ?? 0, (existing.updated_at ?? 0) + 1),
    },
    conflicts,
  };
}
