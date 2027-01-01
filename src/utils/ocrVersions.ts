import type { ChapterData, DialogueEntry, NormalizedBox2D, PanelData } from '../types/reader';
import { repairPanels } from './chapterShape';
import { lineLanguage, lineToSave } from './comicLine';
import { normalizeChapterData } from './ordering';
import { matchesOcrBaseline, mergeChapterReaderEdits } from './readerEdits';
import { makeIslandItemId } from './readerState';

/**
 * Pure comparison of two OCR versions of the same chapter. It classifies what changed in the printed
 * text, bubble boxes, reading order, and panels, while ignoring reader-edit bookkeeping fields.
 *
 * Panels are matched by `panel_id`, else `image_url`, else `page_number` + `panel_index`, and both sides
 * go through `repairPanels()` first so damaged data cannot break the comparison. Note that `repairPanels()`
 * gives a panel without an id of its own an id made from the chapter id and its position, and leaves out a
 * panel whose `image_url` is not text; panels are deliberately not re-sorted, so a reading-order change
 * inside a panel is not hidden.
 *
 * Only the printed text (`original_jp` and `spaced_kana`) decides `textChanged`. Reader-edit bookkeeping
 * (`reader_edited`, `reader_added`, `ocr_*`, `edit_conflict`, `conflict_*`) is reported on its own and
 * never changes the OCR categories. Boxes are compared as they are: they are not normalized, so a small
 * move stays visible.
 */

export interface PanelChange {
  key: string;
  matchedBy: 'panel_id' | 'image_url' | 'page_index' | null;
  textChanged: boolean;
  boxMoved: boolean;
  previousBox: NormalizedBox2D | null;
  nextBox: NormalizedBox2D | null;
  reordered: boolean;
  added: boolean;
  removed: boolean;
  linesAdded: number;
  linesRemoved: number;
  bookkeepingChanged: boolean;
}

export interface OcrVersionSummary {
  textChanged: number;
  boxMoved: number;
  reordered: number;
  added: number;
  removed: number;
  bookkeepingChanged: number;
  linesAdded: number;
  linesRemoved: number;
}

export interface OcrVersionDiff {
  panels: PanelChange[];
  summary: OcrVersionSummary;
}

type MatchedBy = 'panel_id' | 'image_url' | 'page_index';

const hasBox = (line: DialogueEntry): line is DialogueEntry & { bbox: NormalizedBox2D } =>
  Array.isArray(line.bbox) && line.bbox.length === 4;

const boxCopy = (box: NormalizedBox2D | undefined): NormalizedBox2D | null =>
  box ? [box[0], box[1], box[2], box[3]] : null;

const boxesEqual = (a: DialogueEntry, b: DialogueEntry): boolean => {
  const aHas = hasBox(a);
  const bHas = hasBox(b);
  if (aHas !== bHas) return false;
  if (!aHas || !bHas) return true;
  return a.bbox[0] === b.bbox[0] && a.bbox[1] === b.bbox[1] && a.bbox[2] === b.bbox[2] && a.bbox[3] === b.bbox[3];
};

const printedTextEqual = (a: DialogueEntry, b: DialogueEntry): boolean =>
  a.original_jp === b.original_jp && a.spaced_kana === b.spaced_kana;

const bookkeepingChanged = (a: DialogueEntry, b: DialogueEntry): boolean => {
  if (Boolean(a.reader_edited) !== Boolean(b.reader_edited)) return true;
  if (Boolean(a.reader_added) !== Boolean(b.reader_added)) return true;
  if (Boolean(a.edit_conflict) !== Boolean(b.edit_conflict)) return true;
  if ((a.ocr_original_jp ?? null) !== (b.ocr_original_jp ?? null)) return true;
  if ((a.ocr_spaced_kana ?? null) !== (b.ocr_spaced_kana ?? null)) return true;
  if ((a.conflict_original_jp ?? null) !== (b.conflict_original_jp ?? null)) return true;
  if ((a.conflict_spaced_kana ?? null) !== (b.conflict_spaced_kana ?? null)) return true;
  return false;
};

/** A line whose kept OCR baseline is not its printed text: a reader changed it after the last OCR pass. */
const hasKeptBaseline = (line: DialogueEntry): boolean =>
  (line.ocr_original_jp !== undefined && line.ocr_original_jp !== line.original_jp) ||
  (line.ocr_spaced_kana !== undefined && line.ocr_spaced_kana !== line.spaced_kana);

const lineKey = (line: DialogueEntry): string => {
  const box = hasBox(line) ? line.bbox.join(',') : 'none';
  return `${line.original_jp}\u0000${line.spaced_kana}\u0000${box}`;
};

