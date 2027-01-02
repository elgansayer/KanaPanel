import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  documentId,
  getCountFromServer,
  getDoc,
  getDocFromServer,
  getDocs,
  getDocsFromServer,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  startAfter,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type DocumentData,
  type DocumentReference,
  type QueryConstraint,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import { assertFirebaseAccount, db, handleFirestoreError, OperationType } from '../firebase';
import { deleteAiReportsOf } from './aiReports';
import { cleanDictionaryAttribution } from '../utils/dictionary';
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
  chunkUniqueIds,
  isFirestoreIndexError,
  isFirestoreNotFoundError,
  planSeriesPublishBatches,
  retryTransientFirestoreWrite,
  sanitizeDocId,
  UpsertQueue,
  type PublishChapterInput,
} from '../utils/firestorePlan';
import {
  makeBookmarkId,
  islandLanguages,
  islandSourceFields,
  makeIslandItemId,
  canApplyProgressWrite,
  progressRevision,
  sanitizePanelPlace,
  sanitizeReadChapters,
  sanitizeSettings,
} from '../utils/readerState';
import { savedLanguage, UNKNOWN_LANGUAGE } from '../utils/languages';
import { cleanTags, mergeInferredTagFields, publicTagCodes, restoreUserTagFields, serializeUserTagFields } from '../utils/comicTags';
import { buildCommunitySeriesId } from '../utils/pdfUploadHelper';
import { buildCommunityReportId } from '../utils/moderationHelper';
import { decodeIdentification, encodeIdentification, mergeImportedIdentification, validCoverDataUrl, withIdentification } from '../utils/libraryIdentification';

import { changeEditionPreference } from '../utils/comicEditions';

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

/** Stored when an upload has no source link, because the database rules require an https address. */
const NO_SOURCE_URL = 'https://kanapanel.com/';

export const ISLAND_PAGE_SIZE = 25;
export const BOOKMARKS_PAGE_SIZE = 25;
export const GALLERY_BOOKMARKS_PAGE_SIZE = 24;
export const PROGRESS_PAGE_SIZE = 24;
export const SERIES_PAGE_SIZE = 24;
export const CHAPTERS_PAGE_SIZE = 50;
export const REPORTS_PAGE_SIZE = 25;

// In-memory tracker of known existing document paths for the signed-in user,
// avoiding redundant pre-write getDoc reads on repeated saves.
const knownExistingPaths = new Set<string>();
const upserts = new UpsertQueue(knownExistingPaths);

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
  const dictionary = data.kind === 'word' && cleanDictionaryAttribution(data.dictionary);
  return {
    id: String(data.id ?? d.id),
    kind: data.kind === 'sentence' ? 'sentence' : 'word',
    kana: String(data.kana ?? ''),
    originalJp: typeof data.originalJp === 'string' ? data.originalJp : '',
    romaji: String(data.romaji ?? ''),
    translation: String(data.translation ?? ''),
    ...islandLanguages(data.lang, data.translationLang),
    ...(dictionary && { dictionary }),
    seriesTitle: String(data.seriesTitle ?? ''),
    chapterTitle: String(data.chapterTitle ?? ''),
    ...islandSourceFields(data),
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
    ...sanitizePanelPlace(data),
    updatedAt: typeof data.updatedAt?.toMillis === 'function' ? data.updatedAt.toMillis() : undefined,
    revision: typeof data.revision === 'string' ? data.revision : undefined,
  };
}

function comicDetails(data: DocumentData, includeCustomTags = true) {
  const privateTags = restoreUserTagFields(data);
  return {
    tags: data.tags && (includeCustomTags ? privateTags.tags : publicTagCodes(data.tags)),
    description: typeof data.description === 'string' ? data.description : undefined,
    collection: typeof data.collection === 'string' ? data.collection : undefined,
    collection_order: typeof data.collectionOrder === 'number' ? data.collectionOrder : undefined,
    ...(includeCustomTags && { removed_tags: privateTags.removed_tags }),
  };
}

function listingFields(series: SeriesEntry, includeCustomTags = true) {
  return {
    ...(includeCustomTags ? serializeUserTagFields(series.tags, series.removed_tags) : { tags: publicTagCodes(series.tags) }),
    description: series.description?.trim() ?? '',
    collection: series.collection?.trim() ?? '',
    collectionOrder: series.collection_order ?? null,
  };
}

function identificationFields(series: SeriesEntry) {
  const encoded = encodeIdentification(series.identification);
  const cover = series.identification?.coverDataUrl;
  return {
    ...(encoded && {
      identification: encoded,
      comicFingerprints: indexedComicFingerprints(series.identification),
    }),
    ...(validCoverDataUrl(cover) && { identificationCover: cover }),
  };
}

function indexedComicFingerprints(details: SeriesEntry['identification']): string[] {
  const hashes = [details?.fingerprint, ...details?.fingerprints ?? []];
  return [...new Set(hashes.filter((value): value is string =>
    typeof value === 'string' && /^sha256-v1:[a-f0-9]{64}$/.test(value)
  ))].slice(0, 49);
}

export async function setAccountEditionPreference(uid: string, slug: string, preferred: boolean) {
  assertFirebaseAccount(uid);
  const ref = doc(db, 'users', uid, 'series', slug);
  return runTransaction(db, async (transaction) => {
    const snapshot = await transaction.get(ref);
    assertFirebaseAccount(uid);
    const data = snapshot.data();
    const current = decodeIdentification(data?.identification, data?.identificationCover);
    if (!current?.editionPreference) throw new Error('Missing edition');
    const changed = changeEditionPreference(current, preferred)!;
    if (changed.editionPreference?.updatedAt !== current.editionPreference.updatedAt) {
      const encoded = encodeIdentification(changed);
      if (!encoded) throw new Error('Invalid edition details');
      transaction.update(ref, { identification: encoded, updatedAt: serverTimestamp() });
    }
    return changed;
  });
}

