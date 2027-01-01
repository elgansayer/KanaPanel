import {
  readScopedStorage,
  removeScopedStorage,
  writeScopedStorage,
  type StorageLike,
} from './profileStorage';

export const READING_HISTORY_STORAGE_KEY = 'kanapanel.reading_history.v1';
export const MAX_HISTORY_ENTRIES = 500;
export const MAX_COMPLETIONS_PER_ENTRY = 50;

export interface ReadingHistoryEntry {
  seriesSlug: string;
  chapterId: string;
  /** Every completion time in epoch milliseconds, oldest first. */
  completions: number[];
}

export type SessionEventKind =
  | 'open'
  | 'page'
  | 'panel'
  | 'chapter'
  | 'speak-start'
  | 'speak-stop'
  | 'hidden'
  | 'visible';

export interface SessionEvent {
  at: number;
  kind: SessionEventKind;
}

export interface SessionSummary {
  chaptersCompleted: number;
  pagesReached: number;
  panelsReached: number;
  activeMs: number;
  readAloudMs: number;
  breaks: number;
}

const VALID_EVENT_KINDS = new Set<SessionEventKind>([
  'open',
  'page',
  'panel',
  'chapter',
  'speak-start',
  'speak-stop',
  'hidden',
  'visible',
]);

function cleanId(value: unknown): string {
  return typeof value === 'string' ? value.trim().slice(0, 128) : '';
}

function cleanCompletions(raw: unknown): number[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<number>();
  const out: number[] = [];
  for (const item of raw) {
    if (typeof item !== 'number' || !Number.isFinite(item) || item < 0) continue;
    if (seen.has(item)) continue;
    seen.add(item);
    out.push(item);
  }
  out.sort((a, b) => a - b);
  return out.slice(0, MAX_COMPLETIONS_PER_ENTRY);
}

/**
 * Parses stored or untrusted reading history without ever throwing.
 * Stores only series slugs, chapter ids and completion timestamps.
 */
export function sanitizeReadingHistory(raw: unknown): ReadingHistoryEntry[] {
  if (!Array.isArray(raw)) return [];
  const out: ReadingHistoryEntry[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const seriesSlug = cleanId(obj.seriesSlug);
    const chapterId = cleanId(obj.chapterId);
    if (!seriesSlug || !chapterId) continue;
    out.push({
      seriesSlug,
      chapterId,
      completions: cleanCompletions(obj.completions),
    });
    if (out.length >= MAX_HISTORY_ENTRIES) break;
  }
  return out;
}

/**
 * Records a chapter completion, appending a reread without rewriting earlier dates.
 * A timestamp that is not newer than the last recorded completion is ignored.
 */
export function recordCompletion(
  entries: ReadingHistoryEntry[],
  seriesSlug: string,
  chapterId: string,
  at: number
): ReadingHistoryEntry[] {
  const cleanSlug = cleanId(seriesSlug);
  const cleanChapter = cleanId(chapterId);
  const sanitized = sanitizeReadingHistory(entries);
  if (!cleanSlug || !cleanChapter || !Number.isFinite(at) || at < 0) {
    return sanitized;
  }

  let found = false;
  const next = sanitized.map((entry) => {
    if (entry.seriesSlug !== cleanSlug || entry.chapterId !== cleanChapter) {
      return { ...entry, completions: [...entry.completions] };
    }
    found = true;
    const last = entry.completions[entry.completions.length - 1];
    if (last !== undefined && at <= last) return { ...entry, completions: [...entry.completions] };
    if (entry.completions.length >= MAX_COMPLETIONS_PER_ENTRY) {
      return { ...entry, completions: [...entry.completions] };
    }
    return { ...entry, completions: [...entry.completions, at].sort((a, b) => a - b) };
  });

  if (!found && next.length < MAX_HISTORY_ENTRIES) {
    next.push({ seriesSlug: cleanSlug, chapterId: cleanChapter, completions: [at] });
  }
  return next;
}

/**
 * Summarizes one reading session from timestamped events.
 * Time while hidden is never counted; gaps longer than `longBreakMs` are breaks
 * and are excluded from active and read-aloud time.
 */
export function summarizeSession(
  events: SessionEvent[],
  options: { longBreakMs: number }
): SessionSummary {
  const summary: SessionSummary = {
    chaptersCompleted: 0,
    pagesReached: 0,
    panelsReached: 0,
    activeMs: 0,
    readAloudMs: 0,
    breaks: 0,
  };
  if (!Array.isArray(events)) return summary;

  const longBreakMs =
    options && typeof options.longBreakMs === 'number' && Number.isFinite(options.longBreakMs) && options.longBreakMs >= 0
      ? options.longBreakMs
      : 0;

  const valid: SessionEvent[] = [];
  for (const event of events) {
    if (!event || typeof event !== 'object') continue;
    const { at, kind } = event as { at?: unknown; kind?: unknown };
    if (typeof at !== 'number' || !Number.isFinite(at) || at < 0) continue;
    if (typeof kind !== 'string' || !VALID_EVENT_KINDS.has(kind as SessionEventKind)) continue;
    valid.push({ at, kind: kind as SessionEventKind });
  }
  valid.sort((a, b) => a.at - b.at);

  let hidden = false;
  let speaking = false;
  let previousAt: number | null = null;
  for (const event of valid) {
    if (previousAt !== null) {
      const gap = event.at - previousAt;
      if (gap > 0 && !hidden) {
        if (gap > longBreakMs) {
          summary.breaks += 1;
        } else {
          summary.activeMs += gap;
          if (speaking) summary.readAloudMs += gap;
        }
      }
    }
    previousAt = event.at;
    switch (event.kind) {
      case 'hidden':
        hidden = true;
        break;
      case 'visible':
        hidden = false;
        break;
      case 'speak-start':
        speaking = true;
        break;
      case 'speak-stop':
        speaking = false;
        break;
      case 'chapter':
        summary.chaptersCompleted += 1;
        break;
      case 'page':
        summary.pagesReached += 1;
        break;
      case 'panel':
        summary.panelsReached += 1;
        break;
      default:
        break;
    }
  }
  return summary;
}

/** Reads local history only when the reader opted in; returns [] otherwise. */
export function loadReadingHistory(
  storage: StorageLike | null | undefined,
  profileId: string,
  enabled: boolean
): ReadingHistoryEntry[] {
  if (!enabled || !storage) return [];
  const raw = readScopedStorage(storage, READING_HISTORY_STORAGE_KEY, profileId);
  if (!raw) return [];
  try {
    return sanitizeReadingHistory(JSON.parse(raw));
  } catch {
    return [];
  }
}

/** Writes local history only when the reader opted in. */
export function saveReadingHistory(
  storage: StorageLike | null | undefined,
  profileId: string,
  enabled: boolean,
  entries: ReadingHistoryEntry[]
): void {
  if (!enabled || !storage) return;
  writeScopedStorage(
    storage,
    READING_HISTORY_STORAGE_KEY,
    profileId,
    JSON.stringify(sanitizeReadingHistory(entries))
  );
}

export function clearReadingHistory(
  storage: StorageLike | null | undefined,
  profileId: string
): void {
  if (!storage) return;
  removeScopedStorage(storage, READING_HISTORY_STORAGE_KEY, profileId);
}