const sortedKeys = (lines: DialogueEntry[]): string[] => lines.map(lineKey).sort();

const sameKeys = (a: string[], b: string[]): boolean => a.length === b.length && a.every((value, i) => value === b[i]);

function isReordered(previous: DialogueEntry[], next: DialogueEntry[]): boolean {
  if (previous.length !== next.length || previous.length === 0) return false;
  if (!sameKeys(sortedKeys(previous), sortedKeys(next))) return false;
  const previousOrder = previous.map(lineKey);
  const nextOrder = next.map(lineKey);
  return previousOrder.some((value, i) => value !== nextOrder[i]);
}

interface LinePair {
  previousIndex: number;
  nextIndex: number;
}

function matchLines(previous: DialogueEntry[], next: DialogueEntry[]): LinePair[] {
  const usedPrevious = previous.map(() => false);
  const usedNext = next.map(() => false);
  const pairs: LinePair[] = [];

  const pass = (accept: (a: DialogueEntry, b: DialogueEntry, previousIndex: number, nextIndex: number) => boolean) => {
    for (let i = 0; i < previous.length; i += 1) {
      if (usedPrevious[i]) continue;
      for (let j = 0; j < next.length; j += 1) {
        if (usedNext[j]) continue;
        if (!accept(previous[i], next[j], i, j)) continue;
        usedPrevious[i] = true;
        usedNext[j] = true;
        pairs.push({ previousIndex: i, nextIndex: j });
        break;
      }
    }
  };

  // 1. Same printed text and same box (or both without a box).
  pass((a, b) => printedTextEqual(a, b) && boxesEqual(a, b));

  // 2. Same printed text with both boxes present and different: a moved box.
  pass((a, b) => printedTextEqual(a, b) && hasBox(a) && hasBox(b));

  // 3. Same box, different printed text: the same bubble read differently.
  pass((a, b) => hasBox(a) && hasBox(b) && boxesEqual(a, b));

  // 4. A reader-edited line paired with the fresh OCR line that reads the baseline it kept. This only
  // decides which two lines are compared; `textChanged` is still decided from the printed text alone.
  pass((a, b) => hasKeptBaseline(a) && matchesOcrBaseline(a, b));

  // 5. Same position with the same box presence, catching a changed line with no box (or both text and box
  // changed). A line read differently in the same place is a text change, not a removal plus an addition.
  pass((a, b, previousIndex, nextIndex) => previousIndex === nextIndex && hasBox(a) === hasBox(b));

  // One-sided boxes are deliberately not paired: they count as a removed line plus an added line.
  return pairs;
}

function diffMatchedPanels(previous: PanelData, next: PanelData): Omit<PanelChange, 'key' | 'matchedBy' | 'added' | 'removed'> {
  const pairs = matchLines(previous.dialogues, next.dialogues);
  const matchedPrevious = new Set(pairs.map((pair) => pair.previousIndex));
  const matchedNext = new Set(pairs.map((pair) => pair.nextIndex));

  let textChanged = false;
  let boxMoved = false;
  let previousBox: NormalizedBox2D | null = null;
  let nextBox: NormalizedBox2D | null = null;
  let bookkeepingChangedAny = false;

  for (const pair of pairs) {
    const a = previous.dialogues[pair.previousIndex];
    const b = next.dialogues[pair.nextIndex];
    if (!printedTextEqual(a, b)) textChanged = true;
    if (hasBox(a) && hasBox(b) && !boxesEqual(a, b)) {
      boxMoved = true;
      if (!previousBox && !nextBox) {
        previousBox = boxCopy(a.bbox);
        nextBox = boxCopy(b.bbox);
      }
    }
    if (bookkeepingChanged(a, b)) bookkeepingChangedAny = true;
  }

  return {
    textChanged,
    boxMoved,
    previousBox,
    nextBox,
    reordered: isReordered(previous.dialogues, next.dialogues),
    linesAdded: next.dialogues.length - matchedNext.size,
    linesRemoved: previous.dialogues.length - matchedPrevious.size,
    bookkeepingChanged: bookkeepingChangedAny,
  };
}

function findMatch(previous: PanelData, candidates: PanelData[], used: boolean[]): { index: number; matchedBy: MatchedBy } | null {
  if (previous.panel_id) {
    const byId = candidates.findIndex((panel, index) => !used[index] && panel.panel_id && panel.panel_id === previous.panel_id);
    if (byId >= 0) return { index: byId, matchedBy: 'panel_id' };
  }
  const byImage = candidates.findIndex((panel, index) => !used[index] && panel.image_url === previous.image_url);
  if (byImage >= 0) return { index: byImage, matchedBy: 'image_url' };
  if (previous.page_number !== undefined && previous.panel_index !== undefined) {
    const byPage = candidates.findIndex(
      (panel, index) =>
        !used[index] &&
        panel.page_number === previous.page_number &&
        panel.panel_index === previous.panel_index
    );
    if (byPage >= 0) return { index: byPage, matchedBy: 'page_index' };
  }
  return null;
}

