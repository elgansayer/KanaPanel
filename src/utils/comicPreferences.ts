import { sanitizeDocId } from './firestorePlan';
import { readScopedStorage, writeScopedStorage, type StorageLike } from './profileStorage';

export const COMIC_PREFERENCES_STORAGE_KEY = 'kanapanel.comic_preferences.v1';
export const MAX_COMIC_PREFERENCES = 500;

export type ComicViewMode = 'stream' | 'panel-lab' | 'whole-page';
export type ComicFit = 'whole' | 'fill';

export interface ComicPreferences {
  viewMode?: ComicViewMode;
  fit?: ComicFit;
  showTranslation?: boolean;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Keeps only the known preference keys with allowed values.
 * Unknown keys and wrong-typed values are dropped; never throws.
 */
export function sanitizeComicPreferences(raw: unknown): ComicPreferences {
  if (!isPlainObject(raw)) return {};
  const result: ComicPreferences = {};
  try {
    if (raw.viewMode === 'stream' || raw.viewMode === 'panel-lab' || raw.viewMode === 'whole-page') {
      result.viewMode = raw.viewMode;
    }
    if (raw.fit === 'whole' || raw.fit === 'fill') {
      result.fit = raw.fit;
    }
    if (typeof raw.showTranslation === 'boolean') {
      result.showTranslation = raw.showTranslation;
    }
  } catch {
    return {};
  }
  return result;
}

function sanitizeSlug(slug: unknown): string {
  try {
    return sanitizeDocId(String(slug ?? ''), '');
  } catch {
    return '';
  }
}

function hasPreferences(prefs: ComicPreferences): boolean {
  return Object.keys(prefs).length > 0;
}

/**
 * Reads the profile-scoped map of `series_slug -> ComicPreferences`.
 * Corrupt or non-object JSON returns `{}`.
 */
export function loadComicPreferences(
  storage: StorageLike | null | undefined,
  profileId: string
): Record<string, ComicPreferences> {
  const raw = readScopedStorage(storage, COMIC_PREFERENCES_STORAGE_KEY, profileId);
  if (!raw) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return {};
  }
  if (!isPlainObject(parsed)) return {};

  const result: Record<string, ComicPreferences> = {};
  try {
    for (const key of Object.keys(parsed)) {
      const slug = sanitizeSlug(key);
      if (!slug) continue;
      const prefs = sanitizeComicPreferences(parsed[key]);
      if (!hasPreferences(prefs)) continue;
      result[slug] = prefs;
    }
  } catch {
    return {};
  }
  return result;
}

/**
 * Writes the map after sanitising slugs and values, dropping empty entries,
 * and keeping only the newest `MAX_COMIC_PREFERENCES` comics.
 */
export function saveComicPreferences(
  storage: StorageLike | null | undefined,
  profileId: string,
  bySlug: Record<string, ComicPreferences>
): void {
  const sanitized: Record<string, ComicPreferences> = {};
  if (isPlainObject(bySlug)) {
    try {
      for (const key of Object.keys(bySlug)) {
        const slug = sanitizeSlug(key);
        if (!slug) continue;
        const prefs = sanitizeComicPreferences(bySlug[key]);
        if (!hasPreferences(prefs)) continue;
        // Re-insert so an updated slug is treated as the newest entry.
        delete sanitized[slug];
        sanitized[slug] = prefs;
      }
    } catch {
      // Fall through with whatever was sanitised so far.
    }
  }

  const keys = Object.keys(sanitized);
  const kept = keys.length > MAX_COMIC_PREFERENCES ? keys.slice(-MAX_COMIC_PREFERENCES) : keys;
  const capped: Record<string, ComicPreferences> = {};
  for (const key of kept) {
    capped[key] = sanitized[key];
  }

  writeScopedStorage(storage, COMIC_PREFERENCES_STORAGE_KEY, profileId, JSON.stringify(capped));
}

/**
 * Sets (or resets, with `null` or an empty sanitised change) one comic's
 * preferences. A reset removes only that comic's entry.
 */
export function setComicPreference(
  storage: StorageLike | null | undefined,
  profileId: string,
  seriesSlug: string,
  change: ComicPreferences | null
): void {
  const slug = sanitizeSlug(seriesSlug);
  if (!slug) return;
  const bySlug = loadComicPreferences(storage, profileId);
  const prefs = change === null ? {} : sanitizeComicPreferences(change);
  if (!hasPreferences(prefs)) {
    delete bySlug[slug];
  } else {
    // Move the slug to the end so it counts as the newest entry.
    delete bySlug[slug];
    bySlug[slug] = prefs;
  }
  saveComicPreferences(storage, profileId, bySlug);
}

function lookup(bySlug: Record<string, ComicPreferences> | null | undefined, seriesSlug: string): ComicPreferences {
  if (!isPlainObject(bySlug)) return {};
  const slug = sanitizeSlug(seriesSlug);
  if (!slug) return {};
  if (!Object.prototype.hasOwnProperty.call(bySlug, slug)) return {};
  return sanitizeComicPreferences((bySlug as Record<string, unknown>)[slug]);
}

export function resolveComicViewMode(
  bySlug: Record<string, ComicPreferences>,
  seriesSlug: string,
  usual: ComicViewMode
): ComicViewMode {
  const prefs = lookup(bySlug, seriesSlug);
  return prefs.viewMode ?? usual;
}

export function resolveComicFit(
  bySlug: Record<string, ComicPreferences>,
  seriesSlug: string,
  usual: ComicFit
): ComicFit {
  const prefs = lookup(bySlug, seriesSlug);
  return prefs.fit ?? usual;
}

export function resolveComicShowTranslation(
  bySlug: Record<string, ComicPreferences>,
  seriesSlug: string,
  usual: boolean
): boolean {
  const prefs = lookup(bySlug, seriesSlug);
  return prefs.showTranslation ?? usual;
}
