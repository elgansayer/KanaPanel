import fs from 'node:fs/promises';
import path from 'node:path';
import { writeFileAtomic } from '../utils/atomicWrite';
import { CHAPTER_ID_RE, parseLocalReprocessChapters, type LocalReprocessChapter } from '../utils/reprocessLocal';
import { resolveUploadFile } from '../utils/stagedUpload';

export type LocalReprocessStoreResult =
  | { ok: true; chapters: number }
  | { ok: false; error: string };

/** Validate and save locally recognized panels into an uploaded comic's stored chapter files. */
export async function applyLocalReprocess(
  seriesDir: string,
  manifestRecord: Record<string, unknown>,
  rawChapters: unknown,
  options: { updatedAt?: number; now?: string } = {},
): Promise<LocalReprocessStoreResult> {
  const summaries = (Array.isArray(manifestRecord.chapters) ? manifestRecord.chapters : [])
    .filter((chapter): chapter is Record<string, unknown> => Boolean(chapter && typeof chapter === 'object' && typeof (chapter as Record<string, unknown>).chapter_id === 'string'));
  const byId = new Map(summaries.map((summary) => [String(summary.chapter_id), summary]));
  const knownIds = new Set([...byId.keys()].filter((id) => CHAPTER_ID_RE.test(id)));
  const parsed = parseLocalReprocessChapters(rawChapters, knownIds);
  if (parsed.ok === false) return { ok: false, error: parsed.error };

  const updatedAt = options.updatedAt ?? Date.now();
  const updates: Array<{ summary: Record<string, unknown>; existing: Record<string, unknown>; input: LocalReprocessChapter }> = [];
  for (const input of parsed.chapters) {
    const summary = byId.get(input.chapter_id);
    if (!summary) continue;
    const chapterDir = resolveUploadFile(seriesDir, input.chapter_id);
    const dataPath = path.join(chapterDir, 'data.json');
    try {
      const existing = JSON.parse(await fs.readFile(dataPath, 'utf-8')) as Record<string, unknown>;
      updates.push({ summary, existing, input });
    } catch {
      // Leave a missing or damaged chapter alone rather than partially rewriting the comic.
    }
  }
  if (updates.length === 0) return { ok: false, error: 'The page images could not be loaded. Please try again.' };

  for (const { summary, existing, input } of updates) {
    const chapterDir = resolveUploadFile(seriesDir, input.chapter_id);
    const dataPath = path.join(chapterDir, 'data.json');
    const updated = {
      ...existing,
      panels: input.panels,
      panel_split_mode: input.panel_split_mode ?? existing.panel_split_mode ?? 'none',
      local_ocr: true,
      cloud_converted: false,
      updated_at: updatedAt,
    };
    await writeFileAtomic(dataPath, JSON.stringify(updated, null, 2));
    summary.panel_count = input.panels.length;
    summary.has_spaced_kana = input.panels.some((panel) => Array.isArray(panel.dialogues) && panel.dialogues.length > 0);
  }
  const updatedManifest = {
    ...manifestRecord,
    generated_at: options.now ?? new Date().toISOString(),
    chapters: summaries,
  };
  await writeFileAtomic(path.join(seriesDir, 'manifest.json'), JSON.stringify(updatedManifest, null, 2));
  return { ok: true, chapters: updates.length };
}