export function diffOcrVersions(previous: ChapterData, next: ChapterData): OcrVersionDiff {
  const previousPanels = repairPanels(previous.panels, previous.chapter_id);
  const nextPanels = repairPanels(next.panels, next.chapter_id);
  const usedNext = nextPanels.map(() => false);
  const panels: PanelChange[] = [];

  for (const oldPanel of previousPanels) {
    const match = findMatch(oldPanel, nextPanels, usedNext);
    if (!match) {
      panels.push({
        key: oldPanel.panel_id,
        matchedBy: null,
        textChanged: false,
        boxMoved: false,
        previousBox: null,
        nextBox: null,
        reordered: false,
        added: false,
        removed: true,
        linesAdded: 0,
        linesRemoved: oldPanel.dialogues.length,
        bookkeepingChanged: false,
      });
      continue;
    }
    usedNext[match.index] = true;
    const nextPanel = nextPanels[match.index];
    panels.push({
      key: nextPanel.panel_id,
      matchedBy: match.matchedBy,
      ...diffMatchedPanels(oldPanel, nextPanel),
      added: false,
      removed: false,
    });
  }

  nextPanels.forEach((panel, index) => {
    if (usedNext[index]) return;
    panels.push({
      key: panel.panel_id,
      matchedBy: null,
      textChanged: false,
      boxMoved: false,
      previousBox: null,
      nextBox: null,
      reordered: false,
      added: true,
      removed: false,
      linesAdded: panel.dialogues.length,
      linesRemoved: 0,
      bookkeepingChanged: false,
    });
  });

  const summary: OcrVersionSummary = {
    textChanged: 0,
    boxMoved: 0,
    reordered: 0,
    added: 0,
    removed: 0,
    bookkeepingChanged: 0,
    linesAdded: 0,
    linesRemoved: 0,
  };
  for (const panel of panels) {
    if (panel.textChanged) summary.textChanged += 1;
    if (panel.boxMoved) summary.boxMoved += 1;
    if (panel.reordered) summary.reordered += 1;
    if (panel.added) summary.added += 1;
    if (panel.removed) summary.removed += 1;
    if (panel.bookkeepingChanged) summary.bookkeepingChanged += 1;
    summary.linesAdded += panel.linesAdded;
    summary.linesRemoved += panel.linesRemoved;
  }

  return { panels, summary };
}

export interface OcrRollbackResult {
  chapter: ChapterData;
  /** How many kept reader edits later OCR (the rolled-back pass) reads differently. */
  conflicts: number;
  /** Saved sentence-item ids of the version left behind that the rolled-back chapter no longer has. */
  orphanedItemIds: string[];
}

const savedItemId = (line: DialogueEntry): string | null => {
  if (!line || typeof line !== 'object') return null;
  const text = lineToSave(line);
  if (!text || !text.trim()) return null;
  return makeIslandItemId('sentence', text, lineLanguage(line));
};

const savedItemIds = (source: ChapterData): string[] =>
  (Array.isArray(source.panels) ? source.panels : []).flatMap((panel) =>
    (Array.isArray(panel?.dialogues) ? panel.dialogues : [])
      .map(savedItemId)
      .filter((id): id is string => id !== null)
  );

/**
 * Rolls a chapter back to an older stored OCR version while keeping reader edits, reader-added bubbles
 * and panel ids. The older version is passed as the fresh OCR chapter to `mergeChapterReaderEdits`, so
 * there is only one merge implementation. Saved study items are linked to a line only by their
 * text-derived id, so ids that no longer occur in the rolled-back chapter are reported as orphaned.
 */
export function rollbackOcrVersion(current: ChapterData, previous: ChapterData, now?: number): OcrRollbackResult {
  const merged = mergeChapterReaderEdits(previous, current, now);
  const chapter = normalizeChapterData(merged.chapter);
  const after = new Set(savedItemIds(chapter));
  const seen = new Set<string>();
  const orphanedItemIds: string[] = [];
  for (const id of savedItemIds(current)) {
    if (after.has(id) || seen.has(id)) continue;
    seen.add(id);
    orphanedItemIds.push(id);
  }
  return { chapter, conflicts: merged.conflicts, orphanedItemIds };
}