/** A submission and its public copy must change together, even when only one was loaded in the gallery. */
export async function editComicDetails(uid: string, series: SeriesEntry, privateOnly = false) {
  if (privateOnly && series.is_community) throw new Error('Missing submission');
  const slug = series.account_slug ?? series.series_slug;
  const publicId = series.is_community ? series.series_slug : buildCommunitySeriesId(uid, slug);
  const privateRef = doc(db, 'users', uid, 'series', slug);
  const publicRef = doc(db, 'communitySeries', publicId);
  const fields = {
    ...listingFields(series),
    englishTitle: series.english_title,
    japaneseTitle: series.series_title,
    titleKana: series.series_title_kana,
    originalAuthor: series.original_author ?? '',
    sourcePublisher: series.source_publisher ?? '',
    updatedAt: serverTimestamp(),
  };
  await runTransaction(db, async (transaction) => {
    const [personal, shared] = await Promise.all([transaction.get(privateRef), privateOnly ? undefined : transaction.get(publicRef)]);
    assertFirebaseAccount(uid);
    const hasShare = shared?.exists() && shared.data().ownerId === uid && shared.data().seriesSlug === slug;
    if (privateOnly || !series.is_community ? !personal.exists() : !hasShare) throw new Error('Missing submission');
    if (!personal.exists() && 'customTags' in fields && fields.customTags.length) throw new Error('Missing submission');
    if (personal.exists()) {
      const stored = series.is_community ? {} : identificationFields(series);
      const language = series.is_community ? undefined : savedLanguage(series.language);
      transaction.update(privateRef, {
        ...fields, tagSuggestions: publicTagCodes(series.tag_suggestions),
        ...(language && { language }),
        ...stored,
        ...(privateOnly && !stored.identification && { identification: deleteField(), comicFingerprints: deleteField() }),
        ...(privateOnly && !stored.identificationCover && { identificationCover: deleteField() }),
      });
    }
    if (!privateOnly && hasShare) transaction.update(publicRef, {
      ...listingFields(series, false),
      englishTitle: series.english_title,
      japaneseTitle: series.series_title,
      titleKana: series.series_title_kana,
      originalAuthor: series.original_author ?? '',
      sourcePublisher: series.source_publisher ?? '',
      updatedAt: serverTimestamp(),
    });
  });
}

/** Retag the private account copy without overwriting concurrent edits or publishing personal data. */
export async function retagAccountComic(
  uid: string,
  slug: string,
  titleAtStart: string,
  inferred: Parameters<typeof mergeInferredTagFields>[1],
) {
  assertFirebaseAccount(uid);
  const ref = doc(db, 'users', uid, 'series', slug);
  return runTransaction(db, async (transaction) => {
    const snapshot = await transaction.get(ref);
    assertFirebaseAccount(uid);
    if (!snapshot.exists()) return undefined;
    const previous = snapshot.data();
    if (previous.englishTitle !== titleAtStart) return undefined;
    const saved = { ...restoreUserTagFields(previous), tag_suggestions: cleanTags(previous.tagSuggestions) };
    const tags = mergeInferredTagFields(saved, inferred);
    if (JSON.stringify(tags.tags) !== JSON.stringify(saved.tags) ||
        JSON.stringify(tags.tag_suggestions) !== JSON.stringify(saved.tag_suggestions)) {
      transaction.update(ref, {
        ...serializeUserTagFields(tags.tags, tags.removed_tags),
        tagSuggestions: publicTagCodes(tags.tag_suggestions),
        updatedAt: serverTimestamp(),
      });
    }
    return tags;
  });
}

function mapUserSeriesDoc(d: { id: string; data: () => DocumentData }): SeriesEntry {
  const data = d.data();
  return {
    ...comicDetails(data),
    identification: decodeIdentification(data.identification, data.identificationCover),
    tag_suggestions: cleanTags(data.tagSuggestions),
    series_slug: String(data.seriesSlug ?? d.id),
    english_title: String(data.englishTitle ?? data.japaneseTitle ?? d.id),
    series_title: String(data.japaneseTitle ?? data.englishTitle ?? d.id),
    series_title_kana: String(data.titleKana ?? data.japaneseTitle ?? d.id),
    cover_image_url: String(data.coverImageUrl ?? ''),
    source_site: String(data.sourceSite ?? ''),
    start_url: data.startUrl === NO_SOURCE_URL ? '' : String(data.startUrl ?? ''),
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
    language: savedLanguage(data.language),
    created_by_uid: String(data.ownerId ?? ''),
  };
}

