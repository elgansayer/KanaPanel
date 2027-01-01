import { cleanTags } from './comicTags';
import { cleanLanguage } from './languages';
import { readScopedStorage, writeScopedStorage, type StorageLike } from './profileStorage';

export const SMART_COLLECTIONS_KEY = 'kanapanel.smart_collections.v1';
export interface SmartCollection { id: string; name: string; tags: string[]; languages: string[] }

export function readSmartCollections(storage: StorageLike, profileId: string): SmartCollection[] {
  try {
    const parsed: unknown = JSON.parse(readScopedStorage(storage, SMART_COLLECTIONS_KEY, profileId) ?? '[]');
    return Array.isArray(parsed) ? parsed.filter((item): item is SmartCollection => item && typeof item.id === 'string' && typeof item.name === 'string' && Array.isArray(item.tags) && Array.isArray(item.languages))
      .map((item) => ({ id: item.id.slice(0, 80), name: item.name.trim().slice(0, 60), tags: cleanTags(item.tags), languages: item.languages.filter((code): code is string => typeof code === 'string' && Boolean(cleanLanguage(code))).slice(0, 20) }))
      .filter((item) => item.name && (item.tags.length > 0 || item.languages.length > 0)) : [];
  } catch { return []; }
}

export function writeSmartCollections(storage: StorageLike, profileId: string, items: SmartCollection[]): void {
  writeScopedStorage(storage, SMART_COLLECTIONS_KEY, profileId, JSON.stringify(items));
}

export function makeSmartCollection(name: string, tags: string[], languages: string[]): SmartCollection | undefined {
  const cleanName = name.trim().slice(0, 60);
  const cleanTagsList = cleanTags(tags);
  const cleanLanguages = languages.filter((code) => Boolean(cleanLanguage(code))).slice(0, 20);
  if (!cleanName || (!cleanTagsList.length && !cleanLanguages.length)) return undefined;
  return { id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, name: cleanName, tags: cleanTagsList, languages: cleanLanguages };
}
