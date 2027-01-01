import type { DialogueEntry } from '../types/reader';

/** Finds a query in printed, corrected, superseded, and translated versions of one line. */
export function matchingLocalLineText(line: DialogueEntry, query: string): string | undefined {
  const needle = query.normalize('NFKC').trim().toLocaleLowerCase();
  if (!needle) return undefined;
  const candidates = [line.original_jp, line.spaced_kana, line.romaji, line.ocr_original_jp, line.conflict_original_jp, line.conflict_spaced_kana, line.translation_en, ...Object.values(line.translations ?? {})];
  return candidates.find((value) => value?.normalize('NFKC').toLocaleLowerCase().includes(needle));
}