function mapCommunitySeriesDoc(d: QueryDocumentSnapshot<DocumentData>): SeriesEntry {
  const data = d.data();
  return {
    ...comicDetails(data, false),
    account_slug: data.seriesSlug,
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
    language: savedLanguage(data.language),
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
 * - When `preferCreate` is true and the path isn't cached as existing (e.g., new island
 *   words or bookmarks), try `setDoc` first to save a failed `updateDoc` round-trip,
 *   falling back cleanly to `updateDoc` if the doc already existed from an earlier session.
 * - Otherwise try `updateDoc` and fall back to `setDoc` on `not-found`.
 */
async function smartUpsertDoc(params: {
  path: string;
  ref: ReturnType<typeof doc>;
  createPayload: Record<string, unknown>;
  updatePayload: Record<string, unknown>;
  preferCreate?: boolean;
}): Promise<void> {
  const { path, ref, createPayload, updatePayload, preferCreate = false } = params;
  try {
    await upserts.upsert(
      path,
      { create: () => setDoc(ref, createPayload), update: () => updateDoc(ref, updatePayload) },
      preferCreate
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

/**
 * Resolves which chapter summaries (and their paired `chapterPanels` docs via `hasPanelsDoc`)
 * already exist in Firestore using batched `where(documentId(), 'in', chunk)` queries (30 IDs/query)
 * instead of N+1 `getDoc` round-trips.
 */
async function fetchExistingChapterStates(params: {
  chaptersCol: ReturnType<typeof collection>;
  scopeConstraint: QueryConstraint;
  basePath: string;
  chapterIds: readonly string[];
}): Promise<{ existingChapters: Set<string>; existingPanels: Set<string> }> {
  const existingChapters = new Set<string>();
  const existingPanels = new Set<string>();
  const chunks = chunkUniqueIds(params.chapterIds);
  if (chunks.length === 0) {
    return { existingChapters, existingPanels };
  }

  await Promise.all(
    chunks.map(async (chunk) => {
      try {
        const snap = await getDocs(
          query(params.chaptersCol, params.scopeConstraint, where(documentId(), 'in', chunk))
        );
        for (const d of snap.docs) {
          existingChapters.add(d.id);
          knownExistingPaths.add(`${params.basePath}/chapters/${d.id}`);
          if (d.data().hasPanelsDoc === true) {
            existingPanels.add(d.id);
            knownExistingPaths.add(`${params.basePath}/chapterPanels/${d.id}`);
          }
        }
      } catch {
        // Fallback to bounded parallel getDoc checks if a query precondition fails
        await Promise.all(
          chunk.map(async (chId) => {
            const snap = await getDoc(doc(params.chaptersCol, chId)).catch(() => null);
            if (snap?.exists()) {
              existingChapters.add(chId);
              knownExistingPaths.add(`${params.basePath}/chapters/${chId}`);
              if (snap.data().hasPanelsDoc === true) {
                existingPanels.add(chId);
                knownExistingPaths.add(`${params.basePath}/chapterPanels/${chId}`);
              }
            }
          })
        );
      }
    })
  );

  return { existingChapters, existingPanels };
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
      // Accounts saved by an older version miss newer settings, so this device's choice stays.
      return sanitizeSettings({
        fontWeight: localSettings.fontWeight,
        wordTypeColours: localSettings.wordTypeColours,
        selectableText: localSettings.selectableText,
        pronunciationStroke: localSettings.pronunciationStroke,
        showPronunciationGuide: localSettings.showPronunciationGuide,
        showIpa: localSettings.showIpa,
        wordRomaji: localSettings.wordRomaji,
        wordPronunciationGuide: localSettings.wordPronunciationGuide,
        wordIpa: localSettings.wordIpa,
        wordEnglish: localSettings.wordEnglish,
        sentenceRomaji: localSettings.sentenceRomaji,
        sentencePronunciationGuide: localSettings.sentencePronunciationGuide,
        sentenceIpa: localSettings.sentenceIpa,
        sentenceEnglish: localSettings.sentenceEnglish,
        panelSwipeNext: localSettings.panelSwipeNext,
        panelZoomToBubble: localSettings.panelZoomToBubble,
        panelKeepControls: localSettings.panelKeepControls,
        readerLanguage: localSettings.readerLanguage,
        menusInEnglish: localSettings.menusInEnglish,
        letters: localSettings.letters,
        panelOrder: localSettings.panelOrder,
        pageLayout: localSettings.pageLayout,
        pageFit: localSettings.pageFit,
        ...data.settings,
      });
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
    // Firestore rules enforce `kind in ['word', 'sentence']`, so `all === word + sentence`
    // (2 aggregate queries instead of 3, cutting count query overhead by 33%).
    const [wordSnap, sentenceSnap] = await Promise.all([
      getCountFromServer(query(colRef, where('ownerId', '==', uid), where('kind', '==', 'word'))),
      getCountFromServer(query(colRef, where('ownerId', '==', uid), where('kind', '==', 'sentence'))),
    ]);
    const word = wordSnap.data().count;
    const sentence = sentenceSnap.data().count;
    return {
      all: word + sentence,
      word,
      sentence,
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

/** Export one server snapshot rather than a visible page or a possibly incomplete local cache. */
export async function loadUserIslandForExport(uid: string, signal: AbortSignal): Promise<LanguageIslandItem[]> {
  assertFirebaseAccount(uid, signal);
  const snapshot = await getDocsFromServer(query(collection(db, 'users', uid, 'island'), where('ownerId', '==', uid)));
  assertFirebaseAccount(uid, signal);
  return snapshot.docs.map(mapIslandDoc).sort((a, b) => b.savedAt - a.savedAt || b.id.localeCompare(a.id));
}

export async function upsertCloudIslandItem(
  uid: string,
  item: Omit<LanguageIslandItem, 'id' | 'savedAt'> & { id?: string; savedAt?: number }
): Promise<LanguageIslandItem> {
  const id =
    item.id && /^[a-zA-Z0-9_-]{1,128}$/.test(item.id)
      ? item.id
      : makeIslandItemId(item.kind, item.kana, item.lang);
  const path = `users/${uid}/island/${id}`;
  const ref = doc(db, 'users', uid, 'island', id);
  const savedAt = item.savedAt ?? Date.now();
  const source = islandSourceFields(item);
  const dictionary = item.kind === 'word' && cleanDictionaryAttribution(item.dictionary);
  const normalized: LanguageIslandItem = {
    id,
    kind: item.kind,
    kana: item.kana.slice(0, 500),
    originalJp: item.originalJp.slice(0, 500),
    romaji: item.romaji.slice(0, 800),
    translation: item.translation.slice(0, 800),
    ...islandLanguages(item.lang, item.translationLang),
    ...(dictionary && { dictionary }),
    seriesTitle: item.seriesTitle.slice(0, 200),
    chapterTitle: item.chapterTitle.slice(0, 200),
    ...source,
    savedAt,
  };

  const languages = islandLanguages(normalized.lang, normalized.translationLang);

  await smartUpsertDoc({
    path,
    ref,
    preferCreate: true,
    updatePayload: {
      kana: normalized.kana,
      originalJp: normalized.originalJp,
      romaji: normalized.romaji,
      translation: normalized.translation,
      dictionary: normalized.dictionary ?? deleteField(),
      ...languages,
      seriesTitle: normalized.seriesTitle,
      chapterTitle: normalized.chapterTitle,
      ...source,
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
      ...(normalized.dictionary && { dictionary: normalized.dictionary }),
      ...languages,
      seriesTitle: normalized.seriesTitle,
      chapterTitle: normalized.chapterTitle,
      ...source,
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
    upserts.deleted(path);
    await deleteDoc(doc(db, 'users', uid, 'island', cleanId));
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
  record: SeriesProgressRecord,
  expectedRevision: string | null
): Promise<{ applied: boolean; record: SeriesProgressRecord | null; conflict?: boolean }> {
  if (!/^[a-z0-9-]{2,80}$/.test(record.seriesSlug)) return { applied: false, record: null };
  const ref = doc(db, 'users', uid, 'progress', record.seriesSlug);
  const cleanRead = sanitizeReadChapters(record.readChapters);
  const cleanScroll = Math.max(0, Math.min(1000000, Math.round(record.scrollY || 0)));
  const cleanChapterId = (record.lastChapterId || '').slice(0, 128);
  const place = { panelId: '', panelNumber: 1, ...sanitizePanelPlace({ ...record }) };

  const revision = crypto.randomUUID();
  try {
    const result = await runTransaction(db, async (transaction) => {
      const snap = await transaction.get(ref);
      const current = snap.exists() ? mapProgressDoc(snap) : null;
      if (!canApplyProgressWrite(expectedRevision, current)) return { applied: false, record: current, conflict: true };
      const common = {
        lastChapterId: cleanChapterId,
        scrollY: cleanScroll,
        readChapters: cleanRead,
        ...place,
        revision,
        updatedAt: serverTimestamp(),
      };
      if (snap.exists()) transaction.update(ref, common);
      else transaction.set(ref, {
        seriesSlug: record.seriesSlug,
        ownerId: uid,
        ...common,
        createdAt: serverTimestamp(),
      });
      return { applied: true, record: { ...record, ...place, revision, updatedAt: Date.now() } };
    });
    return result;
  } catch {
    // Offline transactions fail without queuing a stale position for a later overwrite.
    return { applied: false, record: null };
  }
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
    preferCreate: true,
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
    upserts.deleted(path);
    await deleteDoc(doc(db, 'users', uid, 'bookmarks', cleanId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// --- 5. Private User Series, Lightweight Paginated Chapters & On-Demand Chapter Panels ---

/** Load the owner's private fields even if this comic is past the first page of their library. */
export async function loadOwnComicDetails(uid: string, slug: string): Promise<SeriesEntry | undefined> {
  const record = await getDoc(doc(db, 'users', uid, 'series', slug));
  return record.exists() ? mapUserSeriesDoc(record) : undefined;
}

/** Find an exact match anywhere in the reader's account without scanning the library. */
export async function findOwnedComicFingerprints(uid: string, fingerprint: string): Promise<SeriesEntry[]> {
  if (!/^sha256-v1:[a-f0-9]{64}$/.test(fingerprint)) return [];
  assertFirebaseAccount(uid);
  const matches = await getDocs(query(collection(db, 'users', uid, 'series'),
    where('ownerId', '==', uid), where('comicFingerprints', 'array-contains', fingerprint), limit(20)));
  assertFirebaseAccount(uid);
  return matches.docs.map(mapUserSeriesDoc).filter((entry) => indexedComicFingerprints(entry.identification).includes(fingerprint));
}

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

/** Watch lightweight summaries only. A chapter can live in a server file instead of chapterPanels. */
export function watchUserChapters(
  uid: string,
  slug: string,
  receive: (items: ChapterSummary[]) => void,
  failed: () => void
): () => void {
  if (!/^[a-z0-9-]{2,80}$/.test(slug)) {
    failed();
    return () => {};
  }
  const path = `users/${uid}/series/${slug}/chapters`;
  return onSnapshot(
    query(collection(db, path), where('ownerId', '==', uid)),
    { includeMetadataChanges: true },
    (snap) => {
      // A partial local query must not replace the last complete offline chapter list.
      if (snap.metadata.fromCache) {
        if (!navigator.onLine) failed();
        return;
      }
      if (snap.metadata.hasPendingWrites) return;
      for (const d of snap.docs) knownExistingPaths.add(`${path}/${d.id}`);
      receive(snap.docs.map(mapChapterSummaryDoc).sort((a, b) => a.chapter_number - b.chapter_number));
    },
    failed
  );
}

export interface StoredChapterPanels {
  panels: ChapterData['panels'];
  updatedAt: number;
}

function toStoredPanels(data: Record<string, unknown>): StoredChapterPanels | null {
  if (!Array.isArray(data.panels)) return null;
  const updatedAt = data.updatedAt instanceof Timestamp ? data.updatedAt.toMillis() : 0;
  return { panels: data.panels as ChapterData['panels'], updatedAt };
}

export async function loadUserChapterPanels(
  uid: string,
  seriesSlug: string,
  chapterId: string
): Promise<StoredChapterPanels | null> {
  if (!/^[a-z0-9-]{2,80}$/.test(seriesSlug)) return null;
  const cleanId = sanitizeDocId(chapterId, '');
  if (!cleanId) return null;
  const path = `users/${uid}/series/${seriesSlug}/chapterPanels/${cleanId}`;
  try {
    const snap = await getDoc(doc(db, 'users', uid, 'series', seriesSlug, 'chapterPanels', cleanId));
    if (!snap.exists()) return null;
    knownExistingPaths.add(path);
    const data = snap.data();
    return toStoredPanels(data);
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
  existingChapterIds: ReadonlySet<string> = new Set(),
  requireNewUpload = false,
  signal?: AbortSignal,
  inferred?: Parameters<typeof mergeInferredTagFields>[1],
  appendToExisting = false,
): Promise<SeriesEntry> {
  assertFirebaseAccount(uid, signal);
  const slug = series.series_slug;
  if (!/^[a-z0-9-]{2,80}$/.test(slug)) {
    throw new Error('Invalid series slug format.');
  }

  const seriesPath = `users/${uid}/series/${slug}`;
  const seriesRef = doc(db, 'users', uid, 'series', slug);

  // Check series doc once if we don't yet know whether it exists (preserves createdAt & chapterCount max)
  let seriesExists = knownExistingPaths.has(seriesPath);
  let prevChapterCount = 0;
  const verifyUpload = requireNewUpload || appendToExisting;
  if (verifyUpload || !seriesExists || series.identification) {
    try {
      const snap = await (verifyUpload ? getDocFromServer(seriesRef) : getDoc(seriesRef));
      if (appendToExisting && !snap.exists()) throw new Error('Missing submission');
      if (verifyUpload && !snap.exists()) {
        seriesExists = false;
        knownExistingPaths.delete(seriesPath);
      }
      if (snap.exists()) {
        seriesExists = true;
        knownExistingPaths.add(seriesPath);
        const prev = snap.data();
        if (verifyUpload && prev.manifestUrl !== series.manifest_url) throw new Error('Upload identifier already in use.');
        prevChapterCount = typeof prev.chapterCount === 'number' ? prev.chapterCount : 0;
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, seriesPath);
    }
  }
  const startUrl = series.start_url.startsWith('https://')
    ? series.start_url.slice(0, 500)
    : NO_SOURCE_URL;
  const nextCount = Math.max(
    prevChapterCount,
    Math.min(5000, Math.max(0, Math.round(series.chapter_count || chapters.length || 0)))
  );

  // Only check existing chapters/panels when updating an already-existing series.
  // Brand-new series have 0 child docs (guaranteed by parent-child security rules),
  // and existing series use batched `in` queries (30 IDs/query) instead of N+1 getDoc calls.
  const confirmedExistingChapters = new Set<string>(existingChapterIds);
  const confirmedExistingPanels = new Set<string>();
  if (!appendToExisting && seriesExists && chapters.length > 0) {
    const idsToCheck: string[] = [];
    for (const ch of chapters) {
      const chId = sanitizeDocId(ch.chapter_id, `chapter_${ch.chapter_number}`);
      const chPath = `users/${uid}/series/${slug}/chapters/${chId}`;
      const panelsPath = `users/${uid}/series/${slug}/chapterPanels/${chId}`;
      const chCached = knownExistingPaths.has(chPath);
      const panelsCached = knownExistingPaths.has(panelsPath);
      if (chCached) confirmedExistingChapters.add(chId);
      if (panelsCached) confirmedExistingPanels.add(chId);
      const needsPanelsCheck = Boolean(ch.fullPanels || ch.panels) && !panelsCached;
      if (!chCached || needsPanelsCheck) {
        idsToCheck.push(chId);
      }
    }
    if (idsToCheck.length > 0) {
      const state = await fetchExistingChapterStates({
        chaptersCol: collection(db, 'users', uid, 'series', slug, 'chapters'),
        scopeConstraint: where('ownerId', '==', uid),
        basePath: `users/${uid}/series/${slug}`,
        chapterIds: idsToCheck,
      });
      for (const id of state.existingChapters) confirmedExistingChapters.add(id);
      for (const id of state.existingPanels) confirmedExistingPanels.add(id);
    }
  }

  const batches = planSeriesPublishBatches({ seriesSlug: slug, chapters });

  let published = series;
  for (const plannedOps of batches) {
    let committed: { paths: string[]; series: SeriesEntry };
    try {
      committed = await retryTransientFirestoreWrite(async (attempt) => {
        assertFirebaseAccount(uid, signal);
        if (attempt > 1 && !appendToExisting) {
          const parent = await (verifyUpload ? getDocFromServer(seriesRef) : getDoc(seriesRef));
          if (verifyUpload && parent.exists() && parent.data().manifestUrl !== series.manifest_url) {
            throw new Error('Upload identifier already in use.');
          }
          seriesExists = parent.exists();
          if (seriesExists) knownExistingPaths.add(seriesPath);
          else knownExistingPaths.delete(seriesPath);
          const chapterIds = plannedOps.filter((op) => op.kind === 'chapterSummary').map((op) => op.chapterId);
          const state = await fetchExistingChapterStates({
            chaptersCol: collection(db, 'users', uid, 'series', slug, 'chapters'),
            scopeConstraint: where('ownerId', '==', uid),
            basePath: `users/${uid}/series/${slug}`,
            chapterIds,
          });
          for (const id of chapterIds) {
            const chapterPath = `users/${uid}/series/${slug}/chapters/${id}`;
            const panelsPath = `users/${uid}/series/${slug}/chapterPanels/${id}`;
            if (state.existingChapters.has(id)) confirmedExistingChapters.add(id);
            else { confirmedExistingChapters.delete(id); knownExistingPaths.delete(chapterPath); }
            if (state.existingPanels.has(id)) confirmedExistingPanels.add(id);
            else { confirmedExistingPanels.delete(id); knownExistingPaths.delete(panelsPath); }
          }
        }
        const write = (batch: {
          set(ref: DocumentReference, data: DocumentData): void;
          update(ref: DocumentReference, data: DocumentData): void;
        }, current?: SeriesEntry, existingAppendChapters?: ReadonlySet<string>) => {
          const createdPathsInBatch: string[] = [];
          let stored = published;

          for (const op of plannedOps) {
            if (op.kind === 'series') {
              if (current && existingAppendChapters && !plannedOps.some(
                (candidate) => candidate.kind === 'chapterSummary' && !existingAppendChapters.has(candidate.chapterId)
              )) {
                stored = current;
                continue;
              }
              const cleanAuthor = (series.original_author ?? '').trim().slice(0, 160);
              const cleanPublisher = (series.source_publisher ?? '').trim().slice(0, 160);
              const cleanAttribution = (series.source_attribution ?? '').trim().slice(0, 500);
              const incomingDetails = appendToExisting && series.identification ? {
                metadata: {},
                fingerprint: series.identification.fingerprint,
                fingerprints: series.identification.fingerprints,
              } : series.identification;
              const identification = mergeImportedIdentification(current?.identification, incomingDetails);
              const incoming = withIdentification(series, identification);
              const privateIdentification = identificationFields(incoming);
              if (current) {
                const editorial = inferred || appendToExisting ? current : incoming;
                const merged = inferred ? mergeInferredTagFields(current, inferred) : current;
                stored = {
                  ...incoming,
                  ...(appendToExisting && {
                    cover_image_url: current.cover_image_url,
                    start_url: current.start_url,
                    last_episode_url: current.last_episode_url,
                    source_attribution: current.source_attribution,
                  }),
                  english_title: editorial.english_title,
                  series_title: editorial.series_title,
                  series_title_kana: editorial.series_title_kana,
                  original_author: editorial.original_author,
                  source_publisher: editorial.source_publisher,
                  description: current.description,
                  collection: current.collection,
                  collection_order: current.collection_order,
                  tags: merged.tags,
                  tag_suggestions: merged.tag_suggestions,
                  removed_tags: merged.removed_tags,
                  chapter_count: Math.max(nextCount, current.chapter_count),
                  language: appendToExisting ? current.language :
                    incoming.language && incoming.language !== UNKNOWN_LANGUAGE ? incoming.language : current.language,
                };
                batch.update(seriesRef, {
                  ...privateIdentification,
                  englishTitle: (stored.english_title || stored.series_title).slice(0, 160),
                  japaneseTitle: (stored.series_title || stored.english_title).slice(0, 160),
                  titleKana: (stored.series_title_kana || stored.series_title || stored.english_title).slice(0, 200),
                  coverImageUrl: safeUrl(stored.cover_image_url, 1000),
                  lastEpisodeUrl: safeUrl(stored.last_episode_url, 500),
                  manifestUrl: safeUrl(series.manifest_url, 500),
                  chapterCount: stored.chapter_count,
                  sourceType: series.source_type ?? 'scraped',
                  originalAuthor: (stored.original_author ?? '').trim().slice(0, 160),
                  sourcePublisher: (stored.source_publisher ?? '').trim().slice(0, 160),
                  sourceAttribution: (stored.source_attribution ?? '').trim().slice(0, 500),
                  ...(inferred && {
                    ...serializeUserTagFields(stored.tags, stored.removed_tags),
                    tagSuggestions: publicTagCodes(stored.tag_suggestions),
                  }),
                  // Pages that were not read say nothing about the comic's language
                  ...(stored.language && stored.language !== UNKNOWN_LANGUAGE && { language: stored.language }),
                  updatedAt: serverTimestamp(),
                });
              } else {
                stored = incoming;
                batch.set(seriesRef, {
                  ...privateIdentification,
                  seriesSlug: slug,
                  ownerId: uid,
                  ...(incoming.tags && listingFields(incoming)),
                  englishTitle: (incoming.english_title || incoming.series_title).slice(0, 160),
                  japaneseTitle: (incoming.series_title || incoming.english_title).slice(0, 160),
                  titleKana: (incoming.series_title_kana || incoming.series_title || incoming.english_title).slice(0, 200),
                  coverImageUrl: safeUrl(incoming.cover_image_url, 1000),
                  sourceSite: (incoming.source_site || 'Personal upload').slice(0, 120),
                  startUrl,
                  lastEpisodeUrl: safeUrl(incoming.last_episode_url, 500),
                  manifestUrl: safeUrl(incoming.manifest_url, 500),
                  chapterCount: nextCount,
                  sourceType: incoming.source_type ?? 'scraped',
                  originalAuthor: cleanAuthor,
                  sourcePublisher: cleanPublisher,
                  sourceAttribution: cleanAttribution,
                  tagSuggestions: publicTagCodes(incoming.tag_suggestions),
                  ...(incoming.language && { language: incoming.language }),
                  createdAt: serverTimestamp(),
                  updatedAt: serverTimestamp(),
                });
                createdPathsInBatch.push(seriesPath);
              }
            } else if (op.kind === 'chapterSummary') {
              if (existingAppendChapters?.has(op.chapterId)) continue;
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
              if (existingAppendChapters?.has(op.chapterId)) continue;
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

          return { paths: createdPathsInBatch, series: stored };
        };
        assertFirebaseAccount(uid, signal);
        if (appendToExisting || plannedOps.some((op) => op.kind === 'series')) {
          // Firestore retries when another device edits the parent while this chapter is being saved.
          const written = await runTransaction(db, async (transaction) => {
            const current = await transaction.get(seriesRef);
            assertFirebaseAccount(uid, signal);
            if (appendToExisting && (!current.exists() || current.data().sourceType !== 'uploaded')) throw new Error('Missing submission');
            if (verifyUpload && current.exists() && current.data().manifestUrl !== series.manifest_url) {
              throw new Error('Upload identifier already in use.');
            }
            const currentSeries = current.exists() ? mapUserSeriesDoc(current) : undefined;
            if (!appendToExisting) return write(transaction, currentSeries);
            // Replaying an append must retain changes made since its first publication.
            const existing = new Set<string>();
            await Promise.all(plannedOps.flatMap((op) => {
              if (op.kind !== 'chapterSummary') return [];
              const chapter = doc(db, 'users', uid, 'series', slug, 'chapters', op.chapterId);
              const panels = doc(db, 'users', uid, 'series', slug, 'chapterPanels', op.chapterId);
              return [Promise.all([transaction.get(chapter), transaction.get(panels)]).then((snapshots) => {
                if (snapshots.some((snapshot) => snapshot.exists())) existing.add(op.chapterId);
              })];
            }));
            assertFirebaseAccount(uid, signal);
            return write(transaction, currentSeries, existing);
          });
          assertFirebaseAccount(uid, signal);
          return written;
        }
        const batch = writeBatch(db);
        const written = write(batch);
        await batch.commit();
        assertFirebaseAccount(uid, signal);
        return written;
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `users/${uid}/series/${slug}`);
    }
    for (const p of committed.paths) {
      knownExistingPaths.add(p);
    }
    published = committed.series;
    seriesExists = true;
  }
  return published;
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

/** Address of a shared comic's files, or an empty string if the entry is already gone. */
export async function loadCommunityManifestUrl(seriesId: string): Promise<string> {
  if (!/^[a-z0-9-]{2,80}$/.test(seriesId)) return '';
  const snap = await getDoc(doc(db, 'communitySeries', seriesId));
  return String(snap.data()?.manifestUrl ?? '');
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
): Promise<StoredChapterPanels | null> {
  if (!/^[a-z0-9-]{2,80}$/.test(seriesId)) return null;
  const cleanId = sanitizeDocId(chapterId, '');
  if (!cleanId) return null;
  const path = `communitySeries/${seriesId}/chapterPanels/${cleanId}`;
  try {
    const snap = await getDoc(doc(db, 'communitySeries', seriesId, 'chapterPanels', cleanId));
    if (!snap.exists()) return null;
    const data = snap.data();
    return toStoredPanels(data);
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
  chapters: PublishChapterInput[] = [],
  signal?: AbortSignal,
): Promise<SeriesEntry> {
  const uid = user.uid;
  assertFirebaseAccount(uid, signal);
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
  if (seriesExists && chapters.length > 0) {
    const idsToCheck: string[] = [];
    for (const ch of chapters) {
      const chId = sanitizeDocId(ch.chapter_id, `chapter_${ch.chapter_number}`);
      const chPath = `communitySeries/${communityId}/chapters/${chId}`;
      const panelsPath = `communitySeries/${communityId}/chapterPanels/${chId}`;
      const chCached = knownExistingPaths.has(chPath);
      const panelsCached = knownExistingPaths.has(panelsPath);
      if (chCached) confirmedExistingChapters.add(chId);
      if (panelsCached) confirmedExistingPanels.add(chId);
      const needsPanelsCheck = Boolean(ch.fullPanels || ch.panels) && !panelsCached;
      if (!chCached || needsPanelsCheck) {
        idsToCheck.push(chId);
      }
    }
    if (idsToCheck.length > 0) {
      const state = await fetchExistingChapterStates({
        chaptersCol: collection(db, 'communitySeries', communityId, 'chapters'),
        scopeConstraint: where('visibility', '==', 'public'),
        basePath: `communitySeries/${communityId}`,
        chapterIds: idsToCheck,
      });
      for (const id of state.existingChapters) confirmedExistingChapters.add(id);
      for (const id of state.existingPanels) confirmedExistingPanels.add(id);
    }
  }

  const cleanAuthor = (series.original_author ?? '').trim().slice(0, 160);
  const cleanPublisher = (series.source_publisher ?? '').trim().slice(0, 160);
  const cleanAttribution = (series.source_attribution ?? '').trim().slice(0, 500);
  const cleanSourceType = series.source_type === 'scraped' ? 'scraped' : 'uploaded';
  const cleanStartUrl = safeUrl(series.start_url, 500);

  const batches = planSeriesPublishBatches({ seriesSlug: communityId, chapters });
  for (const plannedOps of batches) {
    let createdPathsInBatch: string[];
    try {
      createdPathsInBatch = await retryTransientFirestoreWrite(async (attempt) => {
        if (attempt > 1) {
          const parent = await getDoc(seriesRef);
          seriesExists = parent.exists();
          if (seriesExists) knownExistingPaths.add(seriesPath);
          else knownExistingPaths.delete(seriesPath);
          const chapterIds = plannedOps.filter((op) => op.kind === 'chapterSummary').map((op) => op.chapterId);
          const state = await fetchExistingChapterStates({
            chaptersCol: collection(db, 'communitySeries', communityId, 'chapters'),
            scopeConstraint: where('visibility', '==', 'public'),
            basePath: `communitySeries/${communityId}`,
            chapterIds,
          });
          for (const id of chapterIds) {
            const chapterPath = `communitySeries/${communityId}/chapters/${id}`;
            const panelsPath = `communitySeries/${communityId}/chapterPanels/${id}`;
            if (state.existingChapters.has(id)) confirmedExistingChapters.add(id);
            else { confirmedExistingChapters.delete(id); knownExistingPaths.delete(chapterPath); }
            if (state.existingPanels.has(id)) confirmedExistingPanels.add(id);
            else { confirmedExistingPanels.delete(id); knownExistingPaths.delete(panelsPath); }
          }
        }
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
            ...(series.tags && listingFields(series, false)),
            // Pages that were not read say nothing about the comic's language
            ...(series.language && series.language !== UNKNOWN_LANGUAGE && { language: series.language }),
            manifestUrl: safeUrl(series.manifest_url, 500),
            chapterCount: nextCount,
            sourceType: cleanSourceType,
            updatedAt: serverTimestamp(),
          });
        } else {
          batch.set(seriesRef, {
            seriesId: communityId,
            ...(series.tags && listingFields(series, false)),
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
            ...(series.language && { language: series.language }),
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

        assertFirebaseAccount(uid, signal);
        await batch.commit();
        assertFirebaseAccount(uid, signal);
        return createdPathsInBatch;
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, seriesPath);
    }
    for (const p of createdPathsInBatch) {
      knownExistingPaths.add(p);
    }
    seriesExists = true;
  }

  return {
    ...series,
    identification: undefined,
    tags: publicTagCodes(series.tags),
    removed_tags: undefined,
    tag_suggestions: undefined,
    series_slug: communityId,
    account_slug: series.series_slug,
    chapter_count: nextCount,
    is_community: true,
    created_by_uid: uid,
    created_by_name: uploaderName,
  };
}

// --- 6. Permanent Account Cloud Data Deletion (Google Play data deletion requirement) ---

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
 * and `/communitySeries/** Deletes one private series with its chapters and panels, in bounded batches. */
async function deleteUserSeriesDocs(uid: string, slug: string): Promise<void> {
  const chaptersCol = collection(db, 'users', uid, 'series', slug, 'chapters');
  const CHAPTER_DELETE_PAGE = 150;
  let parentDeleted = false;

  for (;;) {
    const chSnap = await getDocs(
      query(chaptersCol, where('ownerId', '==', uid), limit(CHAPTER_DELETE_PAGE))
    );
    const isLastChapterPage = chSnap.docs.length < CHAPTER_DELETE_PAGE;
    if (chSnap.empty && parentDeleted) break;

    const batch = writeBatch(db);
    for (const chDoc of chSnap.docs) {
      const chData = chDoc.data();
      if (chData.hasPanelsDoc === true) {
        batch.delete(doc(db, 'users', uid, 'series', slug, 'chapterPanels', chDoc.id));
      }
      batch.delete(chDoc.ref);
    }
    if (isLastChapterPage) {
      batch.delete(doc(db, 'users', uid, 'series', slug));
      parentDeleted = true;
    }
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `users/${uid}/series/${slug}`);
    }
    if (isLastChapterPage) break;
  }
}

/** Deletes a series from the user's library, along with any community copy made from the same files. */
export async function deleteUserSeriesAndShares(
  uid: string,
  series: Pick<SeriesEntry, 'series_slug' | 'manifest_url'>
): Promise<string[]> {
  const removedCommunityIds: string[] = [];
  if (series.manifest_url) {
    const shares = await getDocs(
      query(
        collection(db, 'communitySeries'),
        where('visibility', '==', 'public'),
        where('ownerId', '==', uid),
        limit(500)
      )
    );
    for (const share of shares.docs) {
      if (share.data().manifestUrl !== series.manifest_url) continue;
      await deleteCommunitySeriesAndChapters(share.id);
      removedCommunityIds.push(share.id);
    }
  }
  await deleteUserSeriesDocs(uid, series.series_slug);
  const path = `users/${uid}/series/${series.series_slug}`;
  for (const known of knownExistingPaths) {
    if (known === path || known.startsWith(`${path}/`)) knownExistingPaths.delete(known);
  }
  return removedCommunityIds;
}

/**` owned by `uid`, followed by the root `/users/{uid}` profile document.
 */
export async function deleteAllUserCloudData(uid: string): Promise<void> {
  if (!uid || !/^[a-zA-Z0-9_-]{1,128}$/.test(uid)) {
    throw new Error('Invalid user profile ID.');
  }

  // 1. Shared comics first: everyone sees them, so a failure must stop the deletion and be shown.
  const commCol = collection(db, 'communitySeries');
  for (;;) {
    const commSnap = await getDocs(
      query(commCol, where('visibility', '==', 'public'), where('ownerId', '==', uid), limit(50))
    );
    for (const cDoc of commSnap.docs) {
      await deleteCommunitySeriesAndChapters(cDoc.id);
    }
    if (commSnap.docs.length < 50) break;
  }

  // 2. Delete flat user subcollections
  await deleteCollectionInBatches(uid, `users/${uid}/island`, collection(db, 'users', uid, 'island'));
  await deleteCollectionInBatches(uid, `users/${uid}/progress`, collection(db, 'users', uid, 'progress'));
  await deleteCollectionInBatches(uid, `users/${uid}/bookmarks`, collection(db, 'users', uid, 'bookmarks'));

  // 3. Delete each user series along with its nested `chapters` and split `chapterPanels`.
  // Co-locates the parent series delete inside the final chapter batch (saving 1 write round-trip per series).
  const seriesCol = collection(db, 'users', uid, 'series');
  for (;;) {
    const seriesSnap = await getDocs(query(seriesCol, where('ownerId', '==', uid), limit(50)));
    if (seriesSnap.empty) break;

    for (const sDoc of seriesSnap.docs) {
      await deleteUserSeriesDocs(uid, sDoc.id);
    }

    if (seriesSnap.docs.length < 50) break;
  }

  await deleteAiReportsOf(uid);

  // 4. Delete root user profile document last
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
    reportId: String(data.id ?? data.reportId ?? d.id),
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
 * Deletes a Community Gallery series along with its nested chapters and chapterPanels
 * in bounded `writeBatch` commits, co-locating the parent series delete (and optional
 * moderation report resolution) in the final atomic batch.
 */
export async function deleteCommunitySeriesAndChapters(
  seriesId: string,
  alsoResolveReport?: {
    reportId: string;
    status: 'resolved' | 'dismissed';
    resolutionNote: string;
  }
): Promise<void> {
  if (!/^[a-z0-9-]{2,80}$/.test(seriesId)) {
    throw new Error('Invalid community series ID.');
  }
  const chaptersCol = collection(db, 'communitySeries', seriesId, 'chapters');
  const seriesRef = doc(db, 'communitySeries', seriesId);
  const CHAPTER_DELETE_PAGE = 150;
  const cleanReportId = alsoResolveReport ? sanitizeDocId(alsoResolveReport.reportId, '') : '';

  for (;;) {
    const chSnap = await getDocs(
      query(chaptersCol, where('visibility', '==', 'public'), limit(CHAPTER_DELETE_PAGE))
    );
    const isLastPage = chSnap.docs.length < CHAPTER_DELETE_PAGE;
    const batch = writeBatch(db);

    for (const chDoc of chSnap.docs) {
      const chData = chDoc.data();
      if (chData.hasPanelsDoc === true) {
        batch.delete(doc(db, 'communitySeries', seriesId, 'chapterPanels', chDoc.id));
        knownExistingPaths.delete(`communitySeries/${seriesId}/chapterPanels/${chDoc.id}`);
      }
      batch.delete(chDoc.ref);
      knownExistingPaths.delete(`communitySeries/${seriesId}/chapters/${chDoc.id}`);
    }

    if (isLastPage) {
      batch.delete(seriesRef);
      if (alsoResolveReport && cleanReportId) {
        batch.update(doc(db, 'communityReports', cleanReportId), {
          status: alsoResolveReport.status,
          resolutionNote: alsoResolveReport.resolutionNote.trim().slice(0, 500),
          updatedAt: serverTimestamp(),
        });
      }
    }

    try {
      await batch.commit();
    } catch (error) {
      if (!isFirestoreNotFoundError(error)) {
        handleFirestoreError(error, OperationType.DELETE, `communitySeries/${seriesId}`);
      }
    }

    if (isLastPage) {
      knownExistingPaths.delete(`communitySeries/${seriesId}`);
      break;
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
      id: reportId,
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
  options: { pageSize?: number; cursor?: PageCursor } = {}
): Promise<PaginatedResult<CommunityReportEntry>> {
  const path = 'communityReports';
  const pageSize = options.pageSize ?? REPORTS_PAGE_SIZE;
  const colRef = collection(db, 'communityReports');
  const constraints: QueryConstraint[] = [
    where('status', '==', 'open'),
    orderBy('createdAt', 'desc'),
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
    return {
      items: pageDocs.map(mapCommunityReportDoc),
      nextCursor: hasMore ? pageDocs[pageDocs.length - 1] ?? null : null,
      hasMore,
    };
  } catch (error) {
    if (isFirestoreIndexError(error)) {
      const fallbackSnap = await getDocs(
        query(colRef, where('status', '==', 'open'), limit(pageSize))
      );
      return {
        items: fallbackSnap.docs
          .map(mapCommunityReportDoc)
          .sort((a, b) => b.createdAtMs - a.createdAtMs),
        nextCursor: null,
        hasMore: false,
      };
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

