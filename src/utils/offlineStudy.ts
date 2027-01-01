import { PAGE_IMAGE_FIELDS, type ChapterData, type ChapterSummary, type SeriesEntry } from '../types/reader';

const DATABASE = 'kanapanel-offline-study-v1';
const DOWNLOADS = 'downloads';
const CHAPTERS = 'chapters';
const IMAGES = 'images';
const MAX_IMAGE_BYTES = 25 * 1024 * 1024;
const MAX_CHAPTER_BYTES = 250 * 1024 * 1024;

export interface OfflineDownload {
  profile: string;
  series: SeriesEntry;
  summary: ChapterSummary;
}

export interface OfflineChapter {
  chapter: ChapterData;
  images: [url: string, blob: Blob][];
}

const keyFor = (profile: string, slug: string, chapterId: string): string[] => [profile, slug, chapterId];
const pendingDownloads = new Map<string, Set<{ latest?: ChapterData }>>();

let database: Promise<IDBDatabase> | undefined;
function openDatabase(): Promise<IDBDatabase> {
  database ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(DOWNLOADS).createIndex('profile', 'profile');
      request.result.createObjectStore(CHAPTERS);
      request.result.createObjectStore(IMAGES);
    };
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => {
        db.close();
        database = undefined;
      };
      resolve(db);
    };
  });
  return database;
}

function read<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function completed(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error ?? new DOMException('Download cancelled', 'AbortError'));
  });
}

export async function listOfflineDownloads(profile: string): Promise<OfflineDownload[]> {
  const db = await openDatabase();
  return read(db.transaction(DOWNLOADS).objectStore(DOWNLOADS).index('profile').getAll(profile));
}

export async function getOfflineChapter(profile: string, slug: string, chapterId: string): Promise<ChapterData | null> {
  const db = await openDatabase();
  return (await read(db.transaction(CHAPTERS).objectStore(CHAPTERS).get(keyFor(profile, slug, chapterId)))) ?? null;
}

export async function getOfflineImages(profile: string, slug: string, chapterId: string): Promise<OfflineChapter['images']> {
  const db = await openDatabase();
  return (await read(db.transaction(IMAGES).objectStore(IMAGES).get(keyFor(profile, slug, chapterId)))) ?? [];
}

/** Include every address the reader may open for one of the chapter's panels. */
export function studyImageUrls(chapter: ChapterData): string[] {
  return [...new Set(chapter.panels.flatMap((panel) => [
    panel.image_url,
    ...PAGE_IMAGE_FIELDS.map((field) => panel[field]),
  ]).filter((url): url is string => typeof url === 'string' && Boolean(url.trim())))];
}

async function fetchImage(url: string, maxBytes: number, signal: AbortSignal): Promise<Blob> {
  const controller = new AbortController();
  const cancel = () => controller.abort();
  signal.throwIfAborted();
  signal.addEventListener('abort', cancel, { once: true });
  const timeout = setTimeout(cancel, 60_000);
  try {
    const response = await fetch(url, { signal: controller.signal, referrerPolicy: 'no-referrer' });
    const type = response.headers.get('content-type') ?? '';
    if (!response.ok || !type.startsWith('image/') || Number(response.headers.get('content-length')) > maxBytes) {
      throw new Error('The page image could not be downloaded.');
    }
    // The response may not disclose its length before reading it.
    if (!response.body) {
      const blob = await response.blob();
      if (!blob.size || blob.size > maxBytes) throw new RangeError('The page image is too large or empty.');
      return blob;
    }
    let bytes = 0;
    const chunks: BlobPart[] = [];
    const reader = response.body.getReader();
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > maxBytes) throw new RangeError('The page image is too large.');
      chunks.push(value);
    }
    if (bytes === 0) throw new RangeError('The page image is empty.');
    return new Blob(chunks, { type });
  } finally {
    clearTimeout(timeout);
    signal.removeEventListener('abort', cancel);
    controller.abort();
  }
}

