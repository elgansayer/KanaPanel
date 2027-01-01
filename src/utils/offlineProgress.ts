import type { ReadingProgress, SeriesProgressRecord } from '../types/reader';
import { readScopedStorage, writeScopedStorage, type StorageLike } from './profileStorage';
import { progressRevision } from './readerState';

export const PROGRESS_REVISIONS_STORAGE_KEY = 'kanapanel.progress_revisions.v1';

function readRevisions(storage: StorageLike, profileId: string): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(readScopedStorage(storage, PROGRESS_REVISIONS_STORAGE_KEY, profileId) ?? '{}');
    return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
  } catch {
    return {};
  }
}

export function savedProgressRevision(storage: StorageLike, profileId: string, slug: string): string | undefined {
  const value = readRevisions(storage, profileId)[slug];
  return typeof value === 'string' && value !== 'legacy:unknown' && value.length > 0 && value.length <= 128 ? value : undefined;
}

export function rememberProgressRevision(storage: StorageLike, profileId: string, cloud: SeriesProgressRecord): void {
  const revision = progressRevision(cloud);
  if (!revision || revision === 'legacy:unknown') return;
  const revisions = readRevisions(storage, profileId);
  if (revisions[cloud.seriesSlug] === revision) return;
  writeScopedStorage(storage, PROGRESS_REVISIONS_STORAGE_KEY, profileId, JSON.stringify({ ...revisions, [cloud.seriesSlug]: revision }));
}

/** Resume a genuine offline move if the account still has the revision it was made from. */
export function resumeLocalPlace(
  here: ReadingProgress | null,
  cloud: SeriesProgressRecord,
  movedThisSession: boolean,
): SeriesProgressRecord {
  if (here?.seriesSlug !== cloud.seriesSlug) return cloud;
  const knownRevision = here.baseRevision && here.baseRevision !== 'legacy:unknown' ? here.baseRevision : undefined;
  if (knownRevision ? knownRevision !== progressRevision(cloud) : !movedThisSession || here.updatedAt <= (cloud.updatedAt ?? 0)) return cloud;
  return {
    ...cloud,
    lastChapterId: here.chapterId,
    scrollY: here.scrollY,
    panelId: here.panelId,
    panelNumber: here.panelNumber,
  };
}
