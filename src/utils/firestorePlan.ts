import type { ChapterData, ChapterSummary, ReaderSettings, SeriesProgressRecord } from '../types/reader';
import { WORD_TYPE_IDS } from './wordTypes';

export const MAX_BATCH_OPS = 400;
export const MAX_INLINE_PANELS = 150;
export const MAX_INLINE_PANEL_BYTES = 250_000;
export const SCROLL_SYNC_MIN_DELTA_PX = 120;

const TRANSIENT_FIRESTORE_WRITE_CODES = new Set(['aborted', 'deadline-exceeded', 'unavailable']);

function firestoreErrorCode(error: unknown): string | null {
  if (!error || typeof error !== 'object' || !('code' in error)) return null;
  const code = String((error as { code: unknown }).code);
  return code.startsWith('firestore/') ? code.slice('firestore/'.length) : code;
}

/** Retry a safely replayable Firestore batch after short-lived service failures. */
export async function retryTransientFirestoreWrite<T>(
  operation: (attempt: number) => Promise<T>,
  options: { maxAttempts?: number; wait?: (milliseconds: number) => Promise<void> } = {}
): Promise<T> {
  const requestedAttempts = options.maxAttempts ?? 3;
  const maxAttempts = Number.isFinite(requestedAttempts)
    ? Math.max(1, Math.min(3, Math.floor(requestedAttempts)))
    : 3;
  const wait = options.wait ?? ((milliseconds: number) =>
    new Promise<void>((resolve) => setTimeout(resolve, milliseconds)));

  for (let attempt = 1; ; attempt += 1) {
    try {
      return await operation(attempt);
    } catch (error) {
      const code = firestoreErrorCode(error);
      if (attempt >= maxAttempts || !code || !TRANSIENT_FIRESTORE_WRITE_CODES.has(code)) {
        throw error;
      }
      await wait(200 * 2 ** (attempt - 1));
    }
  }
}

export interface PublishChapterInput extends ChapterSummary {
  fullPanels?: ChapterData['panels'];
}

export type PlannedPublishOp =
  | { kind: 'series'; seriesSlug: string }
  | { kind: 'chapterSummary'; seriesSlug: string; chapterId: string; chapter: PublishChapterInput; hasPanelsDoc: boolean }
  | { kind: 'chapterPanels'; seriesSlug: string; chapterId: string; panels: ChapterData['panels'] };

export function canStorePanelsDoc(panels: ChapterData['panels'] | undefined): panels is ChapterData['panels'] {
  if (!Array.isArray(panels) || panels.length === 0 || panels.length > MAX_INLINE_PANELS) {
    return false;
  }
  try {
    return JSON.stringify(panels).length < MAX_INLINE_PANEL_BYTES;
  } catch {
    return false;
  }
}

export function sanitizeDocId(val: string, fallback: string): string {
  const clean = val.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  return clean.length >= 1 ? clean : fallback;
}

/**
 * Plans chunked atomic Firestore writeBatch operations for publishing a series
 * alongside its lightweight chapter summaries and split chapterPanels documents.
 *
 * Guarantees:
 * - Batch 0 always begins with the parent series document write.
 * - A chapter's `chapterPanels` write is always co-located in the same batch as
 *   its `chapterSummary` write (so `existsAfter` rules always pass atomically).
 * - Every batch contains at most `maxOpsPerBatch` operations (default 400 < 500 limit).
 */
export function planSeriesPublishBatches(params: {
  seriesSlug: string;
  chapters: PublishChapterInput[];
  maxOpsPerBatch?: number;
}): PlannedPublishOp[][] {
  const maxOps = Math.max(3, Math.min(MAX_BATCH_OPS, params.maxOpsPerBatch ?? MAX_BATCH_OPS));
  const batches: PlannedPublishOp[][] = [[{ kind: 'series', seriesSlug: params.seriesSlug }]];
  const seenChapterIds = new Set<string>();

  for (const ch of params.chapters) {
    const chId = sanitizeDocId(ch.chapter_id, `chapter_${ch.chapter_number}`);
    if (seenChapterIds.has(chId)) continue;
    seenChapterIds.add(chId);

    const panelsCandidate = ch.fullPanels ?? ch.panels;
    const storePanels = canStorePanelsDoc(panelsCandidate);
    const opsNeeded = storePanels ? 2 : 1;

    let currentBatch = batches[batches.length - 1];
    if (currentBatch.length + opsNeeded > maxOps) {
      currentBatch = [];
      batches.push(currentBatch);
    }

    currentBatch.push({
      kind: 'chapterSummary',
      seriesSlug: params.seriesSlug,
      chapterId: chId,
      chapter: ch,
      hasPanelsDoc: storePanels,
    });

    if (storePanels) {
      currentBatch.push({
        kind: 'chapterPanels',
        seriesSlug: params.seriesSlug,
        chapterId: chId,
        panels: panelsCandidate,
      });
    }
  }

  return batches;
}

