import { panelsError } from './uploadLimits';

export const CHAPTER_ID_RE = /^[a-zA-Z0-9_-]{1,80}$/;

export interface LocalReprocessChapter {
  chapter_id: string;
  panels: Array<Record<string, unknown>>;
  panel_split_mode?: string;
}

export type LocalReprocessChapterParse =
  | { ok: true; chapters: LocalReprocessChapter[] }
  | { ok: false; error: string };

/**
 * Validate every chapter before any stored file is changed. Unknown chapter IDs are ignored,
 * duplicate IDs and oversized/invalid panel lists reject the whole request.
 */
export function parseLocalReprocessChapters(
  raw: unknown,
  knownChapterIds: ReadonlySet<string>,
): LocalReprocessChapterParse {
  if (!Array.isArray(raw)) return { ok: false, error: 'No chapters yet.' };
  const seen = new Set<string>();
  const chapters: LocalReprocessChapter[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const row = item as Record<string, unknown>;
    if (typeof row.chapter_id !== 'string') continue;
    const chapterId = row.chapter_id.trim();
    if (!knownChapterIds.has(chapterId)) continue;
    if (seen.has(chapterId)) {
      return { ok: false, error: 'Fix the missing or duplicate pages before adding this comic.' };
    }
    seen.add(chapterId);
    const panels = Array.isArray(row.panels) ? row.panels as Array<Record<string, unknown>> : [];
    const problem = panels.length === 0 ? 'Provide the panels to split.' : panelsError(panels);
    if (problem) return { ok: false, error: problem };
    chapters.push({
      chapter_id: chapterId,
      panels,
      ...(typeof row.panel_split_mode === 'string' ? { panel_split_mode: row.panel_split_mode } : {}),
    });
  }
  if (chapters.length === 0) return { ok: false, error: 'The page images could not be loaded. Please try again.' };
  return { ok: true, chapters };
}
