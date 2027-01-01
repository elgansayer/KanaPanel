import type { ChapterData, ChapterSummary, PanelData } from '../types/reader';
import { repairPanels } from './chapterShape';
import { t } from '../i18n/messages';
import { chapterVolume } from './uploadSuggestions';

/**
 * Extracts a numeric index from chapter/panel IDs like "chapter_0015" or "ch0001_p003".
 */
export function extractTrailingNumber(value: string | undefined): number {
  if (!value) return Number.MAX_SAFE_INTEGER;
  const match = value.match(/(\d+)(?!.*\d)/);
  if (!match) return Number.MAX_SAFE_INTEGER;
  const parsed = Number.parseInt(match[1], 10);
  return Number.isFinite(parsed) ? parsed : Number.MAX_SAFE_INTEGER;
}

/**
 * Extracts the real Japanese episode number from publisher titles like "[第15話] サンプル作品" or "第290話".
 * Returns null for special illustrations / bonus chapters (e.g. "[年賀イラスト]", "[番外編]").
 */
export function parseEpisodeNumberFromTitle(title: string | undefined): number | null {
  if (!title) return null;
  const match = title.match(/第\s*(\d+)\s*[話撃幕章]/);
  if (!match) return null;
  const n = Number.parseInt(match[1], 10);
  return Number.isFinite(n) ? n : null;
}

/**
 * Formats a clear, honest chapter badge label so publisher gaps (like a series jumping from Ep. 5 to Ep. 15)
 * never contradict the Japanese title.
 */
export function formatChapterOrderLabel(ch: Pick<ChapterSummary, 'chapter_number' | 'title'>): string {
  const realEp = parseEpisodeNumberFromTitle(ch.title);
  if (realEp !== null && realEp !== ch.chapter_number) {
    return t('Ep. {episode} (#{number})', { episode: realEp, number: ch.chapter_number });
  }
  if (realEp !== null) {
    return t('Ep. {episode}', { episode: realEp });
  }
  return t('Extra #{number}', { number: ch.chapter_number });
}

/**
 * Strict deterministic chapter ordering comparator:
 * 1. Volume, when present
 * 2. Finite chapter_number ascending
 * 3. Numeric suffix and lexicographic chapter_id ascending
 */
export function compareChapters(a: ChapterSummary, b: ChapterSummary): number {
  const volumeOrder = (chapterVolume(a.chapter_id) ?? 0) - (chapterVolume(b.chapter_id) ?? 0);
  if (volumeOrder !== 0) return volumeOrder;
  const numA = typeof a.chapter_number === 'number' && Number.isFinite(a.chapter_number)
    ? a.chapter_number
    : extractTrailingNumber(a.chapter_id);
  const numB = typeof b.chapter_number === 'number' && Number.isFinite(b.chapter_number)
    ? b.chapter_number
    : extractTrailingNumber(b.chapter_id);

  if (numA !== numB) return numA - numB;

  const idNumA = extractTrailingNumber(a.chapter_id);
  const idNumB = extractTrailingNumber(b.chapter_id);
  if (idNumA !== idNumB) return idNumA - idNumB;

  return a.chapter_id.localeCompare(b.chapter_id);
}

/**
 * Strict deterministic panel/page ordering comparator:
 * 1. page_number ascending (falling back to page number parsed from panel_id)
 * 2. panel_index ascending (falling back to trailing number in panel_id)
 * 3. Original index ascending (stable)
 */
export function sortPanelsInReadingOrder(panels: PanelData[]): PanelData[] {
  if (!Array.isArray(panels) || panels.length === 0) return [];

  const decorated = panels
    .filter((p): p is PanelData => Boolean(p && typeof p === 'object' && typeof p.image_url === 'string'))
    .map((panel, originalIdx) => {
      const pageFromId = panel.panel_id?.match(/page_(\d+)/i)?.[1];
      const pageNum =
        typeof panel.page_number === 'number' && Number.isFinite(panel.page_number)
          ? panel.page_number
          : pageFromId
          ? Number.parseInt(pageFromId, 10)
          : originalIdx + 1;

      const panelIdx =
        typeof panel.panel_index === 'number' && Number.isFinite(panel.panel_index)
          ? panel.panel_index
          : extractTrailingNumber(panel.panel_id);

      return { panel, pageNum, panelIdx, originalIdx };
    });

  decorated.sort((a, b) => {
    if (a.pageNum !== b.pageNum) return a.pageNum - b.pageNum;
    if (a.panelIdx !== b.panelIdx) return a.panelIdx - b.panelIdx;
    return a.originalIdx - b.originalIdx;
  });

  return decorated.map((entry) => ({
    ...entry.panel,
    dialogues: Array.isArray(entry.panel.dialogues) ? entry.panel.dialogues : [],
  }));
}