export function hasSettingsChanged(prev: ReaderSettings | null, next: ReaderSettings): boolean {
  if (!prev) return true;
  return (
    prev.fontSize !== next.fontSize ||
    prev.fontWeight !== next.fontWeight ||
    prev.translationScale !== next.translationScale ||
    prev.kanaReading !== next.kanaReading ||
    prev.wordSpacing !== next.wordSpacing ||
    prev.wordBoundaries !== next.wordBoundaries ||
    WORD_TYPE_IDS.some((type) => prev.wordTypeColours[type] !== next.wordTypeColours[type]) ||
    prev.pronunciationSize !== next.pronunciationSize ||
    prev.pronunciationStroke !== next.pronunciationStroke ||
    prev.lineHeight !== next.lineHeight ||
    prev.letterSpacing !== next.letterSpacing ||
    prev.fontFamily !== next.fontFamily ||
    prev.theme !== next.theme ||
    prev.showOriginalJp !== next.showOriginalJp ||
    prev.selectableText !== next.selectableText ||
    prev.showSpeakerLabels !== next.showSpeakerLabels ||
    prev.showRomaji !== next.showRomaji ||
    prev.showPronunciationGuide !== next.showPronunciationGuide ||
    prev.showIpa !== next.showIpa ||
    prev.showTranslation !== next.showTranslation ||
    prev.hideTranslationUntilTapped !== next.hideTranslationUntilTapped ||
    prev.wordRomaji !== next.wordRomaji ||
    prev.wordPronunciationGuide !== next.wordPronunciationGuide ||
    prev.wordIpa !== next.wordIpa ||
    prev.wordEnglish !== next.wordEnglish ||
    prev.sentenceRomaji !== next.sentenceRomaji ||
    prev.sentencePronunciationGuide !== next.sentencePronunciationGuide ||
    prev.sentenceIpa !== next.sentenceIpa ||
    prev.sentenceEnglish !== next.sentenceEnglish ||
    prev.panelSwipeNext !== next.panelSwipeNext ||
    prev.panelZoomToBubble !== next.panelZoomToBubble ||
    prev.panelKeepControls !== next.panelKeepControls ||
    prev.ttsVoice !== next.ttsVoice ||
    prev.ttsRate !== next.ttsRate ||
    prev.readerLanguage !== next.readerLanguage ||
    prev.menusInEnglish !== next.menusInEnglish ||
    prev.letters !== next.letters ||
    prev.panelOrder !== next.panelOrder ||
    prev.pageLayout !== next.pageLayout ||
    prev.pageFit !== next.pageFit
  );
}

/**
 * The account's settings, with what the reader changed on this device since `before`. The account may
 * answer seconds after the comic opened, and must not undo a change made in the meantime.
 */
export function keepRecentSettings(before: ReaderSettings, now: ReaderSettings, account: ReaderSettings): ReaderSettings {
  const changed = Object.entries(now).filter(([key, value]) => key !== 'wordTypeColours' && value !== before[key as keyof ReaderSettings]);
  const wordTypeColours = { ...account.wordTypeColours };
  for (const type of WORD_TYPE_IDS) {
    const colour = now.wordTypeColours[type];
    if (colour === before.wordTypeColours[type]) continue;
    if (colour) wordTypeColours[type] = colour;
    else delete wordTypeColours[type];
  }
  return { ...account, ...Object.fromEntries(changed), wordTypeColours };
}

