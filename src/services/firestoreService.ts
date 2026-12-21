import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  documentId,
  getCountFromServer,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  startAfter,
  updateDoc,
  where,
  writeBatch,
  type DocumentData,
  type QueryConstraint,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type {
  ChapterData,
  ChapterSummary,
  CommunityReportEntry,
  CommunityReportReason,
  CommunityReportStatus,
  LanguageIslandItem,
  MangaBookmark,
  ReaderSettings,
  SeriesEntry,
  SeriesProgressRecord,
} from '../types/reader';
import {
  isFirestoreIndexError,
  isFirestoreNotFoundError,
  planSeriesPublishBatches,
  sanitizeDocId,
  type PublishChapterInput,
} from '../utils/firestorePlan';
import {
  makeBookmarkId,
  makeIslandItemId,
  sanitizeReadChapters,
  sanitizeSettings,
} from '../utils/readerState';
import { buildCommunitySeriesId } from '../utils/pdfUploadHelper';
import { buildCommunityReportId } from '../utils/moderationHelper';

export type PageCursor = QueryDocumentSnapshot<DocumentData> | null;

export interface PaginatedResult<T> {
  items: T[];
  nextCursor: PageCursor;
  hasMore: boolean;
}

export interface IslandCounts {
  all: number;
  word: number;
  sentence: number;
}

export const ISLAND_PAGE_SIZE = 25;
export const BOOKMARKS_PAGE_SIZE = 25;
export const GALLERY_BOOKMARKS_PAGE_SIZE = 50;
export const PROGRESS_PAGE_SIZE = 24;
export const SERIES_PAGE_SIZE = 24;
export const CHAPTERS_PAGE_SIZE = 50;

// In-memory tracker of known existing document paths for the signed-in user,
// avoiding redundant pre-write getDoc reads on repeated saves.
const knownExistingPaths = new Set<string>();

export function resetFirestoreClientCache(): void {
  knownExistingPaths.clear();
}

function safeUrl(val: string | undefined, maxLen: number): string {
  const trimmed = (val ?? '').trim().slice(0, maxLen);
  if (!trimmed) return '';
  if (trimmed.startsWith('https://') || (trimmed.startsWith('/') && !trimmed.startsWith('//'))) {
    return trimmed;
  }
  return '';
}

function mapIslandDoc(d: QueryDocumentSnapshot<DocumentData>): LanguageIslandItem {
  const data = d.data();
  return {
    id: String(data.id ?? d.id),
    kind: data.kind === 'sentence' ? 'sentence' : 'word',
    kana: String(data.kana ?? ''),
    originalJp: String(data.originalJp ?? ''),
    romaji: String(data.romaji ?? ''),
    translation: String(data.translation ?? ''),
    seriesTitle: String(data.seriesTitle ?? ''),
    chapterTitle: String(data.chapterTitle ?? ''),
    savedAt: typeof data.savedAt === 'number' ? data.savedAt : Date.now(),
  };
}

function mapBookmarkDoc(d: QueryDocumentSnapshot<DocumentData>): MangaBookmark {
  const data = d.data();
  const seriesSlug = String(data.seriesSlug ?? '');
  const chapterId = String(data.chapterId ?? '');
  const panelId = String(data.panelId ?? '');
  return {
    id: String(data.id ?? d.id),
    seriesSlug,
    seriesTitle: String(data.seriesTitle ?? seriesSlug),
    chapterId,
    chapterNumber: typeof data.chapterNumber === 'number' ? data.chapterNumber : 0,
    chapterTitle: String(data.chapterTitle ?? ''),
    panelId,
    panelNumber: typeof data.panelNumber === 'number' ? data.panelNumber : 1,
    pageNumber: typeof data.pageNumber === 'number' ? data.pageNumber : 1,
    snippet: String(data.snippet ?? ''),
    savedAt: typeof data.savedAt === 'number' ? data.savedAt : Date.now(),
  };
}

function mapProgressDoc(d: QueryDocumentSnapshot<DocumentData> | { id: string; data: () => DocumentData }): SeriesProgressRecord {
  const data = d.data();
  const slug = String(data.seriesSlug ?? d.id);
  return {
    seriesSlug: slug,
    lastChapterId: String(data.lastChapterId ?? ''),
    scrollY: typeof data.scrollY === 'number' ? data.scrollY : 0,
    readChapters: sanitizeReadChapters(data.readChapters),
  };
}

function mapUserSeriesDoc(d: QueryDocumentSnapshot<DocumentData>): SeriesEntry {
  const data = d.data();
  return {
    series_slug: String(data.seriesSlug ?? d.id),
    english_title: String(data.englishTitle ?? data.japaneseTitle ?? d.id),
    series_title: String(data.japaneseTitle ?? data.englishTitle ?? d.id),
    series_title_kana: String(data.titleKana ?? data.japaneseTitle ?? d.id),
    cover_image_url: String(data.coverImageUrl ?? ''),
    source_site: String(data.sourceSite ?? 'tonarinoyj.jp'),
    start_url: String(data.startUrl ?? ''),
    last_episode_url: String(data.lastEpisodeUrl ?? ''),
    manifest_url: String(data.manifestUrl ?? ''),
    chapter_count: typeof data.chapterCount === 'number' ? data.chapterCount : 0,
    source_type:
      data.sourceType === 'uploaded' || data.sourceType === 'scraped' || data.sourceType === 'bundled'
        ? data.sourceType
        : 'scraped',
    original_author: typeof data.originalAuthor === 'string' && data.originalAuthor ? data.originalAuthor : undefined,
    source_publisher: typeof data.sourcePublisher === 'string' && data.sourcePublisher ? data.sourcePublisher : undefined,
    source_attribution: typeof data.sourceAttribution === 'string' && data.sourceAttribution ? data.sourceAttribution : undefined,
    created_by_uid: String(data.ownerId ?? ''),
  };
}

function mapCommunitySeriesDoc(d: QueryDocumentSnapshot<DocumentData>): SeriesEntry {
  const data = d.data();
  return {
    series_slug: String(data.seriesId ?? d.id),
    english_title: String(data.englishTitle ?? data.japaneseTitle ?? d.id),
    series_title: String(data.japaneseTitle ?? data.englishTitle ?? d.id),
    series_title_kana: String(data.titleKana ?? data.japaneseTitle ?? d.id),
    cover_image_url: String(data.coverImageUrl ?? ''),
    source_site: String(data.sourceSite ?? 'community-upload'),
    start_url: String(data.startUrl ?? ''),
    manifest_url: String(data.manifestUrl ?? ''),
    chapter_count: typeof data.chapterCount === 'number' ? data.chapterCount : 0,
    source_type: data.sourceType === 'scraped' ? 'scraped' : 'uploaded',
    is_community: true,
    original_author: typeof data.originalAuthor === 'string' && data.originalAuthor ? data.originalAuthor : undefined,
    source_publisher: typeof data.sourcePublisher === 'string' && data.sourcePublisher ? data.sourcePublisher : undefined,
    source_attribution: typeof data.sourceAttribution === 'string' && data.sourceAttribution ? data.sourceAttribution : undefined,
    created_by_uid: String(data.ownerId ?? ''),
    created_by_name: String(data.uploaderName ?? 'Community Member'),
  };
}

function mapChapterSummaryDoc(d: QueryDocumentSnapshot<DocumentData>): ChapterSummary {
  const data = d.data();
  return {
    chapter_id: String(data.chapterId ?? d.id),
    chapter_number: typeof data.chapterNumber === 'number' ? data.chapterNumber : 0,
    title: String(data.title ?? d.id),
    title_kana: String(data.titleKana ?? data.title ?? d.id),
    panel_count: typeof data.panelCount === 'number' ? data.panelCount : 0,
    data_url: String(data.dataUrl ?? ''),
    source_uri: String(data.sourceUri ?? ''),
    has_spaced_kana: Boolean(data.hasSpacedKana),
    has_panels_doc: Boolean(data.hasPanelsDoc),
  };
}