/**
 * Normalizes a loaded ChapterData object: panels are strictly ordered by page & panel index, and every
 * field that is shown has the right type.
 */
export function normalizeChapterData(chapter: ChapterData): ChapterData {
  return {
    ...chapter,
    ...(typeof chapter.title !== 'string' && { title: `Chapter ${extractTrailingNumber(chapter.chapter_id)}` }),
    ...(typeof chapter.title_kana !== 'string' && { title_kana: undefined }),
    panels: sortPanelsInReadingOrder(repairPanels(chapter.panels, chapter.chapter_id)),
  };
}

/** Whether `remote` is a newer copy of `local` whose panels, text or bubble positions really differ. */
export function isNewerChapter(remote: ChapterData, local: ChapterData): boolean {
  if ((remote.updated_at ?? 0) <= (local.updated_at ?? 0)) return false;
  const content = (chapter: ChapterData) =>
    JSON.stringify(
      chapter.panels.map((p) => [
        p.image_url,
        p.dialogues.map((d) => [
          d.original_jp,
          d.spaced_kana,
          d.word_boundaries ?? null,
          d.bbox ?? null,
          d.lang ?? null,
          d.speaker_id ?? null,
          d.reader_edited ?? false,
          d.reader_added ?? false,
          d.ocr_original_jp ?? null,
          d.ocr_spaced_kana ?? null,
          d.edit_conflict ?? false,
          d.conflict_original_jp ?? null,
          d.conflict_spaced_kana ?? null,
        ]),
      ])
    );
  return content(remote) !== content(local);
}

function normalizeSourceUri(uri: string | undefined): string {
  if (!uri) return '';
  return uri.trim().replace(/\/+$/, '').toLowerCase();
}

function scoreChapterCandidate(ch: ChapterSummary): number {
  const isRealPublisherChapter = Boolean(ch.source_uri && ch.source_uri.startsWith('https://'));
  const hasFullPages = (ch.panel_count ?? 0) >= 6;
  const hasSpacedKana = ch.has_spaced_kana !== false;
  const hasInlinePanels = Boolean(ch.panels && ch.panels.length > 0);
  const isDemoStub = !isRealPublisherChapter && !hasFullPages && (ch.panel_count ?? 0) <= 4;

  let score = 0;
  if (isRealPublisherChapter) score += 10;
  if (hasFullPages) score += 6;
  if (hasSpacedKana && !isDemoStub) score += 8;
  else if (hasSpacedKana) score += 1;
  if (hasInlinePanels && !isDemoStub) score += 3;
  return score;
}

/**
 * Merges chapter lists from multiple sources (bundled manifest, Firestore gallery,
 * live scraped manifest, local uploads) without duplicates, ensuring:
 * - Full real publisher chapters are never overwritten by tiny demo stubs
 * - Cloud/pipeline spaced-kana versions win over raw live-scraped versions of the same real chapter
 * - Final output is strictly sorted in chronological chapter order
 */
export function mergeChaptersLists(lists: ChapterSummary[][]): ChapterSummary[] {
  const byKey = new Map<string, ChapterSummary>();
  const uriToKey = new Map<string, string>();

  for (const list of lists) {
    if (!Array.isArray(list)) continue;
    for (const ch of list) {
      if (!ch || typeof ch.chapter_id !== 'string' || !ch.chapter_id.trim()) continue;

      // A whole-book source link is common across uploaded chapters and volumes.
      const normUri = chapterVolume(ch.chapter_id) ? '' : normalizeSourceUri(ch.source_uri);
      const mappedKey = (normUri && uriToKey.get(normUri)) || ch.chapter_id;
      const existing = byKey.get(mappedKey);

      if (!existing) {
        byKey.set(ch.chapter_id, ch);
        if (normUri) uriToKey.set(normUri, ch.chapter_id);
      } else {
        const incomingScore = scoreChapterCandidate(ch);
        const existingScore = scoreChapterCandidate(existing);

        if (incomingScore > existingScore) {
          byKey.set(mappedKey, {
            ...existing,
            ...ch,
            chapter_id: existing.chapter_id,
            chapter_number: ch.chapter_number || existing.chapter_number,
            source_uri: ch.source_uri || existing.source_uri,
          });
        } else if (!existing.source_uri && ch.source_uri) {
          byKey.set(mappedKey, {
            ...existing,
            source_uri: ch.source_uri,
          });
        }
        if (normUri) uriToKey.set(normUri, mappedKey);
      }
    }
  }

  return Array.from(byKey.values()).sort(compareChapters);
}