export function shouldSyncProgressToCloud(
  prev: SeriesProgressRecord | null | undefined,
  next: SeriesProgressRecord,
  forceImmediate: boolean
): boolean {
  if (!prev) return true;
  if (prev.lastChapterId !== next.lastChapterId) return true;
  if ((prev.panelId ?? '') !== (next.panelId ?? '')) return true;
  if (prev.readChapters.length !== next.readChapters.length) return true;
  for (let i = 0; i < next.readChapters.length; i += 1) {
    if (prev.readChapters[i] !== next.readChapters[i]) return true;
  }
  const scrollDelta = Math.abs((next.scrollY || 0) - (prev.scrollY || 0));
  if (forceImmediate) {
    return scrollDelta > 0;
  }
  return scrollDelta >= SCROLL_SYNC_MIN_DELTA_PX;
}

export function mergePaginatedById<T extends { id: string }>(existing: T[], incoming: T[]): T[] {
  if (existing.length === 0) return [...incoming];
  if (incoming.length === 0) return [...existing];
  const seen = new Set(existing.map((item) => item.id));
  const merged = [...existing];
  for (const item of incoming) {
    if (!seen.has(item.id)) {
      seen.add(item.id);
      merged.push(item);
    }
  }
  return merged;
}

export function isFirestoreIndexError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const code = (error as { code?: unknown }).code;
  const message = error instanceof Error ? error.message : String((error as { message?: unknown }).message ?? '');
  return (
    code === 'failed-precondition' ||
    message.toLowerCase().includes('requires an index') ||
    message.toLowerCase().includes('failed-precondition')
  );
}

export function isFirestoreNotFoundError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const code = (error as { code?: unknown }).code;
  const message = error instanceof Error ? error.message : String((error as { message?: unknown }).message ?? '');
  return code === 'not-found' || message.toLowerCase().includes('no document to update');
}

export function isFirestorePermissionDeniedError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const code = (error as { code?: unknown }).code;
  const message = error instanceof Error ? error.message : String((error as { message?: unknown }).message ?? '');
  return code === 'permission-denied' || message.toLowerCase().includes('missing or insufficient permissions');
}

export const MAX_IN_QUERY_IDS = 30;

/**
 * Splits a list of unique document IDs into bounded chunks suitable for Firestore
 * `where(documentId(), 'in', chunk)` queries (max 30 values per `in` clause).
 */
export function chunkUniqueIds(ids: readonly string[], chunkSize = MAX_IN_QUERY_IDS): string[][] {
  const safeSize = Math.max(1, Math.min(MAX_IN_QUERY_IDS, Math.floor(chunkSize)));
  const unique: string[] = [];
  const seen = new Set<string>();
  for (const id of ids) {
    if (id && !seen.has(id)) {
      seen.add(id);
      unique.push(id);
    }
  }
  const chunks: string[][] = [];
  for (let i = 0; i < unique.length; i += safeSize) {
    chunks.push(unique.slice(i, i + safeSize));
  }
  return chunks;
}


/**
 * Creates or updates documents in the order the reader made the changes. Without a connection no
 * write is answered until the reader is online again, so the next write must not wait for that answer.
 */
export class UpsertQueue {
  /** Counts the writes of each path, so that an old write can tell that a newer one follows it. */
  private readonly turns = new Map<string, number>();

  /** `existing` holds the paths whose document exists, or will exist once the queued writes are sent. */
  constructor(private readonly existing: Set<string>) {}

  private nextTurn(path: string): number {
    const turn = (this.turns.get(path) ?? 0) + 1;
    this.turns.set(path, turn);
    return turn;
  }

  /** Call this when a delete is queued: the next save must create the document again. */
  deleted(path: string): void {
    this.nextTurn(path);
    this.existing.delete(path);
  }

  async upsert(
    path: string,
    write: { create: () => Promise<void>; update: () => Promise<void> },
    preferCreate: boolean
  ): Promise<void> {
    const turn = this.nextTurn(path);
    const isLatest = () => this.turns.get(path) === turn;
    const create = () => {
      this.existing.add(path);
      return write.create();
    };

    if (preferCreate && !this.existing.has(path)) {
      try {
        return await create();
      } catch (err) {
        // The rules refuse to create a document that an earlier session already made.
        if (!isFirestorePermissionDeniedError(err)) {
          if (isLatest()) this.existing.delete(path);
          throw err;
        }
      }
      // A newer write is already queued as an update. Sending this one after it would roll it back.
      if (!isLatest()) return;
    }

    try {
      await write.update();
      if (isLatest()) this.existing.add(path);
    } catch (err) {
      if (!isLatest()) return;
      this.existing.delete(path);
      if (!isFirestoreNotFoundError(err)) throw err;
      await create();
    }
  }
}