/**
 * Helper to upsert a single document while preserving immutable `createdAt`:
 * - If we already know the doc exists, go straight to `updateDoc` (0 extra read!).
 * - On `not-found`, fall back seamlessly to `setDoc`.
 */
async function smartUpsertDoc(params: {
  path: string;
  ref: ReturnType<typeof doc>;
  createPayload: Record<string, unknown>;
  updatePayload: Record<string, unknown>;
}): Promise<void> {
  const { path, ref, createPayload, updatePayload } = params;
  if (knownExistingPaths.has(path)) {
    try {
      await updateDoc(ref, updatePayload);
      return;
    } catch (err) {
      if (!isFirestoreNotFoundError(err)) {
        handleFirestoreError(err, OperationType.UPDATE, path);
      }
      knownExistingPaths.delete(path);
    }
  }

  try {
    await updateDoc(ref, updatePayload);
    knownExistingPaths.add(path);
  } catch (err) {
    if (!isFirestoreNotFoundError(err)) {
      handleFirestoreError(err, OperationType.UPDATE, path);
    }
    try {
      await setDoc(ref, createPayload);
      knownExistingPaths.add(path);
    } catch (createErr) {
      handleFirestoreError(createErr, OperationType.CREATE, path);
    }
  }
}

// --- 1. User Profile & Synced Settings ---

