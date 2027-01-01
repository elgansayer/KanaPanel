import type { ChapterData, LibraryCatalog, ScrapeJobStatus, SeriesManifest } from '../types/reader';
import {
  buildChapterCacheKey,
  getLruMapEntry,
  savedDictionaryWordKey,
  serializeBoundedWordCache,
  setLruMapEntry,
  wordCacheKey,
  type CachedWordTranslation,
} from './cacheKeys';
import { cleanDictionaryAttribution } from './dictionary';
import { normalizeChapterData } from './ordering';
import { removeOfflineDownloads, updateOfflineChapter } from './offlineStudy';
import {
  GUEST_PROFILE_ID,
  normalizeProfileId,
  readScopedStorage,
  removeScopedStorage,
  writeScopedStorage,
} from './profileStorage';

// Earlier entries could include meanings from other sentences and saved words.
const WORD_DICT_STORAGE_KEY = 'kanapanel_word_dict_v2';
const BOOT_SNAPSHOT_STORAGE_KEY = 'kanapanel_boot_snapshot_v1';
const MAX_LOCAL_WORD_DICT = 4000;
const MAX_BOOT_SNAPSHOT_CHARS = 480_000;

const IDB_NAME = 'kanapanel-cache-v1';
const IDB_VERSION = 1;
const STORE_CHAPTERS = 'chapters';
const STORE_MANIFESTS = 'manifests';
const STORE_AUDIO = 'audio';

const MAX_MEMORY_CHAPTERS = 20;
const MAX_IDB_CHAPTERS = 60;
const MAX_IDB_MANIFESTS = 40;
const MAX_IDB_AUDIO = 250;

export interface BootSnapshot {
  savedAt: number;
  library: LibraryCatalog;
  activeSeriesSlug: string;
  manifest?: SeriesManifest | null;
  scrapeStatus?: ScrapeJobStatus | null;
  chapter?: ChapterData | null;
}

export interface CachedManifestRecord {
  slug: string;
  manifest: SeriesManifest | null;
  scrapeStatus: ScrapeJobStatus | null;
  accessedAt: number;
}

// ============================================================================
// 1. Word Translation Cache (Synchronous Memory + Persistent localStorage)
//    Note: Contains only public Japanese->English dictionary entries (no PII).
// ============================================================================

const wordDictMemory = new Map<string, CachedWordTranslation>();
let wordDictHydrated = false;
let wordDictFlushTimer: number | null = null;

