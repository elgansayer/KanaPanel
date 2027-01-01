import type { SeriesProgressRecord } from '../types/reader';
import { canApplyProgressWrite, sanitizePanelPlace, sanitizeReadChapters } from './readerState';

export interface PendingAccountProgress {
  expectedRevision: string | null;
  record: SeriesProgressRecord;
}

export function parsePendingProgress(raw: string | null): Record<string, PendingAccountProgress> {
  if (!raw) return {};
  try {
    const entries: unknown = JSON.parse(raw);
    if (!entries || typeof entries !== 'object' || Array.isArray(entries)) return {};
    return Object.fromEntries(Object.entries(entries).slice(-200).flatMap(([slug, item]) => {
      if (!/^[a-z0-9-]{2,80}$/.test(slug) || !item || typeof item !== 'object') return [];
      const { expectedRevision, record } = item as PendingAccountProgress;
      if (expectedRevision !== null && (typeof expectedRevision !== 'string' || !expectedRevision || expectedRevision.length > 160)) return [];
      if (!record || typeof record.lastChapterId !== 'string' || !record.lastChapterId) return [];
      return [[slug, { expectedRevision, record: {
        seriesSlug: slug,
        lastChapterId: record.lastChapterId,
        scrollY: typeof record.scrollY === 'number' && Number.isFinite(record.scrollY) ? record.scrollY : 0,
        readChapters: sanitizeReadChapters(record.readChapters),
        ...sanitizePanelPlace({ ...record }),
      } }]];
    }));
  } catch {
    return {};
  }
}

/** A delayed local move resumes only while the account still has the exact position it was based on. */
export function pendingPlace(cloud: SeriesProgressRecord, pending: PendingAccountProgress | undefined): SeriesProgressRecord | undefined {
  if (!pending || !canApplyProgressWrite(pending.expectedRevision, cloud)) return;
  return { ...cloud, ...pending.record, readChapters: sanitizeReadChapters([...cloud.readChapters, ...pending.record.readChapters]) };
}
