import type { ChapterData, DialogueEntry } from '../types/reader';
import { lineLanguage } from './comicLine';
import { readScopedStorage, writeScopedStorage, type StorageLike } from './profileStorage';

export const WORD_BOUNDARY_STORAGE_KEY = 'kanapanel.word_boundaries.v1';

interface Correction {
  panelId: string;
  index: number;
  text: string;
  lang: string;
  updatedAt: number;
  cuts: number[] | null;
}

function read(storage: StorageLike, profileId: string): Record<string, Correction[]> {
  try {
    const data: unknown = JSON.parse(readScopedStorage(storage, WORD_BOUNDARY_STORAGE_KEY, profileId) ?? '{}');
    if (data && typeof data === 'object' && !Array.isArray(data)) return data as Record<string, Correction[]>;
  } catch {
    // Ignore a damaged local record.
  }
  return {};
}

function sameLine(correction: Correction, line: DialogueEntry): boolean {
  return correction.text === (line.original_jp || line.spaced_kana) && correction.lang === lineLanguage(line);
}

const keyFor = (slug: string, chapterId: string) => JSON.stringify([slug, chapterId]);

export function saveLocalWordBoundaryCorrection(
  storage: StorageLike, profileId: string, slug: string, chapter: ChapterData, panelId: string, index: number,
): void {
  const line = chapter.panels.find((panel) => panel.panel_id === panelId)?.dialogues[index];
  if (!line) return;
  const records = read(storage, profileId);
  const key = keyFor(slug, chapter.chapter_id);
  const previous = Array.isArray(records[key]) ? records[key] : [];
  records[key] = [
    ...previous.filter((record) => record && (record.panelId !== panelId || record.index !== index)),
    {
      panelId, index, text: line.original_jp || line.spaced_kana, lang: lineLanguage(line),
      updatedAt: chapter.updated_at ?? 0, cuts: line.word_boundaries ?? null,
    },
  ];
  writeScopedStorage(storage, WORD_BOUNDARY_STORAGE_KEY, profileId, JSON.stringify(records));
}

/** Restores corrections even when the chapter itself was evicted from the chapter cache. */
export function restoreLocalWordBoundaryCorrections(
  storage: StorageLike, profileId: string, slug: string, chapter: ChapterData, published = false,
): ChapterData {
  const records = read(storage, profileId)[keyFor(slug, chapter.chapter_id)];
  if (!Array.isArray(records) || !records.length) return chapter;
  const corrections = new Map(records.filter((record) =>
    record && typeof record.panelId === 'string' && Number.isSafeInteger(record.index) &&
    Number.isFinite(record.updatedAt) && (record.cuts === null ||
      (Array.isArray(record.cuts) && record.cuts.every((offset) => Number.isSafeInteger(offset) && offset > 0))) &&
    (published || record.updatedAt >= (chapter.updated_at ?? 0)),
  ).map((record) => [JSON.stringify([record.panelId, record.index]), record]));
  let changed = false;
  const panels = chapter.panels.map((panel) => {
    let panelChanged = false;
    const dialogues = panel.dialogues.map((line, index) => {
      const correction = corrections.get(JSON.stringify([panel.panel_id, index]));
      if (!correction || !sameLine(correction, line) ||
          JSON.stringify(correction.cuts) === JSON.stringify(line.word_boundaries ?? null)) return line;
      panelChanged = changed = true;
      const { word_boundaries: _previous, ...kept } = line;
      return correction.cuts ? { ...kept, word_boundaries: correction.cuts } : kept;
    });
    return panelChanged ? { ...panel, dialogues } : panel;
  });
  return changed ? { ...chapter, panels } : chapter;
}
