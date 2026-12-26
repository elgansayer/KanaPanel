import type { LanguageIslandItem, MangaBookmark, ReadingProgress, SeriesEntry, SeriesProgressRecord } from '../types/reader';
import { sanitizeReadChapters } from './readerState';

/** What a reader made in one profile on this device. */
export interface ProfileData {
  words: LanguageIslandItem[];
  bookmarks: MangaBookmark[];
  /** By series slug. */
  places: Record<string, SeriesProgressRecord>;
  lastPlace: ReadingProgress | null;
  comics: SeriesEntry[];
}

export function hasProfileData(data: ProfileData): boolean {
  return Boolean(
    data.words.length || data.bookmarks.length || data.comics.length || data.lastPlace || Object.keys(data.places).length
  );
}

/** The newest place, with the chapters that were read in either copy. `mine` wins when the times are equal. */
export function mergePlace(theirs: SeriesProgressRecord | null | undefined, mine: SeriesProgressRecord): SeriesProgressRecord {
  if (!theirs) return mine;
  const isMineNewer = !theirs.lastChapterId || (mine.lastChapterId && (mine.updatedAt ?? 0) >= (theirs.updatedAt ?? 0));
  return {
    ...(isMineNewer ? mine : theirs),
    readChapters: sanitizeReadChapters([...theirs.readChapters, ...mine.readChapters]),
  };
}

function newestById<T extends { id: string; savedAt: number }>(...lists: T[][]): T[] {
  const byId = new Map<string, T>();
  for (const item of lists.flat()) {
    const other = byId.get(item.id);
    if (!other || item.savedAt > other.savedAt) byId.set(item.id, item);
  }
  return [...byId.values()].sort((a, b) => b.savedAt - a.savedAt);
}

/**
 * Adds what the reader made without an account to the account's profile: the newest wins, nothing is
 * doubled. Merging the same data again changes nothing, so it may be stopped and repeated.
 */
export function mergeGuestProfile(account: ProfileData, guest: ProfileData): ProfileData {
  const places = { ...account.places };
  for (const [slug, place] of Object.entries(guest.places)) places[slug] = mergePlace(places[slug], place);
  const known = new Set(account.comics.map((s) => s.series_slug));
  return {
    words: newestById(account.words, guest.words),
    bookmarks: newestById(account.bookmarks, guest.bookmarks),
    places,
    lastPlace:
      guest.lastPlace && guest.lastPlace.updatedAt >= (account.lastPlace?.updatedAt ?? 0) ? guest.lastPlace : account.lastPlace,
    comics: [...account.comics, ...guest.comics.filter((s) => !known.has(s.series_slug))],
  };
}