function hydrateWordDictSync(): void {
  if (wordDictHydrated) return;
  wordDictHydrated = true;
  if (typeof window === 'undefined') return;
  try {
    const raw = window.localStorage.getItem(WORD_DICT_STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Record<string, CachedWordTranslation>;
    if (!parsed || typeof parsed !== 'object') return;
    for (const [k, v] of Object.entries(parsed)) {
      if (k && v && typeof v.translation === 'string' && v.translation.trim()) {
        const dictionary = cleanDictionaryAttribution(v.dictionary);
        wordDictMemory.set(k, {
          translation: v.translation.trim(),
          kanji: typeof v.kanji === 'string' ? v.kanji.trim() : '',
          ...(typeof v.reading === 'string' && v.reading && { reading: v.reading }),
          ...(v.googleTranslate === true && { googleTranslate: true }),
          ...(dictionary && { dictionary }),
        });
      }
    }
  } catch {
    // Ignore storage read errors
  }
}

function scheduleWordDictFlush(): void {
  if (typeof window === 'undefined') return;
  if (wordDictFlushTimer !== null) return;
  wordDictFlushTimer = window.setTimeout(() => {
    wordDictFlushTimer = null;
    try {
      const payload = serializeBoundedWordCache(wordDictMemory.entries(), MAX_LOCAL_WORD_DICT);
      window.localStorage.setItem(WORD_DICT_STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // If quota exceeded, trim to half size and retry once
      try {
        const trimmed = serializeBoundedWordCache(
          wordDictMemory.entries(),
          Math.floor(MAX_LOCAL_WORD_DICT / 2)
        );
        window.localStorage.setItem(WORD_DICT_STORAGE_KEY, JSON.stringify(trimmed));
      } catch {
        // Ignore storage errors
      }
    }
  }, 250);
}

export function getCachedWordTranslation(key: string): CachedWordTranslation | null {
  hydrateWordDictSync();
  if (!key) return null;
  return getLruMapEntry(wordDictMemory, key) ?? null;
}

export function getSavedDictionaryTranslation(written: string, source: string, target: string): CachedWordTranslation | null {
  const found = getCachedWordTranslation(savedDictionaryWordKey(written, source, target));
  return found?.dictionary ? found : null;
}

/** The printed spelling takes priority over translations keyed by the reading alone. */
export function getCachedInspectionTranslation(text: string, written: string, source: string, target: string): CachedWordTranslation | null {
  return getSavedDictionaryTranslation(written || text, source, target) ??
    getCachedWordTranslation(wordCacheKey(text, source, target));
}

export function hasCachedWordTranslation(key: string): boolean {
  hydrateWordDictSync();
  return wordDictMemory.has(key);
}

export function setCachedWordTranslation(key: string, entry: CachedWordTranslation): void {
  hydrateWordDictSync();
  if (!key || !entry.translation.trim()) return;
  const clean: CachedWordTranslation = {
    translation: entry.translation.trim().slice(0, 200),
    kanji: (entry.kanji || '').trim().slice(0, 80),
    ...(entry.reading && { reading: entry.reading.trim().slice(0, 80) }),
    ...(entry.googleTranslate && { googleTranslate: true }),
  };
  const existing = wordDictMemory.get(key);
  if (existing && existing.translation === clean.translation && existing.kanji === clean.kanji && existing.reading === clean.reading && existing.googleTranslate === clean.googleTranslate) {
    return;
  }
  setLruMapEntry(wordDictMemory, key, clean, MAX_LOCAL_WORD_DICT);
  scheduleWordDictFlush();
}

export function bulkSeedWordTranslations(
  entries: Array<{ key: string; entry: CachedWordTranslation }>
): number {
  hydrateWordDictSync();
  let added = 0;
  for (const { key, entry } of entries) {
    if (!key || !entry.translation.trim()) continue;
    if (wordDictMemory.has(key)) continue;
    setLruMapEntry(
      wordDictMemory,
      key,
      {
        translation: entry.translation.trim().slice(0, 200),
        kanji: (entry.kanji || '').trim().slice(0, 80),
        ...(entry.reading && { reading: entry.reading.trim().slice(0, 80) }),
        ...(entry.dictionary && { dictionary: entry.dictionary }),
      },
      MAX_LOCAL_WORD_DICT
    );
    added += 1;
  }
  if (added > 0) {
    scheduleWordDictFlush();
  }
  return added;
}

// ============================================================================
// 2. Synchronous Cold-Start Boot Snapshot (Per-Profile localStorage)
// ============================================================================

export function loadBootSnapshot(profileId: string = GUEST_PROFILE_ID): BootSnapshot | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = readScopedStorage(window.localStorage, BOOT_SNAPSHOT_STORAGE_KEY, profileId);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<BootSnapshot>;
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      !parsed.library ||
      !Array.isArray(parsed.library.series) ||
      typeof parsed.activeSeriesSlug !== 'string'
    ) {
      return null;
    }
    return {
      savedAt: typeof parsed.savedAt === 'number' ? parsed.savedAt : Date.now(),
      library: parsed.library,
      activeSeriesSlug: parsed.activeSeriesSlug,
      manifest: parsed.manifest ?? null,
      scrapeStatus: parsed.scrapeStatus ?? null,
      chapter: parsed.chapter ?? null,
    };
  } catch {
    return null;
  }
}

