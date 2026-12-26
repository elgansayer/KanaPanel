import type { ChapterData } from '../types/reader';
import { makeFirestoreSafeId } from '../utils/gigaviewer';
import { readScopedStorage, scopedStorageKey } from '../utils/profileStorage';

/**
 * Chapters that the server converted, but that are not saved on this device yet. Converting them again
 * would use up another conversion, so the next try goes on from here.
 */
export const UNSAVED_CONVERSIONS_KEY = 'kanapanel.unsaved_conversions.v1';
const MAX_KEPT = 5;

export interface UnsavedConversion {
  id: string;
  chapter: ChapterData;
  manifestUrl: string;
}

/** The same files give the same ID, whatever title is entered. */
export function conversionId(files: { name: string; size: number }[]): string {
  return makeFirestoreSafeId('conv', files.map((f) => `${f.name}:${f.size}`).join('|'));
}

/** Also kept here, for when the storage is full. */
const inMemory = new Map<string, UnsavedConversion[]>();

export function loadUnsavedConversions(profileId: string): UnsavedConversion[] {
  const kept = inMemory.get(profileId);
  if (kept) return kept;
  try {
    const stored: unknown = JSON.parse(readScopedStorage(window.localStorage, UNSAVED_CONVERSIONS_KEY, profileId) ?? '[]');
    return Array.isArray(stored) ? (stored as UnsavedConversion[]) : [];
  } catch {
    return [];
  }
}

function store(profileId: string, list: UnsavedConversion[]): void {
  inMemory.set(profileId, list);
  try {
    window.localStorage.setItem(scopedStorageKey(UNSAVED_CONVERSIONS_KEY, profileId), JSON.stringify(list));
  } catch {
    // Storage is full or blocked: it is kept until the app closes
  }
}

export function keepUnsavedConversion(profileId: string, made: UnsavedConversion): void {
  const others = loadUnsavedConversions(profileId).filter(
    // The server keeps one copy of a chapter, so a newer conversion of it replaced the pages of the older one
    (c) => c.id !== made.id && !(c.manifestUrl === made.manifestUrl && c.chapter.chapter_id === made.chapter.chapter_id)
  );
  store(profileId, [made, ...others].slice(0, MAX_KEPT));
}

export function forgetUnsavedConversion(profileId: string, id: string): void {
  store(profileId, loadUnsavedConversions(profileId).filter((c) => c.id !== id));
}

export function forgetAllUnsavedConversions(profileId: string): void {
  store(profileId, []);
}
