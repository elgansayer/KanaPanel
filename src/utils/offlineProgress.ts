import type { SeriesProgressRecord } from '../types/reader';
import { readScopedStorage, writeScopedStorage, type StorageLike } from './profileStorage';
import { progressRevision, sanitizePanelPlace, sanitizeReadChapters } from './readerState';

export const OFFLINE_PROGRESS_STORAGE_KEY = 'kanapanel.offline_progress.v1';

type PendingPlace = {
  id: string;
  expectedRevision: string | null;
  record: SeriesProgressRecord;
};

const slugPattern = /^[a-z0-9-]{2,80}$/;
const isRevision = (value: unknown): value is string | null =>
  value === null || (typeof value === 'string' && value.length > 0 && value.length <= 128);

function load(storage: StorageLike, profileId: string) {
  const revisions = new Map<string, string | null>();
  const pending = new Map<string, PendingPlace>();
  try {
    const data = JSON.parse(readScopedStorage(storage, OFFLINE_PROGRESS_STORAGE_KEY, profileId) ?? '{}');
    for (const [slug, value] of Object.entries(data?.revisions ?? {})) {
      if (slugPattern.test(slug) && isRevision(value)) revisions.set(slug, value);
    }
    for (const [slug, value] of Object.entries(data?.pending ?? {})) {
      const item = value as PendingPlace | null;
      if (!slugPattern.test(slug) || !item || typeof item.id !== 'string' || item.id.length > 80 ||
          !isRevision(item.expectedRevision) || !item.record || typeof item.record.lastChapterId !== 'string' ||
          !item.record.lastChapterId || item.record.lastChapterId.length > 128) continue;
      const { record } = item;
      pending.set(slug, {
        id: item.id,
        expectedRevision: item.expectedRevision,
        record: {
          seriesSlug: slug,
          lastChapterId: record.lastChapterId,
          scrollY: typeof record.scrollY === 'number' && Number.isFinite(record.scrollY) ? record.scrollY : 0,
          readChapters: sanitizeReadChapters(record.readChapters),
          ...(typeof record.updatedAt === 'number' && { updatedAt: record.updatedAt }),
          ...sanitizePanelPlace({ ...record }),
        },
      });
    }
  } catch {
    // An older or damaged local record never supplies an account revision.
  }
  return { revisions, pending };
}

function store(storage: StorageLike, profileId: string, state: ReturnType<typeof load>): void {
  writeScopedStorage(storage, OFFLINE_PROGRESS_STORAGE_KEY, profileId, JSON.stringify({
    revisions: Object.fromEntries(state.revisions),
    pending: Object.fromEntries(state.pending),
  }));
}

export function rememberReadingRevision(storage: StorageLike, profileId: string, record: SeriesProgressRecord): void {
  const state = load(storage, profileId);
  const revision = progressRevision(record);
  if (state.revisions.get(record.seriesSlug) === revision) return;
  state.revisions.set(record.seriesSlug, revision);
  store(storage, profileId, state);
}

export function pendingReadingPlaces(storage: StorageLike, profileId: string): ReadonlyMap<string, PendingPlace> {
  return load(storage, profileId).pending;
}

/** A newer unsent position still belongs to the revision on which the reader was working. */
export function queueReadingPlace(storage: StorageLike, profileId: string, record: SeriesProgressRecord): PendingPlace {
  const state = load(storage, profileId);
  const previous = state.pending.get(record.seriesSlug);
  const entry = {
    id: crypto.randomUUID(),
    expectedRevision: previous ? previous.expectedRevision : state.revisions.get(record.seriesSlug) ?? null,
    record,
  };
  state.pending.set(record.seriesSlug, entry);
  store(storage, profileId, state);
  return entry;
}

/** Only acknowledge related work. A conflict never moves an older local place to a new revision. */
export function settleReadingPlace(
  storage: StorageLike, profileId: string, attempted: PendingPlace, applied: boolean, current: SeriesProgressRecord,
): void {
  const state = load(storage, profileId);
  const slug = attempted.record.seriesSlug;
  const revision = progressRevision(current);
  const pending = state.pending.get(slug);
  if (pending?.expectedRevision === attempted.expectedRevision) {
    if (pending.id === attempted.id || !applied) state.pending.delete(slug);
    else state.pending.set(slug, { ...pending, expectedRevision: revision });
  }
  state.revisions.set(slug, revision);
  store(storage, profileId, state);
}