export async function ensureUserProfile(
  user: User,
  localSettings: ReaderSettings
): Promise<ReaderSettings> {
  const path = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      knownExistingPaths.add(path);
      const data = snap.data();
      return sanitizeSettings(data.settings);
    }
    const cleanSettings = sanitizeSettings(localSettings);
    await setDoc(ref, {
      uid: user.uid,
      displayName: (user.displayName ?? 'Reader').slice(0, 100),
      photoURL: safeUrl(user.photoURL ?? '', 500),
      settings: cleanSettings,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    knownExistingPaths.add(path);
    return cleanSettings;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveUserSettingsCloud(
  user: User,
  settings: ReaderSettings
): Promise<void> {
  const path = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);
  try {
    await updateDoc(ref, {
      displayName: (user.displayName ?? 'Reader').slice(0, 100),
      photoURL: safeUrl(user.photoURL ?? '', 500),
      settings: sanitizeSettings(settings),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// --- 2. Language Island (Aggregate Counts + Paginated Queries + Single-Item Lookup) ---

export async function loadIslandCounts(uid: string): Promise<IslandCounts> {
  const path = `users/${uid}/island`;
  const colRef = collection(db, 'users', uid, 'island');
  try {
    const [allSnap, wordSnap, sentenceSnap] = await Promise.all([
      getCountFromServer(query(colRef, where('ownerId', '==', uid))),
      getCountFromServer(query(colRef, where('ownerId', '==', uid), where('kind', '==', 'word'))),
      getCountFromServer(query(colRef, where('ownerId', '==', uid), where('kind', '==', 'sentence'))),
    ]);
    return {
      all: allSnap.data().count,
      word: wordSnap.data().count,
      sentence: sentenceSnap.data().count,
    };
  } catch (error) {
    if (isFirestoreIndexError(error)) {
      console.warn('[Firestore] Composite index pending for island kind counts; falling back to total count.');
      try {
        const allSnap = await getCountFromServer(query(colRef, where('ownerId', '==', uid)));
        const total = allSnap.data().count;
        return { all: total, word: 0, sentence: 0 };
      } catch (fallbackErr) {
        handleFirestoreError(fallbackErr, OperationType.LIST, path);
      }
    }
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function checkCloudIslandItemExists(uid: string, id: string): Promise<boolean> {
  const cleanId = sanitizeDocId(id, '');
  if (!cleanId) return false;
  const path = `users/${uid}/island/${cleanId}`;
  try {
    const snap = await getDoc(doc(db, 'users', uid, 'island', cleanId));
    if (snap.exists()) {
      knownExistingPaths.add(path);
      return true;
    }
    knownExistingPaths.delete(path);
    return false;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function loadUserIslandPage(
  uid: string,
  options: {
    kind?: 'all' | 'word' | 'sentence';
    pageSize?: number;
    cursor?: PageCursor;
  } = {}
): Promise<PaginatedResult<LanguageIslandItem>> {
  const path = `users/${uid}/island`;
  const pageSize = options.pageSize ?? ISLAND_PAGE_SIZE;
  const kind = options.kind ?? 'all';
  const colRef = collection(db, 'users', uid, 'island');

  const constraints: QueryConstraint[] = [where('ownerId', '==', uid)];
  if (kind !== 'all') {
    constraints.push(where('kind', '==', kind));
  }
  constraints.push(orderBy('savedAt', 'desc'), orderBy(documentId(), 'desc'));
  if (options.cursor) {
    constraints.push(startAfter(options.cursor));
  }
  constraints.push(limit(pageSize + 1));

  try {
    const snap = await getDocs(query(colRef, ...constraints));
    const hasMore = snap.docs.length > pageSize;
    const pageDocs = hasMore ? snap.docs.slice(0, pageSize) : snap.docs;
    for (const d of pageDocs) {
      knownExistingPaths.add(`users/${uid}/island/${d.id}`);
    }
    return {
      items: pageDocs.map(mapIslandDoc),
      nextCursor: hasMore ? pageDocs[pageDocs.length - 1] ?? null : null,
      hasMore,
    };
  } catch (error) {
    if (isFirestoreIndexError(error)) {
      console.warn('[Firestore] Deploy firestore.indexes.json for ordered island pagination; using bounded fallback.');
      try {
        const fallbackSnap = await getDocs(query(colRef, where('ownerId', '==', uid), limit(pageSize)));
        const items = fallbackSnap.docs
          .map(mapIslandDoc)
          .filter((item) => kind === 'all' || item.kind === kind)
          .sort((a, b) => b.savedAt - a.savedAt);
        for (const d of fallbackSnap.docs) {
          knownExistingPaths.add(`users/${uid}/island/${d.id}`);
        }
        return { items, nextCursor: null, hasMore: false };
      } catch (fallbackErr) {
        handleFirestoreError(fallbackErr, OperationType.LIST, path);
      }
    }
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function upsertCloudIslandItem(
  uid: string,
  item: Omit<LanguageIslandItem, 'id' | 'savedAt'> & { id?: string; savedAt?: number }
): Promise<LanguageIslandItem> {
  const id =
    item.id && /^[a-zA-Z0-9_-]{1,128}$/.test(item.id)
      ? item.id
      : makeIslandItemId(item.kind, item.kana);
  const path = `users/${uid}/island/${id}`;
  const ref = doc(db, 'users', uid, 'island', id);
  const savedAt = item.savedAt ?? Date.now();
  const normalized: LanguageIslandItem = {
    id,
    kind: item.kind,
    kana: item.kana.slice(0, 500),
    originalJp: item.originalJp.slice(0, 500),
    romaji: item.romaji.slice(0, 800),
    translation: item.translation.slice(0, 800),
    seriesTitle: item.seriesTitle.slice(0, 200),
    chapterTitle: item.chapterTitle.slice(0, 200),
    savedAt,
  };

  await smartUpsertDoc({
    path,
    ref,
    updatePayload: {
      kana: normalized.kana,
      originalJp: normalized.originalJp,
      romaji: normalized.romaji,
      translation: normalized.translation,
      seriesTitle: normalized.seriesTitle,
      chapterTitle: normalized.chapterTitle,
      savedAt: normalized.savedAt,
      updatedAt: serverTimestamp(),
    },
    createPayload: {
      id: normalized.id,
      ownerId: uid,
      kind: normalized.kind,
      kana: normalized.kana,
      originalJp: normalized.originalJp,
      romaji: normalized.romaji,
      translation: normalized.translation,
      seriesTitle: normalized.seriesTitle,
      chapterTitle: normalized.chapterTitle,
      savedAt: normalized.savedAt,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    },
  });

  return normalized;
}

export async function deleteCloudIslandItem(uid: string, id: string): Promise<void> {
  const cleanId = sanitizeDocId(id, '');
  if (!cleanId) return;
  const path = `users/${uid}/island/${cleanId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'island', cleanId));
    knownExistingPaths.delete(path);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// --- 3. Reading Progress (Single-Doc Active Series Read + Paginated Gallery Read) ---

export async function loadSeriesProgressDoc(
  uid: string,
  seriesSlug: string
): Promise<SeriesProgressRecord | null> {
  if (!/^[a-z0-9-]{2,80}$/.test(seriesSlug)) return null;
  const path = `users/${uid}/progress/${seriesSlug}`;
  try {
    const snap = await getDoc(doc(db, 'users', uid, 'progress', seriesSlug));
    if (!snap.exists()) {
      knownExistingPaths.delete(path);
      return null;
    }
    knownExistingPaths.add(path);
    return mapProgressDoc(snap);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function loadUserProgressPage(
  uid: string,
  options: { pageSize?: number; cursor?: PageCursor } = {}
): Promise<PaginatedResult<SeriesProgressRecord>> {
  const path = `users/${uid}/progress`;
  const pageSize = options.pageSize ?? PROGRESS_PAGE_SIZE;
  const colRef = collection(db, 'users', uid, 'progress');

  const constraints: QueryConstraint[] = [
    where('ownerId', '==', uid),
    orderBy('updatedAt', 'desc'),
    orderBy(documentId(), 'desc'),
  ];
  if (options.cursor) {
    constraints.push(startAfter(options.cursor));
  }
  constraints.push(limit(pageSize + 1));

  try {
    const snap = await getDocs(query(colRef, ...constraints));
    const hasMore = snap.docs.length > pageSize;
    const pageDocs = hasMore ? snap.docs.slice(0, pageSize) : snap.docs;
    for (const d of pageDocs) {
      knownExistingPaths.add(`users/${uid}/progress/${d.id}`);
    }
    return {
      items: pageDocs.map(mapProgressDoc),
      nextCursor: hasMore ? pageDocs[pageDocs.length - 1] ?? null : null,
      hasMore,
    };
  } catch (error) {
    if (isFirestoreIndexError(error)) {
      console.warn('[Firestore] Deploy firestore.indexes.json for ordered progress pagination; using bounded fallback.');
      try {
        const fallbackSnap = await getDocs(query(colRef, where('ownerId', '==', uid), limit(pageSize)));
        for (const d of fallbackSnap.docs) {
          knownExistingPaths.add(`users/${uid}/progress/${d.id}`);
        }
        return {
          items: fallbackSnap.docs.map(mapProgressDoc),
          nextCursor: null,
          hasMore: false,
        };
      } catch (fallbackErr) {
        handleFirestoreError(fallbackErr, OperationType.LIST, path);
      }
    }
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveSeriesProgressCloud(
  uid: string,
  record: SeriesProgressRecord
): Promise<void> {
  if (!/^[a-z0-9-]{2,80}$/.test(record.seriesSlug)) return;
  const path = `users/${uid}/progress/${record.seriesSlug}`;
  const ref = doc(db, 'users', uid, 'progress', record.seriesSlug);
  const cleanRead = sanitizeReadChapters(record.readChapters);
  const cleanScroll = Math.max(0, Math.min(1000000, Math.round(record.scrollY || 0)));
  const cleanChapterId = (record.lastChapterId || '').slice(0, 128);

  await smartUpsertDoc({
    path,
    ref,
    updatePayload: {
      lastChapterId: cleanChapterId,
      scrollY: cleanScroll,
      readChapters: cleanRead,
      updatedAt: serverTimestamp(),
    },
    createPayload: {
      seriesSlug: record.seriesSlug,
      ownerId: uid,
      lastChapterId: cleanChapterId,
      scrollY: cleanScroll,
      readChapters: cleanRead,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    },
  });
}

// --- 4. Per-Manga Bookmarks (Scoped by Active Series + Paginated Gallery View) ---

export async function loadSeriesBookmarksPage(
  uid: string,
  seriesSlug: string,
  options: { pageSize?: number; cursor?: PageCursor } = {}
): Promise<PaginatedResult<MangaBookmark>> {
  if (!/^[a-z0-9-]{2,80}$/.test(seriesSlug)) {
    return { items: [], nextCursor: null, hasMore: false };
  }
  const path = `users/${uid}/bookmarks`;
  const pageSize = options.pageSize ?? BOOKMARKS_PAGE_SIZE;
  const colRef = collection(db, 'users', uid, 'bookmarks');

  const constraints: QueryConstraint[] = [
    where('ownerId', '==', uid),
    where('seriesSlug', '==', seriesSlug),
    orderBy('savedAt', 'desc'),
    orderBy(documentId(), 'desc'),
  ];
  if (options.cursor) {
    constraints.push(startAfter(options.cursor));
  }
  constraints.push(limit(pageSize + 1));

  try {
    const snap = await getDocs(query(colRef, ...constraints));
    const hasMore = snap.docs.length > pageSize;
    const pageDocs = hasMore ? snap.docs.slice(0, pageSize) : snap.docs;
    for (const d of pageDocs) {
      knownExistingPaths.add(`users/${uid}/bookmarks/${d.id}`);
    }
    return {
      items: pageDocs.map(mapBookmarkDoc),
      nextCursor: hasMore ? pageDocs[pageDocs.length - 1] ?? null : null,
      hasMore,
    };
  } catch (error) {
    if (isFirestoreIndexError(error)) {
      console.warn('[Firestore] Deploy firestore.indexes.json for per-series bookmark pagination; using bounded fallback.');
      try {
        const fallbackSnap = await getDocs(query(colRef, where('ownerId', '==', uid), limit(pageSize * 2)));
        const items = fallbackSnap.docs
          .map(mapBookmarkDoc)
          .filter((bm) => bm.seriesSlug === seriesSlug)
          .sort((a, b) => b.savedAt - a.savedAt);
        for (const d of fallbackSnap.docs) {
          knownExistingPaths.add(`users/${uid}/bookmarks/${d.id}`);
        }
        return { items, nextCursor: null, hasMore: false };
      } catch (fallbackErr) {
        handleFirestoreError(fallbackErr, OperationType.LIST, path);
      }
    }
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function loadRecentBookmarksPage(
  uid: string,
  options: { pageSize?: number; cursor?: PageCursor } = {}
): Promise<PaginatedResult<MangaBookmark>> {
  const path = `users/${uid}/bookmarks`;
  const pageSize = options.pageSize ?? GALLERY_BOOKMARKS_PAGE_SIZE;
  const colRef = collection(db, 'users', uid, 'bookmarks');

  const constraints: QueryConstraint[] = [
    where('ownerId', '==', uid),
    orderBy('savedAt', 'desc'),
    orderBy(documentId(), 'desc'),
  ];
  if (options.cursor) {
    constraints.push(startAfter(options.cursor));
  }
  constraints.push(limit(pageSize + 1));

  try {
    const snap = await getDocs(query(colRef, ...constraints));
    const hasMore = snap.docs.length > pageSize;
    const pageDocs = hasMore ? snap.docs.slice(0, pageSize) : snap.docs;
    for (const d of pageDocs) {
      knownExistingPaths.add(`users/${uid}/bookmarks/${d.id}`);
    }
    return {
      items: pageDocs.map(mapBookmarkDoc),
      nextCursor: hasMore ? pageDocs[pageDocs.length - 1] ?? null : null,
      hasMore,
    };
  } catch (error) {
    if (isFirestoreIndexError(error)) {
      console.warn('[Firestore] Deploy firestore.indexes.json for recent bookmarks pagination; using bounded fallback.');
      try {
        const fallbackSnap = await getDocs(query(colRef, where('ownerId', '==', uid), limit(pageSize)));
        const items = fallbackSnap.docs.map(mapBookmarkDoc).sort((a, b) => b.savedAt - a.savedAt);
        for (const d of fallbackSnap.docs) {
          knownExistingPaths.add(`users/${uid}/bookmarks/${d.id}`);
        }
        return { items, nextCursor: null, hasMore: false };
      } catch (fallbackErr) {
        handleFirestoreError(fallbackErr, OperationType.LIST, path);
      }
    }
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function upsertCloudBookmark(
  uid: string,
  bookmark: Omit<MangaBookmark, 'id' | 'savedAt'> & { id?: string; savedAt?: number }
): Promise<MangaBookmark | null> {
  if (!/^[a-z0-9-]{2,80}$/.test(bookmark.seriesSlug)) return null;
  const chapterId = bookmark.chapterId.trim().slice(0, 128);
  const panelId = bookmark.panelId.trim().slice(0, 128);
  if (!chapterId || !panelId) return null;

  const id =
    bookmark.id && /^[a-zA-Z0-9_-]{1,128}$/.test(bookmark.id)
      ? bookmark.id
      : makeBookmarkId(bookmark.seriesSlug, chapterId, panelId);
  const path = `users/${uid}/bookmarks/${id}`;
  const ref = doc(db, 'users', uid, 'bookmarks', id);

  const normalized: MangaBookmark = {
    id,
    seriesSlug: bookmark.seriesSlug,
    seriesTitle: (bookmark.seriesTitle || bookmark.seriesSlug).trim().slice(0, 200) || bookmark.seriesSlug,
    chapterId,
    chapterNumber: Math.max(0, Math.min(10000, Number(bookmark.chapterNumber) || 0)),
    chapterTitle: (bookmark.chapterTitle || '').trim().slice(0, 200),
    panelId,
    panelNumber: Math.max(1, Math.min(1000, Math.round(Number(bookmark.panelNumber) || 1))),
    pageNumber: Math.max(0, Math.min(1000, Math.round(Number(bookmark.pageNumber) || Number(bookmark.panelNumber) || 1))),
    snippet: (bookmark.snippet || '').trim().slice(0, 300),
    savedAt: typeof bookmark.savedAt === 'number' && bookmark.savedAt >= 0 ? bookmark.savedAt : Date.now(),
  };

  await smartUpsertDoc({
    path,
    ref,
    updatePayload: {
      seriesTitle: normalized.seriesTitle,
      chapterNumber: normalized.chapterNumber,
      chapterTitle: normalized.chapterTitle,
      panelNumber: normalized.panelNumber,
      pageNumber: normalized.pageNumber,
      snippet: normalized.snippet,
      savedAt: normalized.savedAt,
      updatedAt: serverTimestamp(),
    },
    createPayload: {
      id: normalized.id,
      ownerId: uid,
      seriesSlug: normalized.seriesSlug,
      seriesTitle: normalized.seriesTitle,
      chapterId: normalized.chapterId,
      chapterNumber: normalized.chapterNumber,
      chapterTitle: normalized.chapterTitle,
      panelId: normalized.panelId,
      panelNumber: normalized.panelNumber,
      pageNumber: normalized.pageNumber,
      snippet: normalized.snippet,
      savedAt: normalized.savedAt,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    },
  });

  return normalized;
}

export async function deleteCloudBookmark(uid: string, id: string): Promise<void> {
  const cleanId = sanitizeDocId(id, '');
  if (!cleanId) return;
  const path = `users/${uid}/bookmarks/${cleanId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'bookmarks', cleanId));
    knownExistingPaths.delete(path);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// --- 5. Private User Series, Lightweight Paginated Chapters & On-Demand Chapter Panels ---

export async function loadUserSeriesPage(
  uid: string,
  options: { pageSize?: number; cursor?: PageCursor } = {}
): Promise<PaginatedResult<SeriesEntry>> {
  const path = `users/${uid}/series`;
  const pageSize = options.pageSize ?? SERIES_PAGE_SIZE;
  const colRef = collection(db, 'users', uid, 'series');

  const constraints: QueryConstraint[] = [
    where('ownerId', '==', uid),
    orderBy('updatedAt', 'desc'),
    orderBy(documentId(), 'desc'),
  ];
  if (options.cursor) {
    constraints.push(startAfter(options.cursor));
  }
  constraints.push(limit(pageSize + 1));

  try {
    const snap = await getDocs(query(colRef, ...constraints));
    const hasMore = snap.docs.length > pageSize;
    const pageDocs = hasMore ? snap.docs.slice(0, pageSize) : snap.docs;
    for (const d of pageDocs) {
      knownExistingPaths.add(`users/${uid}/series/${d.id}`);
    }
    return {
      items: pageDocs.map(mapUserSeriesDoc),
      nextCursor: hasMore ? pageDocs[pageDocs.length - 1] ?? null : null,
      hasMore,
    };
  } catch (error) {
    if (isFirestoreIndexError(error)) {
      console.warn('[Firestore] Deploy firestore.indexes.json for ordered series pagination; using bounded fallback.');
      try {
        const fallbackSnap = await getDocs(query(colRef, where('ownerId', '==', uid), limit(pageSize)));
        for (const d of fallbackSnap.docs) {
          knownExistingPaths.add(`users/${uid}/series/${d.id}`);
        }
        return {
          items: fallbackSnap.docs.map(mapUserSeriesDoc),
          nextCursor: null,
          hasMore: false,
        };
      } catch (fallbackErr) {
        handleFirestoreError(fallbackErr, OperationType.LIST, path);
      }
    }
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function loadUserSeriesChaptersPage(
  uid: string,
  seriesSlug: string,
  options: { pageSize?: number; cursor?: PageCursor } = {}
): Promise<PaginatedResult<ChapterSummary>> {
  if (!/^[a-z0-9-]{2,80}$/.test(seriesSlug)) {
    return { items: [], nextCursor: null, hasMore: false };
  }
  const path = `users/${uid}/series/${seriesSlug}/chapters`;
  const pageSize = options.pageSize ?? CHAPTERS_PAGE_SIZE;
  const colRef = collection(db, 'users', uid, 'series', seriesSlug, 'chapters');

  const constraints: QueryConstraint[] = [
    where('ownerId', '==', uid),
    orderBy('chapterNumber', 'asc'),
    orderBy(documentId(), 'asc'),
  ];
  if (options.cursor) {
    constraints.push(startAfter(options.cursor));
  }
  constraints.push(limit(pageSize + 1));

  try {
    const snap = await getDocs(query(colRef, ...constraints));
    const hasMore = snap.docs.length > pageSize;
    const pageDocs = hasMore ? snap.docs.slice(0, pageSize) : snap.docs;
    for (const d of pageDocs) {
      knownExistingPaths.add(`users/${uid}/series/${seriesSlug}/chapters/${d.id}`);
    }
    return {
      items: pageDocs.map(mapChapterSummaryDoc),
      nextCursor: hasMore ? pageDocs[pageDocs.length - 1] ?? null : null,
      hasMore,
    };
  } catch (error) {
    if (isFirestoreIndexError(error)) {
      console.warn('[Firestore] Deploy firestore.indexes.json for ordered chapter pagination; using bounded fallback.');
      try {
        const fallbackSnap = await getDocs(query(colRef, where('ownerId', '==', uid), limit(pageSize)));
        const items = fallbackSnap.docs
          .map(mapChapterSummaryDoc)
          .sort((a, b) => a.chapter_number - b.chapter_number);
        for (const d of fallbackSnap.docs) {
          knownExistingPaths.add(`users/${uid}/series/${seriesSlug}/chapters/${d.id}`);
        }
        return { items, nextCursor: null, hasMore: false };
      } catch (fallbackErr) {
        handleFirestoreError(fallbackErr, OperationType.LIST, path);
      }
    }
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function loadUserChapterPanels(
  uid: string,
  seriesSlug: string,
  chapterId: string
): Promise<ChapterData['panels'] | null> {
  if (!/^[a-z0-9-]{2,80}$/.test(seriesSlug)) return null;
  const cleanId = sanitizeDocId(chapterId, '');
  if (!cleanId) return null;
  const path = `users/${uid}/series/${seriesSlug}/chapterPanels/${cleanId}`;
  try {
    const snap = await getDoc(doc(db, 'users', uid, 'series', seriesSlug, 'chapterPanels', cleanId));
    if (!snap.exists()) return null;
    knownExistingPaths.add(path);
    const data = snap.data();
    return Array.isArray(data.panels) ? (data.panels as ChapterData['panels']) : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

/**
 * Atomically publishes a user's manga series metadata, lightweight chapter summaries,
 * and split `chapterPanels` documents in chunked Firestore `writeBatch` commits.
 * Preserves immutable `createdAt` on existing documents and guarantees `existsAfter`
 * parent-child consistency in every batch.
 */
export async function publishUserSeriesAndChaptersAtomic(
  uid: string,
  series: SeriesEntry,
  chapters: PublishChapterInput[] = [],
  existingChapterIds: ReadonlySet<string> = new Set()
): Promise<void> {
  const slug = series.series_slug;
  if (!/^[a-z0-9-]{2,80}$/.test(slug)) {
    throw new Error('Invalid series slug format.');
  }

  const seriesPath = `users/${uid}/series/${slug}`;
  const seriesRef = doc(db, 'users', uid, 'series', slug);

  // Check series doc once if we don't yet know whether it exists (preserves createdAt & chapterCount max)
  let seriesExists = knownExistingPaths.has(seriesPath);
  let prevChapterCount = 0;
  if (!seriesExists) {
    try {
      const snap = await getDoc(seriesRef);
      if (snap.exists()) {
        seriesExists = true;
        knownExistingPaths.add(seriesPath);
        const prev = snap.data();
        prevChapterCount = typeof prev.chapterCount === 'number' ? prev.chapterCount : 0;
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, seriesPath);
    }
  }

  const startUrl = series.start_url.startsWith('https://')
    ? series.start_url.slice(0, 500)
    : 'https://tonarinoyj.jp/';
  const nextCount = Math.max(
    prevChapterCount,
    Math.min(5000, Math.max(0, Math.round(series.chapter_count || chapters.length || 0)))
  );

  // For single-chapter or small batch updates, confirm whether target chapter/panels docs already exist
  // so we never violate createdAt immutability on re-conversion or re-upload.
  const confirmedExistingChapters = new Set<string>(existingChapterIds);
  const confirmedExistingPanels = new Set<string>();
  if (chapters.length > 0 && chapters.length <= 10) {
    await Promise.all(
      chapters.map(async (ch) => {
        const chId = sanitizeDocId(ch.chapter_id, `chapter_${ch.chapter_number}`);
        const chPath = `users/${uid}/series/${slug}/chapters/${chId}`;
        if (knownExistingPaths.has(chPath)) {
          confirmedExistingChapters.add(chId);
        } else if (!confirmedExistingChapters.has(chId)) {
          const chSnap = await getDoc(doc(db, 'users', uid, 'series', slug, 'chapters', chId)).catch(() => null);
          if (chSnap?.exists()) {
            confirmedExistingChapters.add(chId);
            knownExistingPaths.add(chPath);
          }
        }
        const panelsPath = `users/${uid}/series/${slug}/chapterPanels/${chId}`;
        if (knownExistingPaths.has(panelsPath)) {
          confirmedExistingPanels.add(chId);
        } else if (ch.fullPanels || ch.panels) {
          const pSnap = await getDoc(doc(db, 'users', uid, 'series', slug, 'chapterPanels', chId)).catch(() => null);
          if (pSnap?.exists()) {
            confirmedExistingPanels.add(chId);
            knownExistingPaths.add(panelsPath);
          }
        }
      })
    );
  }

  const batches = planSeriesPublishBatches({ seriesSlug: slug, chapters });

  for (const plannedOps of batches) {
    const batch = writeBatch(db);
    const createdPathsInBatch: string[] = [];

    for (const op of plannedOps) {
      if (op.kind === 'series') {
        const cleanAuthor = (series.original_author ?? '').trim().slice(0, 160);
        const cleanPublisher = (series.source_publisher ?? '').trim().slice(0, 160);
        const cleanAttribution = (series.source_attribution ?? '').trim().slice(0, 500);
        if (seriesExists) {
          batch.update(seriesRef, {
            englishTitle: (series.english_title || series.series_title).slice(0, 160),
            japaneseTitle: (series.series_title || series.english_title).slice(0, 160),
            titleKana: (series.series_title_kana || series.series_title || series.english_title).slice(0, 200),
            coverImageUrl: safeUrl(series.cover_image_url, 1000),
            lastEpisodeUrl: safeUrl(series.last_episode_url, 500),
            manifestUrl: safeUrl(series.manifest_url, 500),
            chapterCount: nextCount,
            sourceType: series.source_type ?? 'scraped',
            originalAuthor: cleanAuthor,
            sourcePublisher: cleanPublisher,
            sourceAttribution: cleanAttribution,
            updatedAt: serverTimestamp(),
          });
        } else {
          batch.set(seriesRef, {
            seriesSlug: slug,
            ownerId: uid,
            englishTitle: (series.english_title || series.series_title).slice(0, 160),
            japaneseTitle: (series.series_title || series.english_title).slice(0, 160),
            titleKana: (series.series_title_kana || series.series_title || series.english_title).slice(0, 200),
            coverImageUrl: safeUrl(series.cover_image_url, 1000),
            sourceSite: (series.source_site || 'tonarinoyj.jp').slice(0, 120),
            startUrl,
            lastEpisodeUrl: safeUrl(series.last_episode_url, 500),
            manifestUrl: safeUrl(series.manifest_url, 500),
            chapterCount: nextCount,
            sourceType: series.source_type ?? 'scraped',
            originalAuthor: cleanAuthor,
            sourcePublisher: cleanPublisher,
            sourceAttribution: cleanAttribution,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          createdPathsInBatch.push(seriesPath);
        }
      } else if (op.kind === 'chapterSummary') {
        const ch = op.chapter;
        const chPath = `users/${uid}/series/${slug}/chapters/${op.chapterId}`;
        const chRef = doc(db, 'users', uid, 'series', slug, 'chapters', op.chapterId);
        const isExisting =
          confirmedExistingChapters.has(op.chapterId) || knownExistingPaths.has(chPath);

        if (isExisting) {
          batch.update(chRef, {
            chapterNumber: Math.max(0, Math.min(10000, Number(ch.chapter_number) || 0)),
            title: (ch.title || `Chapter ${ch.chapter_number}`).slice(0, 200),
            titleKana: (ch.title_kana || ch.title || '').slice(0, 250),
            sourceUri: safeUrl(ch.source_uri, 500),
            dataUrl: safeUrl(ch.data_url, 500),
            panelCount: Math.max(0, Math.min(500, Number(ch.panel_count) || 0)),
            hasSpacedKana: Boolean(ch.has_spaced_kana),
            hasPanelsDoc: op.hasPanelsDoc,
            updatedAt: serverTimestamp(),
          });
        } else {
          batch.set(chRef, {
            chapterId: op.chapterId,
            ownerId: uid,
            seriesSlug: slug,
            chapterNumber: Math.max(0, Math.min(10000, Number(ch.chapter_number) || 0)),
            title: (ch.title || `Chapter ${ch.chapter_number}`).slice(0, 200),
            titleKana: (ch.title_kana || ch.title || '').slice(0, 250),
            sourceUri: safeUrl(ch.source_uri, 500),
            dataUrl: safeUrl(ch.data_url, 500),
            panelCount: Math.max(0, Math.min(500, Number(ch.panel_count) || 0)),
            hasSpacedKana: Boolean(ch.has_spaced_kana),
            hasPanelsDoc: op.hasPanelsDoc,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          createdPathsInBatch.push(chPath);
        }
      } else if (op.kind === 'chapterPanels') {
        const panelsPath = `users/${uid}/series/${slug}/chapterPanels/${op.chapterId}`;
        const panelsRef = doc(db, 'users', uid, 'series', slug, 'chapterPanels', op.chapterId);
        const isExisting =
          confirmedExistingPanels.has(op.chapterId) || knownExistingPaths.has(panelsPath);

        if (isExisting) {
          batch.update(panelsRef, {
            panelCount: op.panels.length,
            panels: op.panels,
            updatedAt: serverTimestamp(),
          });
        } else {
          batch.set(panelsRef, {
            chapterId: op.chapterId,
            ownerId: uid,
            seriesSlug: slug,
            panelCount: op.panels.length,
            panels: op.panels,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          createdPathsInBatch.push(panelsPath);
        }
      }
    }

    try {
      await batch.commit();
      for (const p of createdPathsInBatch) {
        knownExistingPaths.add(p);
      }
      seriesExists = true;
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `users/${uid}/series/${slug}`);
    }
  }
}

// --- 5b. Public Community Gallery (Everyone's Shared Uploads) ---

export async function loadCommunitySeriesPage(
  options: { pageSize?: number; cursor?: PageCursor } = {}
): Promise<PaginatedResult<SeriesEntry>> {
  const path = 'communitySeries';
  const pageSize = options.pageSize ?? SERIES_PAGE_SIZE;
  const colRef = collection(db, 'communitySeries');

  const constraints: QueryConstraint[] = [
    where('visibility', '==', 'public'),
    orderBy('updatedAt', 'desc'),
    orderBy(documentId(), 'desc'),
  ];
  if (options.cursor) {
    constraints.push(startAfter(options.cursor));
  }
  constraints.push(limit(pageSize + 1));

  try {
    const snap = await getDocs(query(colRef, ...constraints));
    const hasMore = snap.docs.length > pageSize;
    const pageDocs = hasMore ? snap.docs.slice(0, pageSize) : snap.docs;
    for (const d of pageDocs) {
      knownExistingPaths.add(`communitySeries/${d.id}`);
    }
    return {
      items: pageDocs.map(mapCommunitySeriesDoc),
      nextCursor: hasMore ? pageDocs[pageDocs.length - 1] ?? null : null,
      hasMore,
    };
  } catch (error) {
    if (isFirestoreIndexError(error)) {
      console.warn('[Firestore] Deploy firestore.indexes.json for ordered communitySeries pagination; using bounded fallback.');
      try {
        const fallbackSnap = await getDocs(
          query(colRef, where('visibility', '==', 'public'), limit(pageSize))
        );
        return {
          items: fallbackSnap.docs.map(mapCommunitySeriesDoc),
          nextCursor: null,
          hasMore: false,
        };
      } catch (fallbackErr) {
        handleFirestoreError(fallbackErr, OperationType.LIST, path);
      }
    }
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function loadCommunitySeriesChaptersPage(
  seriesId: string,
  options: { pageSize?: number; cursor?: PageCursor } = {}
): Promise<PaginatedResult<ChapterSummary>> {
  if (!/^[a-z0-9-]{2,80}$/.test(seriesId)) {
    return { items: [], nextCursor: null, hasMore: false };
  }
  const path = `communitySeries/${seriesId}/chapters`;
  const pageSize = options.pageSize ?? CHAPTERS_PAGE_SIZE;
  const colRef = collection(db, 'communitySeries', seriesId, 'chapters');

  const constraints: QueryConstraint[] = [
    where('visibility', '==', 'public'),
    orderBy('chapterNumber', 'asc'),
    orderBy(documentId(), 'asc'),
  ];
  if (options.cursor) {
    constraints.push(startAfter(options.cursor));
  }
  constraints.push(limit(pageSize + 1));

  try {
    const snap = await getDocs(query(colRef, ...constraints));
    const hasMore = snap.docs.length > pageSize;
    const pageDocs = hasMore ? snap.docs.slice(0, pageSize) : snap.docs;
    return {
      items: pageDocs.map(mapChapterSummaryDoc),
      nextCursor: hasMore ? pageDocs[pageDocs.length - 1] ?? null : null,
      hasMore,
    };
  } catch (error) {
    if (isFirestoreIndexError(error)) {
      console.warn('[Firestore] Deploy firestore.indexes.json for ordered community chapters; using bounded fallback.');
      try {
        const fallbackSnap = await getDocs(
          query(colRef, where('visibility', '==', 'public'), limit(pageSize))
        );
        const items = fallbackSnap.docs
          .map(mapChapterSummaryDoc)
          .sort((a, b) => a.chapter_number - b.chapter_number);
        return { items, nextCursor: null, hasMore: false };
      } catch (fallbackErr) {
        handleFirestoreError(fallbackErr, OperationType.LIST, path);
      }
    }
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function loadCommunityChapterPanels(
  seriesId: string,
  chapterId: string
): Promise<ChapterData['panels'] | null> {
  if (!/^[a-z0-9-]{2,80}$/.test(seriesId)) return null;
  const cleanId = sanitizeDocId(chapterId, '');
  if (!cleanId) return null;
  const path = `communitySeries/${seriesId}/chapterPanels/${cleanId}`;
  try {
    const snap = await getDoc(doc(db, 'communitySeries', seriesId, 'chapterPanels', cleanId));
    if (!snap.exists()) return null;
    const data = snap.data();
    return Array.isArray(data.panels) ? (data.panels as ChapterData['panels']) : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

/**
 * Publishes a user's uploaded manga series & chapters into the public `/communitySeries` gallery
 * so everyone can discover and read it with clear creator & source attribution.
 * Returns the published SeriesEntry (with its deterministic community `series_slug`).
 */
export async function publishCommunitySeriesAndChaptersAtomic(
  user: User,
  series: SeriesEntry,
  chapters: PublishChapterInput[] = []
): Promise<SeriesEntry> {
  const uid = user.uid;
  const uploaderName = (user.displayName || 'Community Member').trim().slice(0, 80) || 'Community Member';
  const communityId = buildCommunitySeriesId(uid, series.series_slug);
  const seriesPath = `communitySeries/${communityId}`;
  const seriesRef = doc(db, 'communitySeries', communityId);

  let seriesExists = knownExistingPaths.has(seriesPath);
  let prevChapterCount = 0;
  if (!seriesExists) {
    try {
      const snap = await getDoc(seriesRef);
      if (snap.exists()) {
        seriesExists = true;
        knownExistingPaths.add(seriesPath);
        const prev = snap.data();
        prevChapterCount = typeof prev.chapterCount === 'number' ? prev.chapterCount : 0;
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, seriesPath);
    }
  }

  const nextCount = Math.max(
    prevChapterCount,
    Math.min(5000, Math.max(0, Math.round(series.chapter_count || chapters.length || 0)))
  );

  const confirmedExistingChapters = new Set<string>();
  const confirmedExistingPanels = new Set<string>();
  if (chapters.length > 0 && chapters.length <= 10) {
    await Promise.all(
      chapters.map(async (ch) => {
        const chId = sanitizeDocId(ch.chapter_id, `chapter_${ch.chapter_number}`);
        const chPath = `communitySeries/${communityId}/chapters/${chId}`;
        if (knownExistingPaths.has(chPath)) {
          confirmedExistingChapters.add(chId);
        } else {
          const chSnap = await getDoc(doc(db, 'communitySeries', communityId, 'chapters', chId)).catch(() => null);
          if (chSnap?.exists()) {
            confirmedExistingChapters.add(chId);
            knownExistingPaths.add(chPath);
          }
        }
        const panelsPath = `communitySeries/${communityId}/chapterPanels/${chId}`;
        if (knownExistingPaths.has(panelsPath)) {
          confirmedExistingPanels.add(chId);
        } else if (ch.fullPanels || ch.panels) {
          const pSnap = await getDoc(doc(db, 'communitySeries', communityId, 'chapterPanels', chId)).catch(() => null);
          if (pSnap?.exists()) {
            confirmedExistingPanels.add(chId);
            knownExistingPaths.add(panelsPath);
          }
        }
      })
    );
  }

  const cleanAuthor = (series.original_author ?? '').trim().slice(0, 160);
  const cleanPublisher = (series.source_publisher ?? '').trim().slice(0, 160);
  const cleanAttribution = (series.source_attribution ?? '').trim().slice(0, 500);
  const cleanSourceType = series.source_type === 'scraped' ? 'scraped' : 'uploaded';
  const cleanStartUrl = safeUrl(series.start_url, 500);

  const batches = planSeriesPublishBatches({ seriesSlug: communityId, chapters });
  for (const plannedOps of batches) {
    const batch = writeBatch(db);
    const createdPathsInBatch: string[] = [];

    for (const op of plannedOps) {
      if (op.kind === 'series') {
        if (seriesExists) {
          batch.update(seriesRef, {
            uploaderName,
            englishTitle: (series.english_title || series.series_title).slice(0, 160),
            japaneseTitle: (series.series_title || series.english_title).slice(0, 160),
            titleKana: (series.series_title_kana || series.series_title || series.english_title).slice(0, 200),
            coverImageUrl: safeUrl(series.cover_image_url, 1000),
            sourceSite: (series.source_site || 'community-upload').slice(0, 120),
            startUrl: cleanStartUrl,
            originalAuthor: cleanAuthor,
            sourcePublisher: cleanPublisher,
            sourceAttribution: cleanAttribution,
            manifestUrl: safeUrl(series.manifest_url, 500),
            chapterCount: nextCount,
            sourceType: cleanSourceType,
            updatedAt: serverTimestamp(),
          });
        } else {
          batch.set(seriesRef, {
            seriesId: communityId,
            seriesSlug: series.series_slug,
            ownerId: uid,
            uploaderName,
            englishTitle: (series.english_title || series.series_title).slice(0, 160),
            japaneseTitle: (series.series_title || series.english_title).slice(0, 160),
            titleKana: (series.series_title_kana || series.series_title || series.english_title).slice(0, 200),
            coverImageUrl: safeUrl(series.cover_image_url, 1000),
            sourceSite: (series.source_site || 'community-upload').slice(0, 120),
            startUrl: cleanStartUrl,
            originalAuthor: cleanAuthor,
            sourcePublisher: cleanPublisher,
            sourceAttribution: cleanAttribution,
            manifestUrl: safeUrl(series.manifest_url, 500),
            chapterCount: nextCount,
            sourceType: cleanSourceType,
            visibility: 'public',
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          createdPathsInBatch.push(seriesPath);
        }
      } else if (op.kind === 'chapterSummary') {
        const ch = op.chapter;
        const chPath = `communitySeries/${communityId}/chapters/${op.chapterId}`;
        const chRef = doc(db, 'communitySeries', communityId, 'chapters', op.chapterId);
        const isExisting =
          confirmedExistingChapters.has(op.chapterId) || knownExistingPaths.has(chPath);

        if (isExisting) {
          batch.update(chRef, {
            chapterNumber: Math.max(0, Math.min(10000, Number(ch.chapter_number) || 0)),
            title: (ch.title || `Chapter ${ch.chapter_number}`).slice(0, 200),
            titleKana: (ch.title_kana || ch.title || '').slice(0, 250),
            sourceUri: safeUrl(ch.source_uri, 500),
            dataUrl: safeUrl(ch.data_url, 500),
            panelCount: Math.max(0, Math.min(500, Number(ch.panel_count) || 0)),
            hasSpacedKana: Boolean(ch.has_spaced_kana),
            hasPanelsDoc: op.hasPanelsDoc,
            updatedAt: serverTimestamp(),
          });
        } else {
          batch.set(chRef, {
            chapterId: op.chapterId,
            ownerId: uid,
            seriesId: communityId,
            chapterNumber: Math.max(0, Math.min(10000, Number(ch.chapter_number) || 0)),
            title: (ch.title || `Chapter ${ch.chapter_number}`).slice(0, 200),
            titleKana: (ch.title_kana || ch.title || '').slice(0, 250),
            sourceUri: safeUrl(ch.source_uri, 500),
            dataUrl: safeUrl(ch.data_url, 500),
            panelCount: Math.max(0, Math.min(500, Number(ch.panel_count) || 0)),
            hasSpacedKana: Boolean(ch.has_spaced_kana),
            hasPanelsDoc: op.hasPanelsDoc,
            visibility: 'public',
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          createdPathsInBatch.push(chPath);
        }
      } else if (op.kind === 'chapterPanels') {
        const panelsPath = `communitySeries/${communityId}/chapterPanels/${op.chapterId}`;
        const panelsRef = doc(db, 'communitySeries', communityId, 'chapterPanels', op.chapterId);
        const isExisting =
          confirmedExistingPanels.has(op.chapterId) || knownExistingPaths.has(panelsPath);

        if (isExisting) {
          batch.update(panelsRef, {
            panelCount: op.panels.length,
            panels: op.panels,
            updatedAt: serverTimestamp(),
          });
        } else {
          batch.set(panelsRef, {
            chapterId: op.chapterId,
            ownerId: uid,
            seriesId: communityId,
            panelCount: op.panels.length,
            panels: op.panels,
            visibility: 'public',
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          createdPathsInBatch.push(panelsPath);
        }
      }
    }

    try {
      await batch.commit();
      for (const p of createdPathsInBatch) {
        knownExistingPaths.add(p);
      }
      seriesExists = true;
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, seriesPath);
    }
  }

  return {
    ...series,
    series_slug: communityId,
    chapter_count: nextCount,
    is_community: true,
    created_by_uid: uid,
    created_by_name: uploaderName,
  };
}

// --- 6. Permanent Account Cloud Data Deletion (Apple App Store Guideline 5.1.1(v)) ---

async function deleteCollectionInBatches(
  uid: string,
  colPath: string,
  colRef: ReturnType<typeof collection>
): Promise<void> {
  const BATCH_LIMIT = 150;
  for (;;) {
    const snap = await getDocs(query(colRef, where('ownerId', '==', uid), limit(BATCH_LIMIT)));
    if (snap.empty) break;
    const batch = writeBatch(db);
    for (const d of snap.docs) {
      batch.delete(d.ref);
    }
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, colPath);
    }
    if (snap.docs.length < BATCH_LIMIT) break;
  }
}

/**
 * Permanently deletes every Firestore document owned by `uid` under `/users/{uid}/**`
 * and `/communitySeries/**` owned by `uid`, followed by the root `/users/{uid}` profile document.
 */
export async function deleteAllUserCloudData(uid: string): Promise<void> {
  if (!uid || !/^[a-zA-Z0-9_-]{1,128}$/.test(uid)) {
    throw new Error('Invalid user profile ID.');
  }

  // 1. Delete flat user subcollections
  await deleteCollectionInBatches(uid, `users/${uid}/island`, collection(db, 'users', uid, 'island'));
  await deleteCollectionInBatches(uid, `users/${uid}/progress`, collection(db, 'users', uid, 'progress'));
  await deleteCollectionInBatches(uid, `users/${uid}/bookmarks`, collection(db, 'users', uid, 'bookmarks'));

  // 2. Delete each user series along with its nested `chapters` and split `chapterPanels`
  const seriesCol = collection(db, 'users', uid, 'series');
  for (;;) {
    const seriesSnap = await getDocs(query(seriesCol, where('ownerId', '==', uid), limit(50)));
    if (seriesSnap.empty) break;

    for (const sDoc of seriesSnap.docs) {
      const slug = sDoc.id;
      const chaptersCol = collection(db, 'users', uid, 'series', slug, 'chapters');
      for (;;) {
        const chSnap = await getDocs(query(chaptersCol, where('ownerId', '==', uid), limit(100)));
        if (chSnap.empty) break;

        const batch = writeBatch(db);
        for (const chDoc of chSnap.docs) {
          const chData = chDoc.data();
          if (chData.hasPanelsDoc === true) {
            batch.delete(doc(db, 'users', uid, 'series', slug, 'chapterPanels', chDoc.id));
          }
          batch.delete(chDoc.ref);
        }
        try {
          await batch.commit();
        } catch (error) {
          handleFirestoreError(error, OperationType.DELETE, `users/${uid}/series/${slug}/chapters`);
        }
        if (chSnap.docs.length < 100) break;
      }

      try {
        await deleteDoc(sDoc.ref);
      } catch (error) {
        handleFirestoreError(error, OperationType.DELETE, `users/${uid}/series/${slug}`);
      }
    }

    if (seriesSnap.docs.length < 50) break;
  }

  // 2b. Delete community gallery series uploaded by this user
  try {
    const commCol = collection(db, 'communitySeries');
    const commSnap = await getDocs(
      query(commCol, where('visibility', '==', 'public'), where('ownerId', '==', uid), limit(50))
    );
    for (const cDoc of commSnap.docs) {
      const cid = cDoc.id;
      const chSnap = await getDocs(
        query(collection(db, 'communitySeries', cid, 'chapters'), where('visibility', '==', 'public'), limit(100))
      );
      if (!chSnap.empty) {
        const batch = writeBatch(db);
        for (const chDoc of chSnap.docs) {
          const chData = chDoc.data();
          if (chData.hasPanelsDoc === true) {
            batch.delete(doc(db, 'communitySeries', cid, 'chapterPanels', chDoc.id));
          }
          batch.delete(chDoc.ref);
        }
        await batch.commit();
      }
      await deleteDoc(cDoc.ref);
    }
  } catch {
    // Non-blocking if composite index for ownerId+visibility is not deployed yet
  }

  // 3. Delete root user profile document last
  const profilePath = `users/${uid}`;
  try {
    await deleteDoc(doc(db, 'users', uid));
  } catch (error) {
    if (!isFirestoreNotFoundError(error)) {
      handleFirestoreError(error, OperationType.DELETE, profilePath);
    }
  }

  resetFirestoreClientCache();
}

// --- 7. Community Moderation, DMCA / Content Reporting & Admin Queue ---

function mapCommunityReportDoc(d: QueryDocumentSnapshot<DocumentData>): CommunityReportEntry {
  const data = d.data();
  const createdAt = data.createdAt as { toMillis?: () => number } | undefined;
  const reasonRaw = String(data.reason ?? 'other');
  const reason: CommunityReportReason =
    reasonRaw === 'copyright' ||
    reasonRaw === 'inappropriate' ||
    reasonRaw === 'spam' ||
    reasonRaw === 'wrong-attribution'
      ? reasonRaw
      : 'other';
  const statusRaw = String(data.status ?? 'open');
  const status: CommunityReportStatus =
    statusRaw === 'resolved' || statusRaw === 'dismissed' ? statusRaw : 'open';
  return {
    reportId: String(data.reportId ?? d.id),
    seriesId: String(data.seriesId ?? ''),
    seriesTitle: String(data.seriesTitle ?? data.seriesId ?? ''),
    reporterId: String(data.reporterId ?? ''),
    reason,
    details: String(data.details ?? ''),
    status,
    resolutionNote: typeof data.resolutionNote === 'string' ? data.resolutionNote : undefined,
    createdAtMs: typeof createdAt?.toMillis === 'function' ? createdAt.toMillis() : Date.now(),
  };
}

/**
 * Checks whether the currently signed-in user has an `/admins/{uid}` document.
 * Non-admins receive `false` (never throws on not-found).
 */
export async function checkIsFirestoreAdmin(uid: string): Promise<boolean> {
  if (!uid || !/^[a-zA-Z0-9_-]{1,128}$/.test(uid)) return false;
  try {
    const snap = await getDoc(doc(db, 'admins', uid));
    return snap.exists();
  } catch {
    return false;
  }
}

/**
 * Deletes a Community Gallery series along with its nested chapters and chapterPanels.
 * Allowed by Firestore rules for the upload owner OR a verified admin in `/admins/{uid}`.
 */
export async function deleteCommunitySeriesAndChapters(seriesId: string): Promise<void> {
  if (!/^[a-z0-9-]{2,80}$/.test(seriesId)) {
    throw new Error('Invalid community series ID.');
  }
  const chaptersCol = collection(db, 'communitySeries', seriesId, 'chapters');
  for (;;) {
    const chSnap = await getDocs(query(chaptersCol, where('visibility', '==', 'public'), limit(100)));
    if (chSnap.empty) break;
    const batch = writeBatch(db);
    for (const chDoc of chSnap.docs) {
      const chData = chDoc.data();
      if (chData.hasPanelsDoc === true) {
        batch.delete(doc(db, 'communitySeries', seriesId, 'chapterPanels', chDoc.id));
      }
      batch.delete(chDoc.ref);
    }
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `communitySeries/${seriesId}/chapters`);
    }
    if (chSnap.docs.length < 100) break;
  }

  try {
    await deleteDoc(doc(db, 'communitySeries', seriesId));
    knownExistingPaths.delete(`communitySeries/${seriesId}`);
  } catch (error) {
    if (!isFirestoreNotFoundError(error)) {
      handleFirestoreError(error, OperationType.DELETE, `communitySeries/${seriesId}`);
    }
  }
}

export async function submitCommunityReport(params: {
  reporterUid: string;
  seriesId: string;
  seriesTitle: string;
  reason: CommunityReportReason;
  details: string;
}): Promise<CommunityReportEntry> {
  const reportId = buildCommunityReportId(params.reporterUid, params.seriesId);
  const path = `communityReports/${reportId}`;
  const ref = doc(db, 'communityReports', reportId);
  const cleanTitle = params.seriesTitle.trim().slice(0, 160) || params.seriesId;
  const cleanDetails = params.details.trim().slice(0, 1000);

  try {
    await setDoc(ref, {
      reportId,
      seriesId: params.seriesId,
      seriesTitle: cleanTitle,
      reporterId: params.reporterUid,
      reason: params.reason,
      details: cleanDetails,
      status: 'open',
      resolutionNote: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }

  return {
    reportId,
    seriesId: params.seriesId,
    seriesTitle: cleanTitle,
    reporterId: params.reporterUid,
    reason: params.reason,
    details: cleanDetails,
    status: 'open',
    createdAtMs: Date.now(),
  };
}

export async function loadOpenCommunityReportsPage(
  pageSize = 25
): Promise<CommunityReportEntry[]> {
  const path = 'communityReports';
  const colRef = collection(db, 'communityReports');
  try {
    const snap = await getDocs(
      query(
        colRef,
        where('status', '==', 'open'),
        orderBy('createdAt', 'desc'),
        orderBy(documentId(), 'desc'),
        limit(pageSize)
      )
    );
    return snap.docs.map(mapCommunityReportDoc);
  } catch (error) {
    if (isFirestoreIndexError(error)) {
      const fallbackSnap = await getDocs(
        query(colRef, where('status', '==', 'open'), limit(pageSize))
      );
      return fallbackSnap.docs
        .map(mapCommunityReportDoc)
        .sort((a, b) => b.createdAtMs - a.createdAtMs);
    }
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function resolveCommunityReport(params: {
  reportId: string;
  status: 'resolved' | 'dismissed';
  resolutionNote: string;
}): Promise<void> {
  const cleanId = sanitizeDocId(params.reportId, '');
  if (!cleanId) return;
  const path = `communityReports/${cleanId}`;
  try {
    await updateDoc(doc(db, 'communityReports', cleanId), {
      status: params.status,
      resolutionNote: params.resolutionNote.trim().slice(0, 500),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