export function saveBootSnapshot(
  snapshot: Omit<BootSnapshot, 'savedAt'>,
  profileId: string = GUEST_PROFILE_ID
): void {
  if (typeof window === 'undefined') return;
  try {
    const fullPayload: BootSnapshot = {
      ...snapshot,
      savedAt: Date.now(),
    };
    let serialized = JSON.stringify(fullPayload);
    if (serialized.length > MAX_BOOT_SNAPSHOT_CHARS) {
      // Strip scrapeStatus first if manifest + chapter is large
      const lighter: BootSnapshot = {
        ...fullPayload,
        scrapeStatus: null,
      };
      serialized = JSON.stringify(lighter);
    }
    if (serialized.length > MAX_BOOT_SNAPSHOT_CHARS) {
      // Fallback: save library + active chapter without full 300-chapter manifest list
      const minimal: BootSnapshot = {
        savedAt: fullPayload.savedAt,
        library: fullPayload.library,
        activeSeriesSlug: fullPayload.activeSeriesSlug,
        manifest: fullPayload.manifest
          ? {
              ...fullPayload.manifest,
              chapters: fullPayload.manifest.chapters.slice(0, 40),
            }
          : null,
        scrapeStatus: null,
        chapter: fullPayload.chapter ?? null,
      };
      serialized = JSON.stringify(minimal);
    }
    if (serialized.length <= MAX_BOOT_SNAPSHOT_CHARS) {
      writeScopedStorage(window.localStorage, BOOT_SNAPSHOT_STORAGE_KEY, profileId, serialized);
    }
  } catch {
    // Ignore quota errors
  }
}

// ============================================================================
// 3. IndexedDB Multi-Store Persistent Cache (Chapters, Manifests, TTS Audio)
// ============================================================================

let idbOpenPromise: Promise<IDBDatabase | null> | null = null;

function openCacheDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  if (idbOpenPromise) return idbOpenPromise;

  idbOpenPromise = new Promise<IDBDatabase | null>((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, IDB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        for (const storeName of [STORE_CHAPTERS, STORE_MANIFESTS, STORE_AUDIO]) {
          if (!db.objectStoreNames.contains(storeName)) {
            const store = db.createObjectStore(storeName, { keyPath: 'key' });
            store.createIndex('accessedAt', 'accessedAt', { unique: false });
          }
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });

  return idbOpenPromise;
}