/** A download becomes visible only after every page and the study text are saved together. */
export async function saveOfflineChapter(
  profile: string,
  series: SeriesEntry,
  summary: ChapterSummary,
  chapter: ChapterData,
  resolveImage: (url: string) => string,
  signal: AbortSignal,
): Promise<void> {
  if (chapter.requires_purchase || chapter.chapter_id !== summary.chapter_id || !chapter.panels.length) {
    throw new Error('This chapter cannot be downloaded.');
  }

  const key = keyFor(profile, series.series_slug, chapter.chapter_id);
  const id = JSON.stringify(key);
  const pending = pendingDownloads.get(id) ?? new Set<{ latest?: ChapterData }>();
  const download: { latest?: ChapterData } = {};
  pending.add(download);
  pendingDownloads.set(id, pending);
  try {
    const images: OfflineChapter['images'] = [];
    let bytes = 0;
    for (const url of studyImageUrls(chapter)) {
      const blob = await fetchImage(resolveImage(url), Math.min(MAX_IMAGE_BYTES, MAX_CHAPTER_BYTES - bytes), signal);
      images.push([url, blob]);
      bytes += blob.size;
    }

    const db = await openDatabase();
    signal.throwIfAborted();
    // A reader edit can arrive before the download record exists. Use it when its images are ready.
    const latest = download.latest;
    const downloadedUrls = new Set(images.map(([url]) => url));
    const snapshot = latest && !latest.requires_purchase && latest.panels.length &&
      studyImageUrls(latest).every((url) => downloadedUrls.has(url)) ? latest : chapter;
    const tx = db.transaction([DOWNLOADS, CHAPTERS, IMAGES], 'readwrite');
    const done = completed(tx);
    const abort = () => {
      try { tx.abort(); } catch { /* The download already committed. */ }
    };
    signal.addEventListener('abort', abort, { once: true });
    try {
      const { panels: _panels, ...metadata } = summary;
      tx.objectStore(DOWNLOADS).put({ profile, series, summary: metadata } satisfies OfflineDownload, key);
      tx.objectStore(CHAPTERS).put(snapshot, key);
      tx.objectStore(IMAGES).put(images, key);
      await done;
    } finally {
      signal.removeEventListener('abort', abort);
    }
  } finally {
    pending.delete(download);
    if (pending.size === 0) pendingDownloads.delete(id);
  }
}

/** Preserve translations and reading edits made after a chapter was downloaded, while its images still match. */
export async function updateOfflineChapter(profile: string, slug: string, chapter: ChapterData): Promise<void> {
  const key = keyFor(profile, slug, chapter.chapter_id);
  for (const download of pendingDownloads.get(JSON.stringify(key)) ?? []) download.latest = chapter;
  const db = await openDatabase();
  const tx = db.transaction(CHAPTERS, 'readwrite');
  const done = completed(tx);
  const store = tx.objectStore(CHAPTERS);
  const request = store.get(key);
  request.onsuccess = () => {
    const saved: ChapterData | undefined = request.result;
    if (!saved || chapter.requires_purchase) return;
    const urls = new Set(studyImageUrls(saved));
    if (studyImageUrls(chapter).every((url) => urls.has(url))) store.put(chapter, key);
  };
  await done;
}

/** Remove one chapter, a whole comic, or all copies for an account. */
export async function removeOfflineDownloads(profile: string, slug?: string, chapterId?: string): Promise<void> {
  const db = await openDatabase();
  const tx = db.transaction([DOWNLOADS, CHAPTERS, IMAGES], 'readwrite');
  const done = completed(tx);
  const store = tx.objectStore(DOWNLOADS);
  const cursor = store.index('profile').openKeyCursor(profile);
  cursor.onsuccess = () => {
    const item = cursor.result;
    if (!item) return;
    const key = item.primaryKey as string[];
    if ((!slug || slug === key[1]) && (!chapterId || chapterId === key[2])) {
      store.delete(key);
      tx.objectStore(CHAPTERS).delete(key);
      tx.objectStore(IMAGES).delete(key);
    }
    item.continue();
  };
  await done;
}