async function idbGet<T>(storeName: string, key: string): Promise<T | null> {
  const db = await openCacheDb();
  if (!db) return null;
  return new Promise<T | null>((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readonly');
      const req = tx.objectStore(storeName).get(key);
      req.onsuccess = () => {
        const record = req.result as { key: string; value: T; accessedAt: number } | undefined;
        resolve(record ? record.value : null);
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbPut<T>(
  storeName: string,
  key: string,
  value: T,
  maxEntries: number
): Promise<void> {
  const db = await openCacheDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readwrite');
      const store = tx.objectStore(storeName);
      store.put({ key, value, accessedAt: Date.now() });

      const countReq = store.count();
      countReq.onsuccess = () => {
        const excess = countReq.result - maxEntries;
        if (excess > 0) {
          const idx = store.index('accessedAt');
          let removed = 0;
          const cursorReq = idx.openCursor();
          cursorReq.onsuccess = () => {
            const cursor = cursorReq.result;
            if (cursor && removed < excess) {
              cursor.delete();
              removed += 1;
              cursor.continue();
            }
          };
        }
      };

      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}

async function idbDeleteByPrefix(storeName: string, prefix: string): Promise<void> {
  const db = await openCacheDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readwrite');
      const store = tx.objectStore(storeName);
      const cursorReq = store.openCursor();
      cursorReq.onsuccess = () => {
        const cursor = cursorReq.result;
        if (!cursor) return;
        const keyStr = String(cursor.key);
        if (keyStr.startsWith(prefix)) {
          cursor.delete();
        }
        cursor.continue();
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}

// ============================================================================
// 4. Chapter Data Cache (Per-Profile Memory LRU + IndexedDB)
// ============================================================================

const chapterMemoryCache = new Map<string, ChapterData>();

function scopedChapterKey(profileId: string, seriesSlug: string, chapterId: string): string {
  return `${normalizeProfileId(profileId)}::${buildChapterCacheKey(seriesSlug, chapterId)}`;
}

export function getCachedChapterSync(
  seriesSlug: string,
  chapterId: string,
  profileId: string = GUEST_PROFILE_ID
): ChapterData | null {
  const key = scopedChapterKey(profileId, seriesSlug, chapterId);
  return getLruMapEntry(chapterMemoryCache, key) ?? null;
}

export async function getCachedChapter(
  seriesSlug: string,
  chapterId: string,
  profileId: string = GUEST_PROFILE_ID
): Promise<ChapterData | null> {
  const key = scopedChapterKey(profileId, seriesSlug, chapterId);
  const mem = getLruMapEntry(chapterMemoryCache, key);
  if (mem) return mem;

  const stored = await idbGet<ChapterData>(STORE_CHAPTERS, key);
  if (stored) {
    const fromDb = normalizeChapterData(stored);
    setLruMapEntry(chapterMemoryCache, key, fromDb, MAX_MEMORY_CHAPTERS);
    return fromDb;
  }
  return null;
}

async function cachedChaptersByPrefix(prefix: string): Promise<Map<string, ChapterData>> {
  const chapters = new Map<string, ChapterData>();
  for (const [key, chapter] of chapterMemoryCache) {
    if (key.startsWith(prefix)) chapters.set(key, chapter);
  }
  const db = await openCacheDb();
  if (!db) return chapters;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_CHAPTERS, 'readonly');
      const request = tx.objectStore(STORE_CHAPTERS).openCursor(IDBKeyRange.bound(prefix, prefix + '\uffff'));
      request.onsuccess = () => {
        const cursor = request.result;
        if (!cursor) return;
        const key = String(cursor.key);
        const record = cursor.value as { value?: ChapterData };
        if (key.startsWith(prefix) && record.value?.chapter_id && !chapters.has(key)) {
          chapters.set(key, normalizeChapterData(record.value));
        }
        cursor.continue();
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
  return chapters;
}

/** Read chapters already cached for a comic and profile without fetching or changing storage. */
export async function getCachedChaptersForSeries(
  seriesSlug: string,
  profileId: string = GUEST_PROFILE_ID
): Promise<ChapterData[]> {
  const prefix = normalizeProfileId(profileId) + '::' + seriesSlug.trim().toLowerCase() + '::';
  return [...(await cachedChaptersByPrefix(prefix)).values()];
}

/** Read at most the local cache's chapter limit rather than scan every title in the catalogue. */
export async function getCachedChaptersForProfile(profileId: string): Promise<Map<string, ChapterData[]>> {
  const prefix = normalizeProfileId(profileId) + '::';
  const series = new Map<string, ChapterData[]>();
  for (const [key, chapter] of await cachedChaptersByPrefix(prefix)) {
    const slug = key.slice(prefix.length).split('::', 1)[0];
    const chapters = series.get(slug) ?? [];
    chapters.push(chapter);
    series.set(slug, chapters);
  }
  return series;
}

export function setCachedChapter(
  seriesSlug: string,
  chapter: ChapterData,
  profileId: string = GUEST_PROFILE_ID
): void {
  const key = scopedChapterKey(profileId, seriesSlug, chapter.chapter_id);
  setLruMapEntry(chapterMemoryCache, key, chapter, MAX_MEMORY_CHAPTERS);
  void idbPut(STORE_CHAPTERS, key, chapter, MAX_IDB_CHAPTERS);
}

/** A reader edit or translation should also update an existing download. */
export function setEditedChapter(seriesSlug: string, chapter: ChapterData, profileId: string): void {
  setCachedChapter(seriesSlug, chapter, profileId);
  void updateOfflineChapter(profileId, seriesSlug, chapter).catch(() => {});
}

// ============================================================================
// 5. Series Manifest + Scrape Status Cache (Per-Profile Memory + IndexedDB)
// ============================================================================

const manifestMemoryCache = new Map<string, CachedManifestRecord>();

function scopedManifestKey(profileId: string, seriesSlug: string): string {
  return `${normalizeProfileId(profileId)}::${seriesSlug.trim().toLowerCase()}`;
}

export function getCachedManifestSync(
  seriesSlug: string,
  profileId: string = GUEST_PROFILE_ID
): CachedManifestRecord | null {
  return getLruMapEntry(manifestMemoryCache, scopedManifestKey(profileId, seriesSlug)) ?? null;
}

export async function getCachedManifest(
  seriesSlug: string,
  profileId: string = GUEST_PROFILE_ID
): Promise<CachedManifestRecord | null> {
  const key = scopedManifestKey(profileId, seriesSlug);
  const mem = getLruMapEntry(manifestMemoryCache, key);
  if (mem) return mem;

  const fromDb = await idbGet<CachedManifestRecord>(STORE_MANIFESTS, key);
  if (fromDb) {
    setLruMapEntry(manifestMemoryCache, key, fromDb, MAX_IDB_MANIFESTS);
    return fromDb;
  }
  return null;
}

export function setCachedManifest(
  seriesSlug: string,
  manifest: SeriesManifest | null,
  scrapeStatus: ScrapeJobStatus | null,
  profileId: string = GUEST_PROFILE_ID
): void {
  const key = scopedManifestKey(profileId, seriesSlug);
  const record: CachedManifestRecord = {
    slug: seriesSlug.trim().toLowerCase(),
    manifest,
    scrapeStatus,
    accessedAt: Date.now(),
  };
  setLruMapEntry(manifestMemoryCache, key, record, MAX_IDB_MANIFESTS);
  void idbPut(STORE_MANIFESTS, key, record, MAX_IDB_MANIFESTS);
}

/** Removes one series, with its chapters, from this profile's caches on the device. */
export async function clearSeriesCaches(seriesSlug: string, profileId: string): Promise<void> {
  const manifestKey = scopedManifestKey(profileId, seriesSlug);
  manifestMemoryCache.delete(manifestKey);
  const chapterPrefix = scopedChapterKey(profileId, seriesSlug, '');
  for (const key of Array.from(chapterMemoryCache.keys())) {
    if (key.startsWith(chapterPrefix)) chapterMemoryCache.delete(key);
  }
  if (typeof window !== 'undefined') {
    removeScopedStorage(window.localStorage, BOOT_SNAPSHOT_STORAGE_KEY, normalizeProfileId(profileId));
  }
  await Promise.all([
    idbDeleteByPrefix(STORE_CHAPTERS, chapterPrefix),
    idbDeleteByPrefix(STORE_MANIFESTS, manifestKey),
  ]);
}

/**
 * Purges all cached boot snapshots, chapter payloads, and series manifests
 * belonging to a specific profile from memory, localStorage, and IndexedDB.
 */
export async function clearProfileCaches(profileId: string): Promise<void> {
  const safeProfile = normalizeProfileId(profileId);
  const prefix = `${safeProfile}::`;

  for (const key of Array.from(chapterMemoryCache.keys())) {
    if (key.startsWith(prefix)) chapterMemoryCache.delete(key);
  }
  for (const key of Array.from(manifestMemoryCache.keys())) {
    if (key.startsWith(prefix)) manifestMemoryCache.delete(key);
  }

  if (typeof window !== 'undefined') {
    removeScopedStorage(window.localStorage, BOOT_SNAPSHOT_STORAGE_KEY, safeProfile);
    if (safeProfile === GUEST_PROFILE_ID) {
      try {
        window.localStorage.removeItem(BOOT_SNAPSHOT_STORAGE_KEY);
      } catch {
        // Ignore storage errors
      }
    }
  }

  await Promise.all([
    idbDeleteByPrefix(STORE_CHAPTERS, prefix),
    idbDeleteByPrefix(STORE_MANIFESTS, prefix),
    removeOfflineDownloads(safeProfile).catch(() => {}),
  ]);
}

// ============================================================================
// 6. Persistent Audio Blob Cache (IndexedDB) for Japanese TTS
// ============================================================================

export async function getCachedAudioBlob(cacheKey: string): Promise<Blob | null> {
  return idbGet<Blob>(STORE_AUDIO, cacheKey);
}

export function setCachedAudioBlob(cacheKey: string, blob: Blob): void {
  void idbPut(STORE_AUDIO, cacheKey, blob, MAX_IDB_AUDIO);
}
