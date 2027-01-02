import { ChapterBar } from './components/ChapterBar';
import { ConversionProgressBar } from './components/ConversionProgressBar';
import { ReprocessUploadedSheet } from './components/ReprocessUploadedSheet';
import { LoadingPanels } from './components/LoadingPanels';
import {
  askToNotify,
  forgetConversion,
  notifyInBackground,
  rememberConversion,
  rememberedConversion,
  runConversion,
  waitForConversion,
  type ConversionProgress,
} from './utils/conversionClient';
import React, { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  Bookmark,
  BookOpen,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Circle,
  BookMarked,
  LayoutGrid,
  LogIn,
  RefreshCw,
  Scissors,
  SlidersHorizontal,
  UserRound,
  X,
} from 'lucide-react';
import { EmptyLibrary } from './components/EmptyLibrary';
import type { UploadMode } from './components/UploadPipelineModal';
import {
  assertFirebaseAccount,
  auth,
  confirmWithGoogle,
  deleteCurrentAuthUser,
  getFirebaseAuthHeaders,
  signInWithGoogle,
  signOutUser,
} from './firebase';
import { formatGoogleSignInError } from './utils/authHelpers';
import { count, countSettings, reportError, useConsent } from './utils/improve';
import {
  checkCloudIslandItemExists,
  deleteAllUserCloudData,
  deleteCloudBookmark,
  deleteCloudIslandItem,
  deleteCommunitySeriesAndChapters,
  deleteUserSeriesAndShares,
  editComicDetails,
  setAccountEditionPreference,
  retagAccountComic,
  ensureUserProfile,
  loadCommunityChapterPanels,
  loadCommunitySeriesChaptersPage,
  loadCommunityManifestUrl,
  loadCommunitySeriesPage,
  loadIslandCounts,
  loadOpenCommunityReportsPage,
  loadRecentBookmarksPage,
  loadSeriesBookmarksPage,
  loadSeriesProgressDoc,
  loadUserChapterPanels,
  type StoredChapterPanels,
  loadUserIslandForExport,
  loadUserIslandPage,
  loadUserProgressPage,
  watchUserChapters,
  loadUserSeriesPage,
  loadOwnComicDetails,
  publishCommunitySeriesAndChaptersAtomic,
  publishUserSeriesAndChaptersAtomic,
  resetFirestoreClientCache,
  resolveCommunityReport,
  saveSeriesProgressCloud,
  saveUserSettingsCloud,
  submitCommunityReport,
  upsertCloudBookmark,
  upsertCloudIslandItem,
  type IslandCounts,
  type PageCursor,
} from './services/firestoreService';
import {
  coalesceInFlight,
  type CachedWordTranslation,
} from './utils/cacheKeys';
import {
  clearProfileCaches,
  clearSeriesCaches,
  getCachedChapter,
  getCachedChaptersForSeries,
  getCachedChapterSync,
  getCachedInspectionTranslation,
  getCachedManifest,
  getCachedManifestSync,
  getSavedDictionaryTranslation,
  loadBootSnapshot,
  saveBootSnapshot,
  setCachedChapter,
  setCachedManifest,
  setEditedChapter,
} from './utils/clientCache';
import {
  loadComicPreferences,
  resolveComicFit,
  resolveComicShowTranslation,
  resolveComicViewMode,
  setComicPreference,
  type ComicFit,
  type ComicPreferences,
} from './utils/comicPreferences';
import {
  clearProfileStorage,
  COMIC_LANGUAGE_STORAGE_KEY,
  getLastActiveProfileId,
  GUEST_PROFILE_ID,
  normalizeProfileId,
  readScopedStorage,
  removeScopedStorage,
  resolveApiUrl,
  scopedStorageKey,
  setLastActiveProfileId,
  writeScopedStorage,
} from './utils/profileStorage';
import type { SavedBubbleCrop } from './components/BubbleCropPreview';
import {
  canStorePanelsDoc,
  hasSettingsChanged,
  keepRecentSettings,
  mergePaginatedById,
  shouldSyncProgressToCloud,
} from './utils/firestorePlan';
import type {
  BatchConvertStatus,
  ChapterData,
  ChapterSummary,
  CommunityReportEntry,
  CommunityReportReason,
  DialogueEntry,
  LanguageIslandItem,
  LibraryCatalog,
  MangaBookmark,
  NormalizedBox2D,
  PanelData,
  ReaderSettings,
  ScrapeJobStatus,
  SeriesEntry,
  SeriesManifest,
  SeriesProgressRecord,
  SeriesUpdateResult,
  VoiceId,
} from './types/reader';
import { findWholePageIndexes, orderPanels } from './utils/panelSplitter';
import {
  addDialogueLine,
  editDialogueLine,
  editDialogueWordBoundaries,
  mergeChapterReaderEdits,
  moveDialogueLine,
} from './utils/readerEdits';
import { restoreLocalWordBoundaryCorrections, saveLocalWordBoundaryCorrection, WORD_BOUNDARY_STORAGE_KEY } from './utils/wordBoundaryStorage';
import { imagesBeside, relinkTitle } from './native/comicImport';
import {
  deleteComic,
  deleteProfileComics,
  findDeviceComics,
  editDeviceIdentification,
  setDeviceEditionPreference,
  restoreDeviceComicPages,
  deviceCoverForAccount,
  moveGuestComics,
  uploadDeviceComic,
  type SavedComic,
} from './native/comicStore';
import { ProgressQueue } from './utils/progressQueue';
import { cleanTags, inferTags, mergeInferredTagFields, publicTagCodes, uploadHints } from './utils/comicTags';
import { VOCABULARY_STORAGE_KEY } from './utils/libraryDiscovery';
import {
  acknowledgeConcurrentReadingWrite, clearPendingReadingPlaces, OFFLINE_PROGRESS_STORAGE_KEY, pendingReadingPlaces, progressStorage,
  PROGRESS_REVISIONS_STORAGE_KEY, queueReadingPlace, rememberReadingRevision, resumeLocalPlace, settleReadingPlace,
} from './utils/offlineProgress';
import { SMART_COLLECTIONS_KEY } from './utils/smartCollections';
import { backgroundUploadTagging, type PreparedUploadTagging } from './utils/uploadTagging';
import { cleanIdentification, identifyExistingDuplicate, mergeImportedIdentification, mergeStoredIdentification, withIdentification, type StoredComicIdentification } from './utils/libraryIdentification';
import { isBrowserComicFile, readBrowserComicFile, setBrowserComicProfile } from './native/browserComicFiles';
import { chapterVolume } from './utils/uploadSuggestions';
import { comicName, GALLERY_COMICS, onlineGallery, seriesLanguage } from './utils/gallery';
import { DEVICE_PREFIX, isInApp, resolveMediaUrl } from './native/devicePaths';
import { endImageSession, restoreImageSession, startImageSession } from './native/imageSession';
import { applySystemBars, isNativeApp, onNativeBack } from './native/platform';
import { useNewVersions } from './utils/appUpdate';
import { loadAdminRole, type AdminRole } from './services/administrators';
import { useAppView } from './utils/appView';
import { holdBack, pressEscape } from './utils/backButton';
import { AccountMenu } from './components/AccountMenu';
import { withFoundComics } from './native/profileComics';
import { STORE_BUILD } from './native/storeBuild';
import { clearImportDrafts } from './utils/importDrafts';
import { fetchComicFile as fetchAccountComicFile, isAccountFile } from './utils/comicFiles';
import { forgetAllUnsavedConversions, UNSAVED_CONVERSIONS_KEY } from './native/unsavedConversions';
import { hasProfileData, mergeGuestProfile, mergePlace, type ProfileData } from './utils/guestProfile';
import { deleteAllUploadedComicFiles, deleteUploadedComicFiles } from './utils/uploadedFiles';
import {
  playSpeech,
  prepareSpeechText,
  stopSpeech,
} from './utils/speech';
import type { SyncTokenInput } from './utils/speechSync';
import {
  lookupWordGloss,
} from './utils/japaneseLanguage';
import {
  islandSourceDialogue,
  islandStudyTranslation,
  lineLanguage,
  lineRomanization,
  lineToSave,
  lineTranslation,
  mainLanguage,
  needsTranslation,
  withTranslation,
  type LineWord,
} from './utils/comicLine';
import { cleanLanguage, ENGLISH, JAPANESE, textDirection, UNKNOWN_LANGUAGE } from './utils/languages';
import { lettersShown, withLetters } from './utils/letters';
import {
  formatChapterOrderLabel,
  mergeChaptersLists,
  isNewerChapter,
  normalizeChapterData,
} from './utils/ordering';
import { isPublisherComic, tonariEpisode } from './utils/gigaviewer';
import {
  BOOKMARKS_STORAGE_KEY,
  CUSTOM_SERIES_STORAGE_KEY,
  DEFAULT_SETTINGS,
  getAdjacentChapters,
  getFontCssFamily,
  getSeriesBookmarks,
  ISLAND_STORAGE_KEY,
  isChapterRead,
  isNearChapterEnd,
  letterSpacingFor,
  makeBookmarkId,
  islandLanguages,
  islandSourceFields,
  makeIslandItemId,
  markChapterRead,
  PROGRESS_STORAGE_KEY,
  READ_CHAPTERS_STORAGE_KEY,
  removeBookmark,
  removeIslandItem,
  canObserveProgressRead,
  progressRevision,
  sanitizeBookmarks,
  sanitizeIslandItems,
  sanitizeProgress,
  sanitizePanelPlace,
  sanitizeReadChapters,
  menusOf,
  sanitizeSettings,
  SETTINGS_STORAGE_KEY,
  THEME_OPTIONS,
  toggleChapterRead,
  upsertBookmark,
  upsertIslandItem,
  validateMangaSeriesInput,
} from './utils/readerState';
import { AccessibilityControls, type OptionsPage } from './components/AccessibilityControls';
import { ChapterDrawer } from './components/ChapterDrawer';
import { DisplayDrawer } from './components/DisplayDrawer';
import { ImproveQuestion } from './components/ImproveKanaPanel';
import { NOTICE_ID } from './components/Sheet';
import { ACCOUNT_DELETED_KEY } from './components/SignInGate';
import { Tooltips } from './components/Tooltips';
import { InspectionModal, type InspectionTarget } from './components/InspectionModal';
import { WordBoundaryEditor } from './components/WordBoundaryEditor';
import {
  DialogueEditorDialog,
  type DialogueEditorTarget,
  type DialogueEditorValues,
} from './components/DialogueEditorDialog';
import { TRANSLATOR_READY } from './native/phoneAi';
import { MakerError } from './utils/makerClient';
import { clearMakers, loadMakers, modelPickId, useMakers, voicePickId } from './utils/makers';
import { OfflineImages, useOfflineImages } from './components/OfflineStudy';
import { getOfflineChapter, listOfflineDownloads, removeOfflineDownloads, saveOfflineChapter, type OfflineDownload } from './utils/offlineStudy';
import { SignInNeeded, translateNextLines, translateText, untranslatedLanguages } from './utils/translateClient';
import { isContextFreeWord, type TranslationRequest } from './utils/wordTranslation';
import { canAutoTranslatePrivateOcr } from './utils/privateComicTranslation';
import { clearOwnKeys } from './utils/ownKeys';
import { defaultLocalOcrOptions, recognizeImportPages, type LocalOcrOptions } from './utils/localOcrImport';
import { languageCodes } from './utils/localOcrLanguages';
import type { FilterMode } from './components/LanguageIslandView';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import { PanelStream, PanelSpreadRow, type PanelStreamHandle } from './components/PanelStream';
import { PanelStreamItem } from './components/PanelStreamItem';
import { pageSpreads } from './utils/pageSpreads';
import { pageIndexOfPanel, wholePageAt } from './utils/wholePage';
import { chapterPanelNumber, streamPanelIdAtReadingLine } from './utils/streamPanelView';
import { ChapterTranscript } from './components/ChapterTranscript';
import { ReaderTranslationVisibility } from './components/ReaderTranslationVisibility';
import type { AccountLegalTab } from './components/AccountLegalModal';
import type { UploadedPipelineResult } from './components/UploadPipelineModal';
import { loadInitialSettings } from './utils/startSettings';
import { SetupWizard, type SetupPreview } from './components/SetupWizard';
import { applyAppearanceToDocument } from './utils/appAppearanceDom';
import { STUDY_PLAN_KEY, loadStudyPlan, type StudyPlan } from './utils/studyPlan';
import {
  APPEARANCE_KEY, SETUP_KEY, SETUP_THEME_KEY, STUDY_LANGUAGE_KEY, loadAppearance, loadStudyLanguage,
  needsSetup, saveDevicePreference, type AppAppearance,
} from './utils/appAppearance';
import gallery from './gallery.json';
import { readingScrollBehavior } from './utils/readerMotion';
import { showMenusIn, useMenuLanguage } from './i18n/menus';
import { chapterName, msg, plural, t } from './i18n/messages';
import { Button, IconButton, Status } from './ui/components';

const AccountLegalModal = lazy(() =>
  import('./components/AccountLegalModal').then((m) => ({ default: m.AccountLegalModal }))
);
const LanguageIslandView = lazy(() =>
  import('./components/LanguageIslandView').then((m) => ({ default: m.LanguageIslandView }))
);
const MangaGalleryView = lazy(() =>
  import('./components/MangaGalleryView').then((m) => ({ default: m.MangaGalleryView }))
);
const AdminView = lazy(() => import('./components/AdminView').then((m) => ({ default: m.AdminView })));
const PipelineGuideView = lazy(() =>
  import('./components/PipelineGuideView').then((m) => ({ default: m.PipelineGuideView }))
);
const UploadPipelineModal = lazy(() =>
  import('./components/UploadPipelineModal').then((m) => ({ default: m.UploadPipelineModal }))
);
const PanelLightbox = lazy(() =>
  import('./components/PanelLightbox').then((m) => ({ default: m.PanelLightbox }))
);
const ReportContentModal = lazy(() =>
  import('./components/ReportContentModal').then((m) => ({ default: m.ReportContentModal }))
);
const StoreLibraryView = lazy(() =>
  import('./native/StoreLibraryView').then((m) => ({ default: m.StoreLibraryView }))
);
const AddComicModal = lazy(() =>
  import('./native/AddComicModal').then((m) => ({ default: m.AddComicModal }))
);
const PanelFocusLab = lazy(() =>
  import('./components/PanelFocusLab').then((m) => ({ default: m.PanelFocusLab }))
);
const WholePageView = lazy(() =>
  import('./components/WholePageView').then((m) => ({ default: m.WholePageView }))
);

const inFlightChapterFetches = new Map<string, Promise<ChapterData>>();
async function fetchComicFile(url: string, path: string, cache?: RequestCache, signal?: AbortSignal) {
  if (!isBrowserComicFile(path)) return fetchAccountComicFile(url, path, cache, signal);
  signal?.throwIfAborted();
  const file = await readBrowserComicFile(path);
  signal?.throwIfAborted();
  return new Response(file);
}

function chapterFetchUrl(slug: string, summary: ChapterSummary): string {
  return resolveApiUrl(
    summary.data_url ||
      (summary.source_uri
        ? `/api/gigaviewer/episode?seriesSlug=${encodeURIComponent(slug)}&url=${encodeURIComponent(summary.source_uri)}&chapterId=${encodeURIComponent(summary.chapter_id)}&chapterNumber=${summary.chapter_number}`
        : '')
  );
}

const CHAPTER_SYNC_INTERVAL_MS = 60_000;

const prefetchedImageUrls = new Set<string>();

/** The panel ID of the scrolling article at the reading line, read from the article itself. */
function visibleStreamPanelId(): string | undefined {
  const articles = Array.from(document.querySelectorAll<HTMLElement>('article[data-panel-id]'));
  return streamPanelIdAtReadingLine(
    articles.map((el) => ({ panelId: el.getAttribute('data-panel-id'), bottom: el.getBoundingClientRect().bottom })),
    window.innerHeight / 3
  );
}

function prefetchChapterImages(chapter: ChapterData, limit = 2): void {
  if (typeof window === 'undefined') return;
  const panels = chapter.panels || [];
  for (let i = 0; i < Math.min(limit, panels.length); i += 1) {
    const url = panels[i]?.image_url;
    if (!url || prefetchedImageUrls.has(url) || isBrowserComicFile(url)) continue;
    prefetchedImageUrls.add(url);
    const img = new Image();
    img.decoding = 'async';
    img.src = resolveMediaUrl(url);
  }
}

type ReaderViewMode = 'stream' | 'panel-lab' | 'whole-page' | 'transcript';

const NO_PROGRESS: ConversionProgress = { done: 0, total: 0 };
const READER_VIEW_STORAGE_KEY = 'kanapanel.reader_view.v1';
const BUBBLE_CROP_STORAGE_KEY = 'kanapanel.bubble_crop.v1';

type LocalBubbleCrop = { enabled: true; preview?: SavedBubbleCrop } | null;

/** The phone app's copy of the account's list of comics, so that it opens at once. */
const ACCOUNT_SERIES_STORAGE_KEY = 'kanapanel.account_series.v1';
const ADMIN_STORAGE_KEY = 'kanapanel.admin.v1';

/** Places a guest read to, which wait to be added to the account. */
const PLACES_TO_UPLOAD_STORAGE_KEY = 'kanapanel.places_to_upload.v1';

const PROFILE_STORAGE_KEYS = [
  WORD_BOUNDARY_STORAGE_KEY,
  COMIC_LANGUAGE_STORAGE_KEY,
  STUDY_LANGUAGE_KEY,
  STUDY_PLAN_KEY,
  SETUP_THEME_KEY,
  VOCABULARY_STORAGE_KEY,
  SMART_COLLECTIONS_KEY,
  SETTINGS_STORAGE_KEY,
  PROGRESS_STORAGE_KEY,
  PROGRESS_REVISIONS_STORAGE_KEY,
  READ_CHAPTERS_STORAGE_KEY,
  ISLAND_STORAGE_KEY,
  BUBBLE_CROP_STORAGE_KEY,
  BOOKMARKS_STORAGE_KEY,
  CUSTOM_SERIES_STORAGE_KEY,
  ACCOUNT_SERIES_STORAGE_KEY,
  PLACES_TO_UPLOAD_STORAGE_KEY,
  OFFLINE_PROGRESS_STORAGE_KEY,
  UNSAVED_CONVERSIONS_KEY,
  ADMIN_STORAGE_KEY,
] as const;

function loadSavedProgress(profileId: string) {
  try {
    const raw = readScopedStorage(window.localStorage, PROGRESS_STORAGE_KEY, profileId);
    if (!raw) return null;
    return sanitizeProgress(JSON.parse(raw));
  } catch {
    return null;
  }
}

function loadLocalReadMap(profileId: string, key = READ_CHAPTERS_STORAGE_KEY): Record<string, SeriesProgressRecord> {
  try {
    const raw = readScopedStorage(window.localStorage, key, profileId);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const out: Record<string, SeriesProgressRecord> = {};
    for (const [slug, val] of Object.entries(parsed)) {
      if (Array.isArray(val)) {
        out[slug] = {
          seriesSlug: slug,
          lastChapterId: '',
          scrollY: 0,
          readChapters: sanitizeReadChapters(val),
        };
      } else if (val && typeof val === 'object') {
        const rec = val as Record<string, unknown>;
        out[slug] = {
          seriesSlug: slug,
          lastChapterId: typeof rec.lastChapterId === 'string' ? rec.lastChapterId : '',
          scrollY: typeof rec.scrollY === 'number' ? rec.scrollY : 0,
          readChapters: sanitizeReadChapters(rec.readChapters),
          ...sanitizePanelPlace(rec),
          ...(typeof rec.updatedAt === 'number' && { updatedAt: rec.updatedAt }),
          ...(typeof rec.revision === 'string' && rec.revision.length <= 160 && { revision: rec.revision }),
        };
      }
    }
    return out;
  } catch {
    return {};
  }
}

function loadSavedIsland(profileId: string): LanguageIslandItem[] {
  try {
    const raw = readScopedStorage(window.localStorage, ISLAND_STORAGE_KEY, profileId);
    if (!raw) return [];
    return sanitizeIslandItems(JSON.parse(raw));
  } catch {
    return [];
  }
}

function loadSavedBubbleCrop(profileId: string): LocalBubbleCrop {
  try {
    const raw = readScopedStorage(window.localStorage, BUBBLE_CROP_STORAGE_KEY, profileId);
    if (!raw) return null;
    const saved = JSON.parse(raw);
    if (saved?.enabled !== true) return null;
    const crop = saved.preview;
    const preview = typeof crop?.key === 'string' && typeof crop.src === 'string' &&
      crop.src.startsWith('data:image/jpeg;base64,')
      ? { key: crop.key, src: crop.src }
      : undefined;
    return { enabled: true, preview };
  } catch {
    return null;
  }
}

function loadSavedBookmarks(profileId: string): MangaBookmark[] {
  try {
    const raw = readScopedStorage(window.localStorage, BOOKMARKS_STORAGE_KEY, profileId);
    if (!raw) return [];
    return sanitizeBookmarks(JSON.parse(raw));
  } catch {
    return [];
  }
}

// Tonari episode links are available to all readers. Other publisher imports remain admin-only in the app.
const hidesLinkComic = (comic: Parameters<typeof isPublisherComic>[0], administrator = false) =>
  STORE_BUILD && !administrator && isPublisherComic(comic) && !tonariEpisode(comic.start_url ?? '');

function loadAccountSeries(profileId: string): SeriesEntry[] {
  // Without the token the comics would open without pictures
  if (!STORE_BUILD || !Number.isFinite(restoreImageSession(profileId))) return [];
  try {
    const saved = JSON.parse(readScopedStorage(window.localStorage, ACCOUNT_SERIES_STORAGE_KEY, profileId) ?? '[]');
    // Version 1.0.1 also kept the comics from publishers' links here
    return Array.isArray(saved) ? (saved as SeriesEntry[]).filter((s) => !hidesLinkComic(s))
      .map((s) => ({ ...s, identification: cleanIdentification(s.identification) })) : [];
  } catch {
    return [];
  }
}

/** Every comic in the account that the phone app may open. */
async function loadAppSeries(uid: string, administrator: boolean) {
  const items: SeriesEntry[] = [];
  let linkComics = false;
  let cursor: PageCursor = null;
  do {
    const page = await loadUserSeriesPage(uid, { cursor });
    for (const s of page.items) {
      if (hidesLinkComic(s, administrator)) linkComics = true;
      else items.push(s);
    }
    cursor = page.nextCursor;
  } while (cursor);
  return { items, linkComics, nextCursor: null, hasMore: false };
}

function loadStartScreen(profileId: string) {
  const boot = loadBootSnapshot(profileId);
  return hidesLinkComic({ start_url: boot?.manifest?.source_url }) ? null : boot;
}

/** Keep editorial changes when refreshing a manifest or importing another chapter. */
function withComicDetails(
  series: SeriesEntry,
  saved: SeriesEntry | undefined,
  chapters: ChapterData[] = [],
  prepared?: PreparedUploadTagging,
): SeriesEntry {
  const identification = mergeImportedIdentification(saved?.identification, series.identification);
  const hints = prepared?.hints ?? uploadHints(series.english_title, chapters.flatMap((chapter) => chapter.panels));
  const inferred = prepared?.inferred ?? inferTags(series, chapters);
  const detectedLanguage = identification?.metadata.language ?? hints.language ?? (series.language !== UNKNOWN_LANGUAGE ? series.language : undefined);
  const inferApplied = chapters.length > 0 || Boolean(prepared) || (!saved && series.source_type === 'uploaded');
  const tagFields = mergeInferredTagFields({
    tags: saved?.tags ?? series.tags,
    removed_tags: saved?.removed_tags ?? series.removed_tags,
    tag_suggestions: cleanTags([
      ...(saved?.tag_suggestions ?? []), ...(series.tag_suggestions ?? []),
      ...chapters.flatMap((chapter) => chapter.tag_suggestions ?? []),
    ]),
  }, { ...inferred, applied: inferApplied ? inferred.applied : [] });
  if (detectedLanguage) series = { ...series, language: detectedLanguage };
  else if (series.language === 'und' && saved?.language) series = { ...series, language: saved.language };
  if (!saved) return withIdentification({ ...series, ...tagFields }, identification);
  return withIdentification({
    ...series,
    english_title: saved.english_title,
    series_title: saved.series_title,
    series_title_kana: saved.series_title_kana,
    original_author: saved.original_author,
    source_publisher: saved.source_publisher,
    description: saved.description,
    collection: saved.collection,
    collection_order: saved.collection_order,
    ...tagFields,
  }, identification);
}

function loadCustomSeries(profileId: string): SeriesEntry[] {
  try {
    const raw = readScopedStorage(window.localStorage, CUSTOM_SERIES_STORAGE_KEY, profileId);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return (parsed as SeriesEntry[]).map((s) => ({
      ...s,
      identification: cleanIdentification(s.identification),
      english_title: s.english_title || s.series_title,
      cover_image_url: s.cover_image_url || '',
    }));
  } catch {
    return [];
  }
}

function loadProfileData(profileId: string): ProfileData {
  const places = loadLocalReadMap(profileId);
  const lastPlace = loadSavedProgress(profileId);
  const last = lastPlace && places[lastPlace.seriesSlug];
  if (last) last.updatedAt ??= lastPlace.updatedAt;
  return {
    words: loadSavedIsland(profileId),
    bookmarks: loadSavedBookmarks(profileId),
    places,
    lastPlace,
    comics: loadCustomSeries(profileId),
  };
}

const PROFILE_DATA_KEYS = [
  ISLAND_STORAGE_KEY,
  BOOKMARKS_STORAGE_KEY,
  READ_CHAPTERS_STORAGE_KEY,
  PROGRESS_STORAGE_KEY,
  CUSTOM_SERIES_STORAGE_KEY,
] as const;

/**
 * Moves what a guest of the phone app made into the account that signs in. The guest's copy goes last, so
 * if the app closes in between, the next start does it again with the same result. Returns whether there
 * was anything to move.
 */
function moveGuestProfile(profileId: string): boolean {
  const storage = window.localStorage;
  const save = (key: string, value: unknown) => storage.setItem(scopedStorageKey(key, profileId), JSON.stringify(value));
  const guest = loadProfileData(GUEST_PROFILE_ID);
  try {
    // A new account starts with the text size and colours that the reader already chose
    if (readScopedStorage(storage, SETTINGS_STORAGE_KEY, profileId) === null) {
      save(SETTINGS_STORAGE_KEY, loadInitialSettings(GUEST_PROFILE_ID));
    }
    const studyLanguage = loadStudyLanguage(storage, GUEST_PROFILE_ID);
    if (studyLanguage && readScopedStorage(storage, STUDY_LANGUAGE_KEY, profileId) === null) {
      writeScopedStorage(storage, STUDY_LANGUAGE_KEY, profileId, studyLanguage);
    }
    const studyPlan = loadStudyPlan(storage, GUEST_PROFILE_ID);
    if ((studyPlan.level || studyPlan.goal || studyPlan.minutes) && readScopedStorage(storage, STUDY_PLAN_KEY, profileId) === null) {
      save(STUDY_PLAN_KEY, studyPlan);
    }
    if (!hasProfileData(guest)) return false;
    const inAccountFolder = (url: string) => url.replace(`${DEVICE_PREFIX}${GUEST_PROFILE_ID}/`, `${DEVICE_PREFIX}${profileId}/`);
    guest.comics = guest.comics.map((s) => ({
      ...s,
      manifest_url: inAccountFolder(s.manifest_url),
      cover_image_url: inAccountFolder(s.cover_image_url),
    }));
    const merged = mergeGuestProfile(loadProfileData(profileId), guest);
    save(ISLAND_STORAGE_KEY, merged.words);
    save(BOOKMARKS_STORAGE_KEY, merged.bookmarks);
    save(READ_CHAPTERS_STORAGE_KEY, merged.places);
    if (merged.lastPlace) save(PROGRESS_STORAGE_KEY, merged.lastPlace);
    save(CUSTOM_SERIES_STORAGE_KEY, merged.comics);
    const waiting = loadLocalReadMap(profileId, PLACES_TO_UPLOAD_STORAGE_KEY);
    for (const [slug, place] of Object.entries(guest.places)) waiting[slug] = mergePlace(waiting[slug], place);
    save(PLACES_TO_UPLOAD_STORAGE_KEY, waiting);
  } catch (err) {
    console.error('The guest profile could not be moved:', err); // Storage is full: the guest's copy stays
    return false;
  }
  clearProfileStorage(storage, GUEST_PROFILE_ID, PROFILE_DATA_KEYS);
  return true;
}

/** Add guest reading places without racing a pending signed-in write for the same comic. */
async function uploadGuestPlaces(uid: string, isCurrent: () => boolean): Promise<Record<string, SeriesProgressRecord>> {
  const waiting = loadLocalReadMap(uid, PLACES_TO_UPLOAD_STORAGE_KEY);
  const storage = progressStorage();
  const places: Record<string, SeriesProgressRecord> = {};
  await Promise.all(Object.entries(waiting).map(async ([slug, place]) => {
    const hasAccountPlace = () => pendingReadingPlaces(storage, uid).has(slug);
    if (hasAccountPlace() || !isCurrent()) return;
    const cloud = await loadSeriesProgressDoc(uid, slug).catch(() => undefined);
    if (cloud === undefined || hasAccountPlace() || !isCurrent()) return;
    const expected = progressRevision(cloud);
    const result = await saveSeriesProgressCloud(uid, mergePlace(cloud, place), expected);
    if (!isCurrent()) return;
    if (result.applied && result.record) {
      acknowledgeConcurrentReadingWrite(storage, uid, expected, result.record);
      const { [slug]: _done, ...rest } = loadLocalReadMap(uid, PLACES_TO_UPLOAD_STORAGE_KEY);
      writeScopedStorage(storage, PLACES_TO_UPLOAD_STORAGE_KEY, uid, JSON.stringify(rest));
    }
    if (result.record && !hasAccountPlace()) places[slug] = result.record;
  }));
  return places;
}

/**
 * Publishes the tab bar's real height, which grows with the system text size and the
 * gesture bar, so controls pinned above it are never covered.
 */
function trackTabBarHeight(bar: HTMLElement | null) {
  if (!bar) return;
  const publish = () =>
    document.documentElement.style.setProperty('--tab-bar-height', `${bar.offsetHeight}px`);
  const observer = new ResizeObserver(publish);
  observer.observe(bar, { box: 'border-box' }); // The gesture-bar inset is padding.
  publish();
  return () => observer.disconnect();
}

/** Publishes the sticky header's real height so viewport-locked views never overflow or clip. */
function trackHeaderHeight(header: HTMLElement | null) {
  if (!header) return;
  const publish = () =>
    document.documentElement.style.setProperty('--header-height', `${header.offsetHeight}px`);
  const observer = new ResizeObserver(publish);
  observer.observe(header, { box: 'border-box' });
  publish();
  return () => observer.disconnect();
}

const NO_CHAPTERS: Record<string, ChapterData> = {};

const OFFLINE_NOTICE = msg('Offline. Saved comics still work.');

function inspectionTranslationRequest(target: InspectionTarget, again = false): TranslationRequest {
  return {
    kind: target.kind,
    text: target.kana,
    source: target.lang,
    target: target.translationLang,
    written: target.studyText,
    contextual: again && Boolean(target.dictionary),
    sentenceKana: target.contextSentenceKana,
    sentenceJp: target.kind === 'word'
      ? target.contextSentenceJp?.trim() || (target.lang !== JAPANESE ? target.contextSentenceKana : undefined)
      : target.originalJp,
    sentenceTranslation: target.contextSentenceTranslation,
  };
}

function cachedInspectionTranslation(target: InspectionTarget, again = false): CachedWordTranslation | null {
  if (target.kind !== 'word' || again) return null;
  // Saved dictionary matches use the printed spelling; the shared word cache only holds context-free answers.
  return isContextFreeWord(inspectionTranslationRequest(target))
    ? getCachedInspectionTranslation(target.kana, target.studyText, target.lang, target.translationLang)
    : getSavedDictionaryTranslation(target.studyText || target.kana, target.lang, target.translationLang);
}

export default function App() {
  // Determine initial profile ID synchronously so repeat cold starts load ONLY that profile's snapshot
  const menuCode = useMenuLanguage();
  const initialProfileIdRef = useRef<string>(
    typeof window !== 'undefined' ? getLastActiveProfileId(window.localStorage) : GUEST_PROFILE_ID
  );
  const initialBootRef = useRef(loadStartScreen(initialProfileIdRef.current));
  const boot = initialBootRef.current;

  const [activeProfileId, setActiveProfileId] = useState<string>(initialProfileIdRef.current);
  const [libraryDataVersion, setLibraryDataVersion] = useState(0);
  const libraryProfileKey = JSON.stringify([activeProfileId, libraryDataVersion]);
  const hydratedProfileIdRef = useRef<string>(initialProfileIdRef.current);
  useLayoutEffect(() => setBrowserComicProfile(initialProfileIdRef.current), []);

  const makers = useMakers();
  const isOnline = useOnlineStatus();
  const [settings, setSettings] = useState<ReaderSettings>(() =>
    loadInitialSettings(initialProfileIdRef.current)
  );
  const [appearance, setAppearance] = useState(() => loadAppearance(window.localStorage));
  const [studyLanguage, setStudyLanguage] = useState(() => loadStudyLanguage(window.localStorage, initialProfileIdRef.current));
  const [studyPlan, setStudyPlan] = useState(() => loadStudyPlan(window.localStorage, initialProfileIdRef.current));
  const [showSetup, setShowSetup] = useState(() => needsSetup(window.localStorage, initialProfileIdRef.current));
  const [setupPreview, setSetupPreview] = useState<SetupPreview | null>(null);
  // Mark pending before settings are written on first launch, so reloading during setup still opens it.
  useEffect(() => {
    saveDevicePreference(window.localStorage, SETUP_KEY, showSetup ? 'pending' : 'done');
  }, [showSetup]);
  const updateAppearance = (next: AppAppearance) => {
    setAppearance(next);
    saveDevicePreference(window.localStorage, APPEARANCE_KEY, JSON.stringify(next));
  };
  const updateStudyLanguage = (language: string) => {
    setStudyLanguage(language);
    writeScopedStorage(window.localStorage, STUDY_LANGUAGE_KEY, activeProfileId, language);
  };
  const updateStudyPlan = (plan: StudyPlan) => {
    setStudyPlan(plan);
    writeScopedStorage(window.localStorage, STUDY_PLAN_KEY, activeProfileId, JSON.stringify(plan));
  };
  const finishSetup = (preview: SetupPreview, language: string, plan: StudyPlan) => {
    updateAppearance(preview.appearance);
    updateStudyLanguage(language);
    updateStudyPlan(plan);
    if (user && preview.theme !== settings.theme) {
      // Keep the choice until it reaches the account, even if the app closes before the next sync.
      writeScopedStorage(window.localStorage, SETUP_THEME_KEY, activeProfileId, preview.theme);
    }
    setSettings(current => ({ ...current, theme: preview.theme }));
    setShowSetup(false);
  };
  /** As they were when this profile opened, to tell what the reader changed before the account answered. */
  const settingsAtOpenRef = useRef(settings);
  const [activeView, setActiveView] = useAppView();
  const [islandHeaderActions, setIslandHeaderActions] = useState<HTMLDivElement | null>(null);
  const [galleryHeaderActions, setGalleryHeaderActions] = useState<HTMLDivElement | null>(null);

  // Firebase Auth & Cloud Sync State
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [profileReady, setProfileReady] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  /** Goes up when the reader comes back to the app or the connection does, to try again what failed. */
  const [comebacks, setComebacks] = useState(0);
  const connectingUidRef = useRef('');
  const guestMovedRef = useRef(false);
  const [actionNotice, setActionNotice] = useState<{
    message: string;
    /** A place that the notice offers to open. */
    goTo?: SeriesProgressRecord;
    requiresAuth?: boolean;
    /** The conversion whose message stays visible until dismissed or retried. */
    failedConversion?: string;
    /** A new version of the website that opens when the page is loaded again. */
    newVersion?: boolean;
  } | null>(null);

  // False until the first library request ends, so an empty list is not mistaken for "no comics"
  const [libraryReady, setLibraryReady] = useState(false);
  const [librarySeries, setLibrarySeries] = useState<SeriesEntry[]>(
    () => boot?.library?.series ?? []
  );
  const [cloudSeries, setCloudSeries] = useState<SeriesEntry[]>(() => loadAccountSeries(initialProfileIdRef.current));
  const [cloudSeriesCursor, setCloudSeriesCursor] = useState<PageCursor>(null);
  const [cloudSeriesHasMore, setCloudSeriesHasMore] = useState(false);
  /** The account has comics that only the website opens. */
  const [linkComicsInAccount, setLinkComicsInAccount] = useState(false);
  const [loadingMoreCloudSeries, setLoadingMoreCloudSeries] = useState(false);
  const [communitySeries, setCommunitySeries] = useState<SeriesEntry[]>([]);
  const [communitySeriesCursor, setCommunitySeriesCursor] = useState<PageCursor>(null);
  const [communitySeriesHasMore, setCommunitySeriesHasMore] = useState(false);
  const [loadingMoreCommunitySeries, setLoadingMoreCommunitySeries] = useState(false);
  /** Undefined until it is known. */
  const [adminRole, setAdminRole] = useState<AdminRole | null | undefined>(undefined);
  const isAdmin = Boolean(adminRole);
  const [openReports, setOpenReports] = useState<CommunityReportEntry[]>([]);
  const [openReportsCursor, setOpenReportsCursor] = useState<PageCursor>(null);
  const [openReportsHasMore, setOpenReportsHasMore] = useState(false);
  const [loadingMoreReports, setLoadingMoreReports] = useState(false);
  const [reportingSeries, setReportingSeries] = useState<SeriesEntry | null>(null);
  const [customSeries, setCustomSeries] = useState<SeriesEntry[]>(() =>
    loadCustomSeries(initialProfileIdRef.current)
  );
  const [activeSeriesSlug, setActiveSeriesSlug] = useState<string>(
    () => boot?.activeSeriesSlug ?? ''
  );

  const [manifest, setManifest] = useState<SeriesManifest | null>(() => boot?.manifest ?? null);
  // Tagged with the series they belong to, so a series switch never shows another comic's chapters
  const [cloudChapterList, setCloudChapterList] = useState<{ slug: string; items: ChapterSummary[] }>({
    slug: '',
    items: [],
  });
  const [cloudChaptersCursor, setCloudChaptersCursor] = useState<PageCursor>(null);
  const [cloudChaptersHasMore, setCloudChaptersHasMore] = useState(false);
  const [loadingMoreCloudChapters, setLoadingMoreCloudChapters] = useState(false);
  const [currentChapterId, setCurrentChapterId] = useState<string>(
    () => boot?.chapter?.chapter_id ?? ''
  );
  const [chapterData, setChapterData] = useState<ChapterData | null>(() =>
    boot?.chapter ? normalizeChapterData(boot.chapter) : null
  );
  /** The comic that `chapterData` belongs to. The last chapter stays on screen while another comic opens. */
  const [chapterDataSlug, setChapterDataSlug] = useState(() => boot?.activeSeriesSlug ?? '');
  const panelStreamRef = useRef<PanelStreamHandle>(null);
  const [dialogueEditor, setDialogueEditor] = useState<DialogueEditorTarget | null>(null);
  // Chapters converted, uploaded or imported in this session, by series slug and then chapter ID
  const [customChaptersBySeries, setCustomChaptersBySeries] = useState<
    Record<string, Record<string, ChapterData>>
  >({});
  const addCustomChapters = useCallback((slug: string, chapters: ChapterData[]) => {
    setCustomChaptersBySeries((prev) => ({
      ...prev,
      [slug]: { ...prev[slug], ...Object.fromEntries(chapters.map((c) => [c.chapter_id, c])) },
    }));
  }, []);

  const [localIslandItems, setLocalIslandItems] = useState<LanguageIslandItem[]>(() =>
    loadSavedIsland(initialProfileIdRef.current)
  );
  const [localBubbleCrop, setLocalBubbleCrop] = useState<LocalBubbleCrop>(() =>
    loadSavedBubbleCrop(initialProfileIdRef.current)
  );
  const changeBubbleCropEnabled = useCallback((enabled: boolean) => {
    if (hydratedProfileIdRef.current !== activeProfileId) return;
    setLocalBubbleCrop((saved) => enabled ? saved ?? { enabled: true } : null);
  }, [activeProfileId]);
  const saveBubbleCrop = useCallback((preview: SavedBubbleCrop) => {
    if (hydratedProfileIdRef.current !== activeProfileId) return;
    setLocalBubbleCrop((saved) => saved && { enabled: true, preview });
  }, [activeProfileId]);
  const [cloudIslandItems, setCloudIslandItems] = useState<LanguageIslandItem[]>([]);
  const [cloudIslandCounts, setCloudIslandCounts] = useState<IslandCounts | null>(null);
  const [islandFilter, setIslandFilter] = useState<FilterMode>('all');
  const [cloudIslandCursor, setCloudIslandCursor] = useState<PageCursor>(null);
  const [cloudIslandHasMore, setCloudIslandHasMore] = useState(false);
  const [loadingCloudIsland, setLoadingCloudIsland] = useState(false);
  const [loadingMoreCloudIsland, setLoadingMoreCloudIsland] = useState(false);
  const [knownCloudSavedIds, setKnownCloudSavedIds] = useState<Set<string>>(() => new Set());

  const [localBookmarks, setLocalBookmarks] = useState<MangaBookmark[]>(() =>
    loadSavedBookmarks(initialProfileIdRef.current)
  );
  const [cloudBookmarks, setCloudBookmarks] = useState<MangaBookmark[]>([]);
  const [activeBookmarksCursor, setActiveBookmarksCursor] = useState<PageCursor>(null);
  const [activeBookmarksHasMore, setActiveBookmarksHasMore] = useState(false);
  const [loadingMoreBookmarks, setLoadingMoreBookmarks] = useState(false);

  const [localProgressMap, setLocalProgressMap] = useState<Record<string, SeriesProgressRecord>>(
    () => loadLocalReadMap(initialProfileIdRef.current)
  );
  const [cloudProgressMap, setCloudProgressMap] = useState<Record<string, SeriesProgressRecord>>({});

  const [scrapeJobs, setScrapeJobs] = useState<Record<string, ScrapeJobStatus>>(() =>
    boot?.activeSeriesSlug && boot?.scrapeStatus
      ? { [boot.activeSeriesSlug]: boot.scrapeStatus }
      : {}
  );
  const scrapeJobsRef = useRef(scrapeJobs);
  scrapeJobsRef.current = scrapeJobs;
  const [batchConvertState, setBatchConvertState] = useState<BatchConvertStatus>({
    status: 'idle',
    totalSeries: 0,
    completedSeries: 0,
    totalChaptersDiscovered: 0,
    totalPagesDiscovered: 0,
    ocrConvertedChapters: 0,
    seriesSummary: [],
  });
  const [chapterConverting, setChapterConverting] = useState(false);
  const [reprocessingSeriesSlug, setReprocessingSeriesSlug] = useState<string | null>(null);
  const [reprocessingProgress, setReprocessingProgress] = useState<{ done: number; total: number } | null>(null);
  const [reprocessUploaded, setReprocessUploaded] = useState<SeriesEntry | null>(null);
  const [reprocessUploadedOptions, setReprocessUploadedOptions] = useState<LocalOcrOptions>(defaultLocalOcrOptions);
  const [reprocessUploadedBusy, setReprocessUploadedBusy] = useState(false);
  const [reprocessUploadedStatus, setReprocessUploadedStatus] = useState('');
  const [reprocessUploadedProgress, setReprocessUploadedProgress] = useState<ConversionProgress>(NO_PROGRESS);
  const [reprocessUploadedError, setReprocessUploadedError] = useState('');
  const [readerViewMode, setReaderViewMode] = useState<ReaderViewMode>(() => {
    try {
      const stored = window.localStorage.getItem(READER_VIEW_STORAGE_KEY);
      return stored === 'panel-lab' || stored === 'whole-page' || stored === 'transcript' ? stored : 'stream';
    } catch {
      return 'stream';
    }
  });
  useEffect(() => {
    try {
      window.localStorage.setItem(READER_VIEW_STORAGE_KEY, readerViewMode);
    } catch {
      // Storage is blocked, so the view resets on reload
    }
  }, [readerViewMode]);
  /** The layout shown for the open comic, which may come from that comic's own remembered layout. */
  const [comicViewMode, setComicViewMode] = useState<ReaderViewMode>(readerViewMode);
  const [comicPrefs, setComicPrefs] = useState<Record<string, ComicPreferences>>({});
  const [comicFitNow, setComicFitNow] = useState<ComicFit>('whole');
  const comicFit = resolveComicFit(comicPrefs, activeSeriesSlug, 'whole');
  const comicShowTranslation = resolveComicShowTranslation(comicPrefs, activeSeriesSlug, settings.showTranslation);
  /** Applies option changes, keeping a comic's translation override on that comic instead of the usual setting. */
  const changeReaderSettings = useCallback(
    (next: ReaderSettings) => {
      if (next.theme !== latestSettingsRef.current.theme) {
        removeScopedStorage(window.localStorage, SETUP_THEME_KEY, activeProfileId);
      }
      const override = activeSeriesSlug ? comicPrefs[activeSeriesSlug]?.showTranslation : undefined;
      if (override === undefined) {
        setSettings(next);
        return;
      }
      // The options show the comic's effective value, so never copy it back into the usual setting.
      setSettings((prev) => ({ ...next, showTranslation: prev.showTranslation }));
      if (next.showTranslation !== comicShowTranslation) {
        setComicPreference(window.localStorage, activeProfileId, activeSeriesSlug, {
          ...comicPrefs[activeSeriesSlug],
          showTranslation: next.showTranslation,
        });
        setComicPrefs(loadComicPreferences(window.localStorage, activeProfileId));
      }
    },
    [activeSeriesSlug, activeProfileId, comicPrefs, comicShowTranslation]
  );
  const usualViewModeRef = useRef<ReaderViewMode>(readerViewMode);
  usualViewModeRef.current = readerViewMode;
  // Load the open comic's own layout when the comic or profile changes. It never writes the usual layout.
  useEffect(() => {
    const map = loadComicPreferences(window.localStorage, activeProfileId);
    setComicPrefs(map);
    const usual = usualViewModeRef.current;
    if (usual === 'transcript' && !map[activeSeriesSlug]?.viewMode) {
      setComicViewMode('transcript');
    } else {
      setComicViewMode(resolveComicViewMode(map, activeSeriesSlug, usual === 'transcript' ? 'stream' : usual));
    }
  }, [activeSeriesSlug, activeProfileId]);
  // Keep what Remember writes in step with the open comic, without feeding panel changes back into storage.
  useEffect(() => {
    setComicFitNow(comicFit);
  }, [activeSeriesSlug, comicFit, comicViewMode]);
  const [splittingPanels, setSplittingPanels] = useState(false);
  const [conversionProgress, setConversionProgress] = useState<ConversionProgress>(NO_PROGRESS);
  const [labFullScreen, setLabFullScreen] = useState(false);
  /** Panel that Panel Lab should open next. Only a bookmark sets this. */
  const [labJump, setLabJump] = useState<{ panelId: string; bubbleIndex?: number } | null>(null);
  /** The panel a layout showed last, so another layout opens on the same page. */
  const [shownPanel, setShownPanel] = useState<{ chapterId: string; panelId: string } | null>(null);
  const [splitError, setSplitError] = useState<string | null>(null);
  const [inspectionTarget, setInspectionTarget] = useState<InspectionTarget | null>(null);
  const wordTranslateReqRef = useRef(0);
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const [speakingWordIndex, setSpeakingWordIndex] = useState<number | null>(null);
  const [loadingSpeechId, setLoadingSpeechId] = useState<string | null>(null);

  const [updateState, setUpdateState] = useState<{
    checking: boolean;
    result: SeriesUpdateResult | null;
    error: string | null;
  }>({ checking: false, result: null, error: null });

  const [loading, setLoading] = useState<boolean>(() => !boot?.chapter);
  const [error, setError] = useState<string | null>(null);

  /** The options window, and the page it opens with. */
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [optionsOpen, setOptionsOpen] = useState<OptionsPage | 'menu' | null>(null);
  const [isChapterDrawerOpen, setIsChapterDrawerOpen] = useState(false);
  const [chapterDrawerTab, setChapterDrawerTab] = useState<'chapters' | 'bookmarks'>('chapters');
  const [isUploadModalOpen, setIsUploadModalOpen] = useState(false);
  const [relinkTarget, setRelinkTarget] = useState<{ title: string; chapterNumber: number; volume?: number } | null>(null);
  const [uploadMode, setUploadMode] = useState<UploadMode>('cloud-pdf');
  const openUploadModal = useCallback((mode: UploadMode = 'cloud-pdf') => {
    setUploadMode(mode);
    setIsUploadModalOpen(true);
  }, []);
  const [accountLegalModalState, setAccountLegalModalState] = useState<{
    open: boolean;
    tab: AccountLegalTab;
  }>({ open: false, tab: 'account' });
  const [highlightedPanelId, setHighlightedPanelId] = useState<string | null>(null);
  const [highlightedDialogue, setHighlightedDialogue] = useState<{ panelId: string; index: number } | null>(null);
  const [lightboxState, setLightboxState] = useState<{
    panel: PanelData;
    panelNumber: number;
  } | null>(null);

  const pendingScrollRestoreRef = useRef<number | null>(null);
  const pendingChapterRestoreRef = useRef<string | null>(null);
  const linkToConvertRef = useRef<string | null>(null);
  const pendingBookmarkTargetRef = useRef<{
    seriesSlug: string;
    chapterId: string;
    panelId: string;
    bubbleIndex?: number;
  } | null>(null);
  const highlightTimerRef = useRef<number | null>(null);
  const pollTimersRef = useRef<Record<string, number>>({});
  const settingsSyncTimerRef = useRef<number | null>(null);
  const settingsWritesRef = useRef(new Set<string>());
  const latestSettingsRef = useRef(settings);
  latestSettingsRef.current = settings;
  const progressQueue = useRef(new ProgressQueue());
  const lastCloudSettingsRef = useRef<ReaderSettings | null>(null);
  const lastCloudProgressRef = useRef<Partial<Record<string, SeriesProgressRecord | null>>>({});
  const conflictedProgressSlugsRef = useRef(new Set<string>());
  const locallyEditedProgressSlugsRef = useRef(new Set<string>());
  const initialProgressAnchorRef = useRef(new Map<string, SeriesProgressRecord>());
  const checkedCloudIslandIdsRef = useRef<Set<string>>(new Set());
  const loadedProgressSlugsRef = useRef<Set<string>>(new Set());
  const loadedBookmarkSlugsRef = useRef<Set<string>>(new Set());
  const galleryCloudLoadedRef = useRef(false);
  /** The account's comics have been asked for, so an empty list means there are none. */
  const [cloudLibraryChecked, setCloudLibraryChecked] = useState(false);
  /** Goes up when the reader comes back to the app, to look for comics added on another device. */
  const [libraryVisit, setLibraryVisit] = useState(0);
  const cloudChapterPanelsCacheRef = useRef<Map<string, StoredChapterPanels>>(new Map());
  const bootstrappedSlugRef = useRef<string | null>(null);

  const islandItems = user && profileReady ? cloudIslandItems : localIslandItems;
  const bookmarks = user && profileReady ? cloudBookmarks : localBookmarks;
  const progressBySeries = user && profileReady ? cloudProgressMap : localProgressMap;

  // The place from another device may arrive seconds after the comic opened. If the reader is already
  // touching the comic, it must not move away under their fingers, so the place is only offered.
  const touchedComicRef = useRef('');
  const openProgressSlugRef = useRef(activeSeriesSlug);
  openProgressSlugRef.current = activeView === 'reader' ? activeSeriesSlug : '';
  const usedStreamRef = useRef(false);
  useEffect(() => {
    usedStreamRef.current = false;
  }, [activeView, activeSeriesSlug, currentChapterId, comicViewMode]);
  const localProgressRef = useRef(localProgressMap);
  localProgressRef.current = localProgressMap;
  const offeredPlaceRef = useRef('');
  useEffect(() => {
    if (activeView !== 'reader') return;
    const note = (e: Event) => {
      if (e.target instanceof Element && e.target.closest('main')) touchedComicRef.current = activeSeriesSlug;
    };
    window.addEventListener('pointerdown', note, true);
    window.addEventListener('keydown', note, true);
    return () => {
      touchedComicRef.current = '';
      window.removeEventListener('pointerdown', note, true);
      window.removeEventListener('keydown', note, true);
    };
  }, [activeView, activeSeriesSlug]);
  const placeFromAccount = useCallback((profileId: string, cloud: SeriesProgressRecord): SeriesProgressRecord => {
    // Only progress changed during this active reading session can outrank a fresh cloud read.
    // A timestamp alone must not let an old cached local place replace another device's position.
    const pending = pendingReadingPlaces(progressStorage(), profileId).get(cloud.seriesSlug);
    const place = pending?.expectedRevision === progressRevision(cloud)
      ? { ...cloud, ...pending.record }
      : conflictedProgressSlugsRef.current.has(cloud.seriesSlug)
        ? cloud
        : resumeLocalPlace(loadSavedProgress(profileId), cloud, locallyEditedProgressSlugsRef.current.has(cloud.seriesSlug));
    const showingWaitingPlace = openProgressSlugRef.current === cloud.seriesSlug &&
      Boolean(pending || conflictedProgressSlugsRef.current.has(cloud.seriesSlug));
    const here = (showingWaitingPlace ? pending?.record : undefined) ?? localProgressRef.current[cloud.seriesSlug];
    if (place !== cloud || (!showingWaitingPlace && touchedComicRef.current !== cloud.seriesSlug) || !here?.lastChapterId) return place;
    if (here.lastChapterId === cloud.lastChapterId && here.panelId === cloud.panelId) return place;
    const offer = `${cloud.seriesSlug}::${cloud.lastChapterId}::${cloud.panelId}`;
    if (cloud.panelId && offeredPlaceRef.current !== offer) {
      offeredPlaceRef.current = offer;
      const where = here.lastChapterId === cloud.lastChapterId
        ? t('You last read panel {panelNumber} on another device.', { panelNumber: cloud.panelNumber ?? 1 })
        : t('You last read another chapter on another device.');
      setActionNotice({ message: where, goTo: cloud });
    }
    return {
      ...cloud,
      lastChapterId: here.lastChapterId,
      scrollY: here.scrollY,
      panelId: here.panelId,
      panelNumber: here.panelNumber,
    };
  }, []);
  const observeCloudProgress = useCallback((
    uid: string, profileId: string, slug: string, record: SeriesProgressRecord | null,
    atRequest: SeriesProgressRecord | null | undefined,
  ) => {
    if (auth.currentUser?.uid !== uid || hydratedProfileIdRef.current !== profileId) return false;
    const acknowledged = lastCloudProgressRef.current[slug];
    if (!canObserveProgressRead(atRequest, acknowledged, record)) return false;
    lastCloudProgressRef.current[slug] = record;
    if (
      locallyEditedProgressSlugsRef.current.has(slug) &&
      progressRevision(acknowledged) !== progressRevision(record)
    ) {
      conflictedProgressSlugsRef.current.add(slug);
    }
    if (!conflictedProgressSlugsRef.current.has(slug)) {
      rememberReadingRevision(progressStorage(), profileId, slug, record);
    }
    return true;
  }, []);
  const islandBadgeCount =
    user && profileReady && cloudIslandCounts ? cloudIslandCounts.all : islandItems.length;

  const [published, setPublished] = useState<SeriesEntry[]>([]);
  useEffect(() => {
    if (!user || !profileReady) {
      setPublished(onlineGallery([], menuCode));
      return;
    }
    const controller = new AbortController();
    const { signal } = controller;
    void (async () => {
      const headers = await getFirebaseAuthHeaders();
      const response = await fetch(resolveApiUrl(`/api/gallery?language=${encodeURIComponent(menuCode)}`), { headers, signal });
      if (!response.ok) return;
      const stories = await response.json();
      if (!signal.aborted) setPublished(onlineGallery(stories, menuCode));
    })().catch(() => { /* Bundled comics are always available offline. */ });
    return () => controller.abort();
  }, [user, profileReady, menuCode, libraryVisit]);

  const [offlineCatalog, setOfflineCatalog] = useState<{ profile: string; items: OfflineDownload[] }>();
  const [offlineProgress, setOfflineProgress] = useState('');
  const [offlineError, setOfflineError] = useState(false);
  const offlineOperation = useRef<AbortController | null>(null);
  const offlineDownloads = useMemo(
    () => authReady && offlineCatalog?.profile === activeProfileId ? offlineCatalog.items : [],
    [authReady, offlineCatalog, activeProfileId]
  );
  useEffect(() => {
    if (!authReady) return;
    let active = true;
    void listOfflineDownloads(activeProfileId).then((items) => {
      if (active) setOfflineCatalog({ profile: activeProfileId, items });
    }).catch(() => {});
    return () => {
      active = false;
      offlineOperation.current?.abort();
    };
  }, [activeProfileId, authReady]);

  // Merge our own free comics, the bundled library, everyone's community uploads, private user-synced cloud
  // series, and local custom series
  const allSeries = useMemo(() => {
    const map = new Map<string, SeriesEntry>();
    const communityManifestUrls = new Set<string>();

    for (const s of [...published, ...GALLERY_COMICS, ...librarySeries]) {
      map.set(s.series_slug, s);
    }
    for (const s of communitySeries) {
      if (s.manifest_url) communityManifestUrls.add(s.manifest_url);
      const privateCopy = s.created_by_uid === activeProfileId
        ? cloudSeries.find((entry) => entry.series_slug === s.account_slug)
        : undefined;
      map.set(s.series_slug, {
        ...s,
        is_community: true,
        tags: privateCopy?.tags ?? (s.tags && publicTagCodes(s.tags)),
        tag_suggestions: privateCopy?.tag_suggestions,
        removed_tags: privateCopy?.removed_tags,
      });
    }
    for (const s of cloudSeries) {
      const prev = map.get(s.series_slug);
      if (!prev) {
        map.set(s.series_slug, s);
      } else {
        map.set(s.series_slug, {
          ...prev,
          ...s,
          english_title: s.english_title || prev.english_title,
          cover_image_url: s.cover_image_url || prev.cover_image_url,
          manifest_url: prev.manifest_url || s.manifest_url,
          chapter_count: Math.max(prev.chapter_count || 0, s.chapter_count || 0),
          original_author: s.original_author || prev.original_author,
          source_publisher: s.source_publisher || prev.source_publisher,
          source_attribution: s.source_attribution || prev.source_attribution,
        });
      }
    }
    for (const s of customSeries) {
      if (s.manifest_url && communityManifestUrls.has(s.manifest_url) && !map.has(s.series_slug)) {
        continue;
      }
      const prev = map.get(s.series_slug);
      if (!prev) {
        map.set(s.series_slug, s);
      } else {
        map.set(s.series_slug, {
          ...prev,
          // A copy saved on this phone also opens without a connection
          manifest_url: s.manifest_url.startsWith(DEVICE_PREFIX) ? s.manifest_url : prev.manifest_url,
          can_restore_pages: s.can_restore_pages,
          cover_image_url: prev.cover_image_url || s.cover_image_url,
          identification: mergeStoredIdentification(s.identification, prev.identification),
          chapter_count: Math.max(prev.chapter_count || 0, s.chapter_count || 0),
          original_author: prev.original_author || s.original_author,
          source_publisher: prev.source_publisher || s.source_publisher,
          source_attribution: prev.source_attribution || s.source_attribution,
        });
      }
    }
    for (const { series } of offlineDownloads) {
      if (!map.has(series.series_slug)) map.set(series.series_slug, series);
    }
    return Array.from(map.values()).filter((comic) => !hidesLinkComic(comic, isAdmin));
  }, [published, librarySeries, communitySeries, cloudSeries, customSeries, activeProfileId, isAdmin, offlineDownloads]);

  const activeSeries = useMemo(
    () =>
      allSeries.find((s) => s.series_slug === activeSeriesSlug) ??
      // Never open another reader's shared comic or a free one unasked
      allSeries.find((s) => !s.is_community && !s.is_gallery) ??
      null,
    [allSeries, activeSeriesSlug]
  );
  const readingDirection = activeSeries?.identification?.metadata.direction;
  const readerSettings = useMemo<ReaderSettings>(() => ({
    ...settings,
    showTranslation: comicShowTranslation,
    ...((readingDirection === 'ltr' || readingDirection === 'rtl') && {
      panelOrder: readingDirection,
      panelSwipeNext: readingDirection === 'rtl' ? 'right' : 'left',
    }),
    ...(readingDirection === 'vertical' && { pageLayout: 'single' }),
  }), [settings, comicShowTranslation, readingDirection]);

  const customChapters = customChaptersBySeries[activeSeries?.series_slug ?? ''] ?? NO_CHAPTERS;

  const activeReadChapters = useMemo(
    () => (activeSeries ? progressBySeries[activeSeries.series_slug]?.readChapters ?? [] : []),
    [activeSeries, progressBySeries]
  );

  const savedItemIds = useMemo(() => {
    const set = new Set(islandItems.map((i) => i.id));
    if (user && profileReady) {
      for (const id of knownCloudSavedIds) set.add(id);
    }
    return set;
  }, [islandItems, user, profileReady, knownCloudSavedIds]);

  const activeSeriesBookmarks = useMemo(
    () => (activeSeries ? getSeriesBookmarks(bookmarks, activeSeries.series_slug) : []),
    [bookmarks, activeSeries]
  );

  /** Where reading stopped in the open comic. */
  const autoBookmark = useMemo(() => {
    const place = activeSeries ? progressBySeries[activeSeries.series_slug] : undefined;
    return place?.lastChapterId && place.panelId
      ? { chapterId: place.lastChapterId, panelId: place.panelId, panelNumber: place.panelNumber ?? 1 }
      : null;
  }, [activeSeries, progressBySeries]);

  const bookmarkedPanelKeys = useMemo(
    () => new Set(activeSeriesBookmarks.map((bm) => `${bm.chapterId}::${bm.panelId}`)),
    [activeSeriesBookmarks]
  );

  /** Where the whole page layout opens: the page of the panel being read, when that page has an uncut image. */
  const wholePageStart = useMemo(() => {
    if (!chapterData) return null;
    const direction = chapterData.panel_order ?? settings.panelOrder;
    const panelId =
      (shownPanel?.chapterId === chapterData.chapter_id ? shownPanel.panelId : undefined) ??
      labJump?.panelId ??
      (autoBookmark?.chapterId === chapterData.chapter_id ? autoBookmark.panelId : undefined);
    const index = pageIndexOfPanel(chapterData.panels, panelId, direction);
    return { direction, panelId, available: wholePageAt(chapterData.panels, index, direction) !== null };
  }, [chapterData, shownPanel, labJump, autoBookmark, settings.panelOrder]);
  /** The layout in effect: a page without an uncut image falls back to the scrolling panels. */
  const effectiveViewMode: ReaderViewMode =
    comicViewMode === 'whole-page' && chapterData && !wholePageStart?.available ? 'stream' : comicViewMode;

  // 1. Firebase Auth listener + strict per-profile isolation & ensureUserProfile gate
  useEffect(() => {
    const openProfile = (firebaseUser: User | null, movedComics: string[] = []) => {
      const nextProfileId = normalizeProfileId(firebaseUser?.uid);
      setBrowserComicProfile(nextProfileId);
      const profileSwitched = hydratedProfileIdRef.current !== nextProfileId;
      const guestMoved =
        STORE_BUILD && firebaseUser !== null && (moveGuestProfile(nextProfileId) || movedComics.length > 0);
      if (guestMoved) {
        guestMovedRef.current = true;
        // The open chapter shows files that are no longer in the guest's folder
        setManifest(null);
        setChapterData(null);
        autoCutRef.current.clear();
      }

      setUser(firebaseUser);
      setAuthReady(true);
      setAuthError(null);
      setLastActiveProfileId(window.localStorage, nextProfileId);

      // Clear previous profile's cloud & volatile in-memory state on any sign-out or profile switch
      if (!firebaseUser || profileSwitched) {
        resetFirestoreClientCache();
        setProfileReady(false);
        setCloudIslandItems([]);
        setCloudIslandCounts(null);
        setCloudIslandCursor(null);
        setCloudIslandHasMore(false);
        setKnownCloudSavedIds(new Set());
        setCloudBookmarks([]);
        setActiveBookmarksCursor(null);
        setActiveBookmarksHasMore(false);
        setCloudProgressMap({});
        setCloudSeries(loadAccountSeries(nextProfileId));
        setCloudSeriesCursor(null);
        setCloudSeriesHasMore(false);
        setLinkComicsInAccount(false);
        setCloudChapterList({ slug: '', items: [] });
        setCloudChaptersCursor(null);
        setCloudChaptersHasMore(false);
        lastCloudSettingsRef.current = null;
        progressQueue.current.reset();
        lastCloudProgressRef.current = {};
        conflictedProgressSlugsRef.current.clear();
        locallyEditedProgressSlugsRef.current.clear();
        initialProgressAnchorRef.current.clear();
        checkedCloudIslandIdsRef.current.clear();
        loadedProgressSlugsRef.current.clear();
        loadedBookmarkSlugsRef.current.clear();
        galleryCloudLoadedRef.current = false;
        setCloudLibraryChecked(false);
        cloudChapterPanelsCacheRef.current.clear();
      }

      if (profileSwitched || guestMoved) {
        hydratedProfileIdRef.current = nextProfileId;
        setActiveProfileId(nextProfileId);
        setChapterConverting(false);
        setActionNotice((current) => current?.failedConversion ? null : current);
        setConversionProgress(NO_PROGRESS);
        setCustomChaptersBySeries({});
        savedUntranslatedRef.current.clear();
        settingsAtOpenRef.current = loadInitialSettings(nextProfileId);
        setSettings(settingsAtOpenRef.current);
        setStudyLanguage(loadStudyLanguage(window.localStorage, nextProfileId));
        setStudyPlan(loadStudyPlan(window.localStorage, nextProfileId));
        setLocalIslandItems(loadSavedIsland(nextProfileId));
        setLocalBubbleCrop(loadSavedBubbleCrop(nextProfileId));
        setLocalBookmarks(loadSavedBookmarks(nextProfileId));
        setLocalProgressMap(loadLocalReadMap(nextProfileId));
        setCustomSeries(loadCustomSeries(nextProfileId));

        const nextSaved = loadSavedProgress(nextProfileId);
        if (nextSaved?.seriesSlug) {
          pendingChapterRestoreRef.current = nextSaved.chapterId;
          pendingScrollRestoreRef.current = nextSaved.scrollY;
          setActiveSeriesSlug(nextSaved.seriesSlug);
        }
      }

      {
        // The files are the truth. The saved list of comics can be lost or old.
        void findDeviceComics(nextProfileId)
          .then((found) => {
            if (hydratedProfileIdRef.current === nextProfileId) {
              setCustomSeries((prev) => {
                const saved = new Map(prev.map((s) => [s.series_slug, s]));
                return withFoundComics(prev, found).map((s) => withComicDetails(s, saved.get(s.series_slug)));
              });
            }
          })
          .catch((err) => console.error('The comics on this device could not be listed:', err));
      }

      if (!firebaseUser) {
        setAdminRole(undefined);
        setOpenReports([]);
        setOpenReportsCursor(null);
        setOpenReportsHasMore(false);
        return;
      }

      setAdminRole(undefined);
      setProfileReady(false);
    };

    let events = 0;
    let lastUid = auth.currentUser?.uid ?? null;
    const unsub = onAuthStateChanged(auth, (firebaseUser) => {
      const event = ++events;
      const nextUid = firebaseUser?.uid ?? null;
      if (nextUid !== lastUid || normalizeProfileId(nextUid) !== hydratedProfileIdRef.current) {
        setIsUploadModalOpen(false);
        setRelinkTarget(null);
        linkToConvertRef.current = null;
      }
      lastUid = nextUid;
      if (!isNativeApp || !firebaseUser) {
        openProfile(firebaseUser);
        return;
      }
      // The guest's files move first, so that the account opens with them in place
      const profileId = normalizeProfileId(firebaseUser.uid);
      void moveGuestComics(profileId)
        .then(async (slugs) => {
          for (const slug of slugs) await clearSeriesCaches(slug, profileId);
          return slugs;
        })
        .catch(() => [])
        .then((slugs) => {
          if (event === events) openProfile(firebaseUser, slugs);
        });
    });
    return () => {
      events = -1;
      unsub();
    };
  }, []);

  useEffect(() => {
    const onReturn = () => {
      if (!document.hidden) setComebacks((n) => n + 1);
    };
    document.addEventListener('visibilitychange', onReturn);
    window.addEventListener('online', onReturn);
    return () => {
      document.removeEventListener('visibilitychange', onReturn);
      window.removeEventListener('online', onReturn);
    };
  }, []);

  const syncPendingReadingPlace = useCallback(async (
    uid: string, profileId: string, slug: string, current: () => boolean,
  ): Promise<'saved' | 'retry' | 'conflict'> => {
    const storage = progressStorage();
    if (!current() || auth.currentUser?.uid !== uid || hydratedProfileIdRef.current !== profileId) return 'conflict';
    const pending = pendingReadingPlaces(storage, profileId).get(slug);
    if (!pending) return 'saved';
    const result = await saveSeriesProgressCloud(uid, pending.record, pending.expectedRevision);
    if (!current() || auth.currentUser?.uid !== uid || hydratedProfileIdRef.current !== profileId) return 'conflict';
    if (!result.record && !result.conflict) return 'retry';
    settleReadingPlace(storage, profileId, pending, result.applied, result.record);
    if (!result.applied) {
      lastCloudProgressRef.current[slug] = result.record;
      conflictedProgressSlugsRef.current.add(slug);
      const place = result.record ? placeFromAccount(profileId, result.record) : null;
      setCloudProgressMap((prev) => {
        if (place) return { ...prev, [slug]: place };
        const next = { ...prev };
        delete next[slug];
        return next;
      });
      return 'conflict';
    }
    if (result.record) {
      lastCloudProgressRef.current[slug] = result.record;
      setCloudProgressMap((prev) => pendingReadingPlaces(storage, profileId).has(slug)
        ? prev : { ...prev, [slug]: result.record! });
    }
    return 'saved';
  }, [placeFromAccount]);

  const queuePendingReadingPlace = useCallback((uid: string, profileId: string, slug: string, immediately: boolean) => {
    progressQueue.current.enqueue(slug, (current) => syncPendingReadingPlace(uid, profileId, slug, current), immediately);
  }, [syncPendingReadingPlace]);

  // 1a. Open the account. Without a connection this fails, so it is tried again.
  useEffect(() => {
    if (!user || profileReady || connectingUidRef.current === user.uid) return;
    const { uid } = user;
    const profileId = normalizeProfileId(uid);
    const isCurrent = () => auth.currentUser?.uid === uid && hydratedProfileIdRef.current === profileId;
    connectingUidRef.current = uid;
    void (async () => {
      try {
        const cloudSettings = await ensureUserProfile(user, loadInitialSettings(profileId));
        const places = await uploadGuestPlaces(uid, isCurrent);
        if (!isCurrent()) return;
        const storage = progressStorage();
        const legacy = loadSavedProgress(profileId);
        if (legacy?.baseRevision && !pendingReadingPlaces(storage, profileId).has(legacy.seriesSlug)) {
          // A previous version kept one local place with its account revision.
          const cloud = await loadSeriesProgressDoc(uid, legacy.seriesSlug).catch(() => null);
          if (!isCurrent()) return;
          const local = loadSavedProgress(profileId);
          if (cloud && local?.baseRevision && !pendingReadingPlaces(storage, profileId).has(cloud.seriesSlug)) {
            const resumed = resumeLocalPlace(local, cloud, false);
            if (resumed !== cloud && shouldSyncProgressToCloud(cloud, resumed, true)) {
              rememberReadingRevision(storage, profileId, cloud.seriesSlug, cloud);
              queueReadingPlace(storage, profileId, { ...resumed, updatedAt: local.updatedAt });
            }
          }
        }
        const waiting = [...pendingReadingPlaces(storage, profileId).keys()];
        for (const slug of waiting) delete places[slug];
        await Promise.all(waiting.map((slug) => syncPendingReadingPlace(uid, profileId, slug, isCurrent)));
        if (!isCurrent()) return;
        lastCloudSettingsRef.current = cloudSettings;
        const pendingTheme = readScopedStorage(window.localStorage, SETUP_THEME_KEY, profileId);
        const setupTheme = THEME_OPTIONS.find(({ id }) => id === pendingTheme)?.id;
        if (setupTheme === cloudSettings.theme) removeScopedStorage(window.localStorage, SETUP_THEME_KEY, profileId);
        const accountSettings = setupTheme ? { ...cloudSettings, theme: setupTheme } : cloudSettings;
        setSettings((now) => keepRecentSettings(settingsAtOpenRef.current, now, accountSettings));
        setCloudProgressMap((prev) => ({ ...prev, ...places }));
        setAuthError(null);
        setProfileReady(true);
        for (const slug of pendingReadingPlaces(progressStorage(), profileId).keys()) {
          queuePendingReadingPlace(uid, profileId, slug, false);
        }
        if (guestMovedRef.current) {
          guestMovedRef.current = false;
          setActionNotice({ message: t('Your comics and words on this phone are now in your account.') });
        }
      } catch (err) {
        if (!isCurrent()) return;
        setAuthError(err instanceof Error ? err.message : t('Your profile could not be loaded.'));
        window.setTimeout(() => setComebacks((n) => n + 1), 30_000);
      } finally {
        if (connectingUidRef.current === uid) connectingUidRef.current = '';
      }
    })();
  }, [user, profileReady, comebacks, syncPendingReadingPlace, queuePendingReadingPlace]);

  // 1b. Words and bookmarks that were saved before the account was open are kept on this device until now
  useEffect(() => {
    if (!user || !profileReady) return;
    const { uid } = user;
    const profileId = normalizeProfileId(uid);
    const words = loadSavedIsland(profileId);
    const marks = loadSavedBookmarks(profileId);
    if (words.length === 0 && marks.length === 0) return;
    const isCurrent = () => hydratedProfileIdRef.current === profileId;
    const show = () => {
      setCloudIslandItems((prev) => mergePaginatedById(prev, words));
      setKnownCloudSavedIds((prev) => new Set([...prev, ...words.map((w) => w.id)]));
      setCloudBookmarks((prev) => mergePaginatedById(prev, marks));
    };
    show();
    void (async () => {
      for (const word of words) {
        try {
          if (!(await checkCloudIslandItemExists(uid, word.id))) await upsertCloudIslandItem(uid, word);
        } catch {
          continue; // Stays on this device for the next try
        }
        if (!isCurrent()) return;
        setLocalIslandItems((prev) => removeIslandItem(prev, word.id));
      }
      for (const mark of marks) {
        try {
          await upsertCloudBookmark(uid, mark);
        } catch {
          continue;
        }
        if (!isCurrent()) return;
        setLocalBookmarks((prev) => removeBookmark(prev, mark.id));
      }
      if (words.length === 0) return;
      const counts = await loadIslandCounts(uid);
      if (isCurrent()) setCloudIslandCounts(counts);
    })().catch(() => {});
  }, [user, profileReady, comebacks]);

  // 1c. Handle Stripe Checkout redirect return (?billing=success&session_id=...) and legal deep-links (?open=...)
  useEffect(() => {
    if (typeof window === 'undefined' || !authReady) return;
    const params = new URLSearchParams(window.location.search);
    const openParam = params.get('open');
    if (openParam === 'account-deletion' || openParam === 'account') {
      params.delete('open');
      const nextUrl = `${window.location.pathname}${params.toString() ? `?${params.toString()}` : ''}`;
      window.history.replaceState({}, '', nextUrl);
      setAccountLegalModalState({ open: true, tab: 'account' });
    } else if (openParam === 'privacy') {
      params.delete('open');
      const nextUrl = `${window.location.pathname}${params.toString() ? `?${params.toString()}` : ''}`;
      window.history.replaceState({}, '', nextUrl);
      setAccountLegalModalState({ open: true, tab: 'privacy' });
    } else if (openParam === 'terms') {
      params.delete('open');
      const nextUrl = `${window.location.pathname}${params.toString() ? `?${params.toString()}` : ''}`;
      window.history.replaceState({}, '', nextUrl);
      setAccountLegalModalState({ open: true, tab: 'terms' });
    }

    const billingStatus = params.get('billing');
    const sessionId = params.get('session_id');
    if (!billingStatus) return;

    if (billingStatus === 'cancelled') {
      params.delete('billing');
      params.delete('session_id');
      const nextUrl = `${window.location.pathname}${params.toString() ? `?${params.toString()}` : ''}`;
      window.history.replaceState({}, '', nextUrl);
      setActionNotice({
        message: t('Checkout cancelled — no charge was made. You can still upload unlimited Python comics for free.'),
      });
      return;
    }

    if (billingStatus === 'success' && sessionId && user && profileReady) {
      params.delete('billing');
      params.delete('session_id');
      const nextUrl = `${window.location.pathname}${params.toString() ? `?${params.toString()}` : ''}`;
      window.history.replaceState({}, '', nextUrl);

      void (async () => {
        try {
          const authHeaders = await getFirebaseAuthHeaders();
          const res = await fetch(resolveApiUrl('/api/billing/verify-session'), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...authHeaders },
            body: JSON.stringify({ sessionId }),
          });
          const data = (await res.json()) as {
            ok?: boolean;
            creditsAdded?: number;
            alreadyProcessed?: boolean;
            tip?: boolean;
            error?: string;
          };
          if (res.ok && data.ok) {
            setActionNotice({
              message: data.tip
                ? t('Thank you for your tip! It helps pay for the AI and the server.')
                : data.alreadyProcessed
                ? t('Your AI conversions were added already. Thank you for helping to pay for the server!')
                : t('Thank you for helping to pay for the server! AI conversions added: {creditsAdded}', { creditsAdded: data.creditsAdded ?? 0 }),
            });
          } else {
            setActionNotice({
              message: data.error || t('Could not confirm your credit pack yet. Refresh shortly.'),
            });
          }
        } catch {
          setActionNotice({
            message: t('Your payment could not be checked now. If you paid, your conversions are still added.'),
          });
        }
      })();
    }
  }, [authReady, user, profileReady]);

  // 2. Fetch lightweight aggregate Language Island counts on sign-in (3 index count queries instead of 250 full docs)
  useEffect(() => {
    if (!authReady || !user || !profileReady) return;
    let cancelled = false;
    void loadIslandCounts(user.uid)
      .then((counts) => {
        if (!cancelled) setCloudIslandCounts(counts);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [authReady, user, profileReady]);

  // 3. Lazy paginated Language Island query — runs ONLY when the user opens Language Island or changes filter
  useEffect(() => {
    if (activeView !== 'island' || !authReady || !user || !profileReady) return;
    let cancelled = false;
    setLoadingCloudIsland(true);
    void loadUserIslandPage(user.uid, { kind: islandFilter })
      .then((page) => {
        if (cancelled) return;
        setCloudIslandItems(page.items);
        setCloudIslandCursor(page.nextCursor);
        setCloudIslandHasMore(page.hasMore);
        setKnownCloudSavedIds((prev) => {
          const next = new Set(prev);
          for (const it of page.items) next.add(it.id);
          return next;
        });
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoadingCloudIsland(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeView, islandFilter, authReady, user, profileReady]);

  useEffect(() => {
    if (STORE_BUILD && authReady && !user) endImageSession();
  }, [authReady, user]);

  useEffect(() => {
    const onChange = () => {
      if (!document.hidden) {
        galleryCloudLoadedRef.current = false;
        setLibraryVisit((n) => n + 1);
      }
    };
    document.addEventListener('visibilitychange', onChange);
    window.addEventListener('online', onChange);
    return () => {
      document.removeEventListener('visibilitychange', onChange);
      window.removeEventListener('online', onChange);
    };
  }, []);

  useEffect(() => {
    if (activeView === 'gallery') galleryCloudLoadedRef.current = false;
  }, [activeView]);

  // 4. Account comics: read when the library opens, or at once when there is nothing else to read.
  // The phone app has no other list of them, so it always asks.
  const needsCloudLibrary = activeView === 'gallery' || activeView === 'library' || (libraryReady && (STORE_BUILD || !activeSeries));
  useEffect(() => {
    if (!needsCloudLibrary || !authReady || !user || !profileReady || galleryCloudLoadedRef.current) {
      return;
    }
    let cancelled = false;
    let done = false;
    galleryCloudLoadedRef.current = true;
    const progressAtRequest = { ...lastCloudProgressRef.current };

    void Promise.all([
      // Without permission to load images the comics would open empty
      Promise.resolve(!STORE_BUILD || startImageSession(user)).then(async (ready) => {
        if (!ready) throw new Error('Images in the account cannot be loaded now.');
        if (!STORE_BUILD) return { ...(await loadUserSeriesPage(user.uid)), linkComics: false };
        const role = await loadAdminRole(user).catch(() => null);
        if (!cancelled) setAdminRole(role);
        return loadAppSeries(user.uid, Boolean(role));
      }).catch(() => null),
      loadUserProgressPage(user.uid).catch(() => ({ items: [] })),
      loadRecentBookmarksPage(user.uid).catch(() => ({ items: [] })),
    ])
      .then(([seriesPage, progressPage, bookmarksPage]) => {
        const profileId = normalizeProfileId(user.uid);
        if (cancelled || auth.currentUser?.uid !== user.uid || hydratedProfileIdRef.current !== profileId) return;
        if (seriesPage) {
          setCloudSeries(seriesPage.items);
          setCloudSeriesCursor(seriesPage.nextCursor);
          setCloudSeriesHasMore(seriesPage.hasMore);
          setLinkComicsInAccount(seriesPage.linkComics);
        } else galleryCloudLoadedRef.current = false;

        const observed = progressPage.items.filter((rec) =>
          observeCloudProgress(user.uid, profileId, rec.seriesSlug, rec, progressAtRequest[rec.seriesSlug])
        );
        const places = observed.map((rec) => placeFromAccount(profileId, rec));
        setCloudProgressMap((prev) => {
          const next = { ...prev };
          for (const place of places) next[place.seriesSlug] = place;
          for (const rec of progressPage.items) {
            loadedProgressSlugsRef.current.add(rec.seriesSlug);
          }
          return next;
        });

        setCloudBookmarks((prev) => mergePaginatedById(prev, bookmarksPage.items));
      })
      .catch(() => {
        galleryCloudLoadedRef.current = false;
      })
      .finally(() => {
        done = true;
        if (!cancelled) setCloudLibraryChecked(true);
      });

    return () => {
      cancelled = true;
      if (!done) galleryCloudLoadedRef.current = false;
    };
  }, [activeView, needsCloudLibrary, libraryVisit, authReady, user, profileReady, observeCloudProgress]);

  // 4b. Public Community Gallery query — runs when Gallery opens (or for guests too!) so everyone sees everyone's uploads
  useEffect(() => {
    if (STORE_BUILD || (activeView !== 'gallery' && activeView !== 'library')) return;
    let cancelled = false;
    void loadCommunitySeriesPage()
      .then((page) => {
        if (cancelled) return;
        setCommunitySeries(page.items);
        setCommunitySeriesCursor(page.nextCursor);
        setCommunitySeriesHasMore(page.hasMore);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [activeView, libraryVisit]);

  // 4c. What administrators see: their screen, and the reports when it opens
  useEffect(() => {
    if (!user || !profileReady) return;
    let cancelled = false;
    loadAdminRole(user).then(
      (role) => {
        if (!cancelled) setAdminRole(role);
      },
      () => {
        if (!cancelled) setAdminRole(null);
      }
    );
    return () => {
      cancelled = true;
    };
  }, [user, profileReady]);

  useEffect(() => {
    if (activeView !== 'admin' || !isAdmin || !user || !profileReady) return;
    let cancelled = false;
    void loadOpenCommunityReportsPage()
      .then((page) => {
        if (cancelled) return;
        setOpenReports(page.items);
        setOpenReportsCursor(page.nextCursor);
        setOpenReportsHasMore(page.hasMore);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [activeView, isAdmin, user, profileReady]);

  // Cleanup scrape polling timers on unmount
  useEffect(() => {
    const timers = pollTimersRef.current;
    return () => {
      Object.values(timers).forEach((id) => window.clearInterval(id));
    };
  }, []);

  const menus = menusOf(settings);
  useEffect(() => void showMenusIn(menus), [menus]);

  const visibleAppearance = setupPreview?.appearance ?? appearance;
  const visibleTheme = setupPreview?.theme ?? settings.theme;
  useLayoutEffect(() => {
    const preference = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const light = applyAppearanceToDocument(visibleAppearance, visibleTheme, preference.matches);
      applySystemBars(light ? 'light-hc' : 'dark-hc');
    };
    apply();
    preference.addEventListener('change', apply);
    return () => preference.removeEventListener('change', apply);
  }, [visibleAppearance, visibleTheme]);

  const [inlineNavigation, setInlineNavigation] = useState(false);
  useLayoutEffect(() => {
    const layoutNavigation = () => {
      const textSize = parseFloat(getComputedStyle(document.documentElement).fontSize);
      setInlineNavigation(window.innerWidth >= Math.max(640, 40 * textSize));
    };
    layoutNavigation();
    window.addEventListener('resize', layoutNavigation);
    const observer = new ResizeObserver(layoutNavigation);
    observer.observe(document.body);
    return () => {
      window.removeEventListener('resize', layoutNavigation);
      observer.disconnect();
    };
  }, [visibleAppearance]);

  // Persist settings scoped to activeProfileId & debounce sync to Firestore when signed in
  useEffect(() => {
    if (hydratedProfileIdRef.current === activeProfileId) {
      writeScopedStorage(
        window.localStorage,
        SETTINGS_STORAGE_KEY,
        activeProfileId,
        JSON.stringify(settings)
      );
    }

    if (user && profileReady) {
      if (settingsSyncTimerRef.current !== null) {
        window.clearTimeout(settingsSyncTimerRef.current);
        settingsSyncTimerRef.current = null;
      }
      const current = () => auth.currentUser?.uid === user.uid && hydratedProfileIdRef.current === activeProfileId;
      const schedule = () => {
        if (!current() || settingsWritesRef.current.has(user.uid) || settingsSyncTimerRef.current !== null ||
            !hasSettingsChanged(lastCloudSettingsRef.current, latestSettingsRef.current)) return;
        settingsSyncTimerRef.current = window.setTimeout(() => {
          settingsSyncTimerRef.current = null;
          if (!current() || settingsWritesRef.current.has(user.uid)) return;
          const snapshot = { ...latestSettingsRef.current };
          if (!hasSettingsChanged(lastCloudSettingsRef.current, snapshot)) return;
          settingsWritesRef.current.add(user.uid);
          let saved = false;
          void saveUserSettingsCloud(user, snapshot).then(() => {
            if (current()) {
              lastCloudSettingsRef.current = snapshot;
              if (readScopedStorage(window.localStorage, SETUP_THEME_KEY, activeProfileId) === snapshot.theme) {
                removeScopedStorage(window.localStorage, SETUP_THEME_KEY, activeProfileId);
              }
            }
            saved = true;
          }).catch(() => {}).finally(() => {
            settingsWritesRef.current.delete(user.uid);
            // A newer choice may arrive while the write is pending, including changing back to the old setting.
            if (saved || hasSettingsChanged(snapshot, latestSettingsRef.current)) schedule();
          });
        }, 1500);
      };
      schedule();
    }
  }, [settings, user, profileReady, activeProfileId]);

  // Persist profile-scoped Language Island locally
  useEffect(() => {
    if (hydratedProfileIdRef.current !== activeProfileId) return;
    writeScopedStorage(
      window.localStorage,
      ISLAND_STORAGE_KEY,
      activeProfileId,
      JSON.stringify(localIslandItems)
    );
  }, [localIslandItems, activeProfileId]);

  // This preference and the single most recent preview stay on this device.
  useEffect(() => {
    if (hydratedProfileIdRef.current !== activeProfileId) return;
    if (localBubbleCrop) {
      writeScopedStorage(window.localStorage, BUBBLE_CROP_STORAGE_KEY, activeProfileId, JSON.stringify(localBubbleCrop));
    } else {
      removeScopedStorage(window.localStorage, BUBBLE_CROP_STORAGE_KEY, activeProfileId);
    }
  }, [localBubbleCrop, activeProfileId]);

  // Persist profile-scoped per-manga bookmarks locally
  useEffect(() => {
    if (hydratedProfileIdRef.current !== activeProfileId) return;
    writeScopedStorage(
      window.localStorage,
      BOOKMARKS_STORAGE_KEY,
      activeProfileId,
      JSON.stringify(localBookmarks)
    );
  }, [localBookmarks, activeProfileId]);

  // Persist profile-scoped read chapters map locally
  useEffect(() => {
    if (hydratedProfileIdRef.current !== activeProfileId) return;
    writeScopedStorage(
      window.localStorage,
      READ_CHAPTERS_STORAGE_KEY,
      activeProfileId,
      JSON.stringify(localProgressMap)
    );
  }, [localProgressMap, activeProfileId]);

  // Persist profile-scoped custom manga series locally
  useEffect(() => {
    if (hydratedProfileIdRef.current !== activeProfileId) return;
    writeScopedStorage(
      window.localStorage,
      CUSTOM_SERIES_STORAGE_KEY,
      activeProfileId,
      JSON.stringify(customSeries)
    );
  }, [customSeries, activeProfileId]);

  // Keep the places from the account on this device too, so the next start opens there at once
  useEffect(() => {
    if (user && profileReady) setLocalProgressMap((prev) => ({ ...prev, ...cloudProgressMap }));
  }, [cloudProgressMap, user, profileReady]);

  useEffect(() => {
    if (!STORE_BUILD || !cloudLibraryChecked || hydratedProfileIdRef.current !== activeProfileId) return;
    writeScopedStorage(window.localStorage, ACCOUNT_SERIES_STORAGE_KEY, activeProfileId, JSON.stringify(cloudSeries));
  }, [cloudSeries, cloudLibraryChecked, activeProfileId]);

  // Fast single-request cold-start bootstrap (eliminates 3-hop library -> manifest -> chapter waterfall)
  const fetchLibrary = useCallback(async () => {
    const profileId = hydratedProfileIdRef.current;
    const saved = loadSavedProgress(profileId);
    const hadInstantBoot = Boolean(initialBootRef.current?.chapter);
    if (!hadInstantBoot) {
      setLoading(true);
    }
    setError(null);

    try {
      const qs = new URLSearchParams();
      if (saved?.seriesSlug) qs.set('seriesSlug', saved.seriesSlug);
      if (saved?.chapterId) qs.set('chapterId', saved.chapterId);

      const bootRes = STORE_BUILD
        ? null
        : await fetch(resolveApiUrl(`/api/bootstrap${qs.toString() ? `?${qs.toString()}` : ''}`));
      if (bootRes?.ok) {
        const payload = (await bootRes.json()) as {
          library?: LibraryCatalog;
          activeSeriesSlug?: string;
          manifest?: SeriesManifest | null;
          scrapeStatus?: ScrapeJobStatus | null;
          chapter?: ChapterData | null;
        };

        const catalog = payload.library;
        const seriesEntries: SeriesEntry[] = (catalog?.series || []).map((s) => ({
          ...s,
          english_title: s.english_title || s.series_title,
          cover_image_url: s.cover_image_url || '',
        }));
        const defaultSlug =
          catalog?.default_series || seriesEntries[0]?.series_slug || '';

        setLibrarySeries(seriesEntries);

        const storedCustom = loadCustomSeries(profileId);
        const combined = [
          ...seriesEntries,
          ...storedCustom.filter((c) => !seriesEntries.some((s) => s.series_slug === c.series_slug)),
          ...GALLERY_COMICS,
        ];

        const resolvedSlug =
          saved && combined.some((s) => s.series_slug === saved.seriesSlug)
            ? saved.seriesSlug
            : payload.activeSeriesSlug || defaultSlug;

        if (payload.manifest || payload.scrapeStatus) {
          setCachedManifest(
            resolvedSlug,
            payload.manifest ?? null,
            payload.scrapeStatus ?? null,
            profileId
          );
        }

        if (resolvedSlug === payload.activeSeriesSlug) {
          bootstrappedSlugRef.current = resolvedSlug;
          if (payload.manifest) {
            setManifest(payload.manifest);
          }
          if (payload.scrapeStatus && payload.scrapeStatus.chapters?.length > 0) {
            setScrapeJobs((prev) => ({ ...prev, [resolvedSlug]: payload.scrapeStatus! }));
          }
          if (payload.chapter) {
            const normalized = normalizeChapterData(payload.chapter);
            setCachedChapter(resolvedSlug, normalized, profileId);
            setChapterData(normalized);
            setChapterDataSlug(resolvedSlug);
            setCurrentChapterId(normalized.chapter_id);
            setLoading(false);
            if (saved && saved.seriesSlug === resolvedSlug && saved.chapterId === normalized.chapter_id) {
              pendingScrollRestoreRef.current = saved.scrollY;
            }
          }
          if (catalog) {
            saveBootSnapshot(
              {
                library: { default_series: defaultSlug, series: seriesEntries },
                activeSeriesSlug: resolvedSlug,
                manifest: payload.manifest ?? null,
                scrapeStatus: payload.scrapeStatus ?? null,
                chapter: payload.chapter ? normalizeChapterData(payload.chapter) : null,
              },
              profileId
            );
          }
        } else if (saved && combined.some((s) => s.series_slug === saved.seriesSlug)) {
          pendingChapterRestoreRef.current = saved.chapterId;
          pendingScrollRestoreRef.current = saved.scrollY;
        }

        setActiveSeriesSlug(resolvedSlug);
        return;
      }

      // Fallback to static library.json if bootstrap endpoint is unavailable
      const res = STORE_BUILD ? null : await fetch(resolveApiUrl('/data/processed/library.json'));
      let seriesEntries: SeriesEntry[] = [];
      let defaultSlug = '';

      if (res?.ok) {
        const catalog = (await res.json()) as LibraryCatalog;
        seriesEntries = (catalog.series || []).map((s) => ({
          ...s,
          english_title: s.english_title || s.series_title,
          cover_image_url: s.cover_image_url || '',
        }));
        defaultSlug = catalog.default_series || seriesEntries[0]?.series_slug || '';
      }

      setLibrarySeries(seriesEntries);

      const storedCustom = [...loadCustomSeries(profileId), ...loadAccountSeries(profileId)];
      const combined = [
        ...seriesEntries,
        ...storedCustom.filter((c) => !seriesEntries.some((s) => s.series_slug === c.series_slug)),
        ...GALLERY_COMICS,
      ];

      if (saved && combined.some((s) => s.series_slug === saved.seriesSlug)) {
        pendingChapterRestoreRef.current = saved.chapterId;
        pendingScrollRestoreRef.current = saved.scrollY;
        setActiveSeriesSlug(saved.seriesSlug);
      } else {
        setActiveSeriesSlug(defaultSlug);
      }
    } catch (err) {
      reportError('comic', err, { action: 'load the list' });
      if (!hadInstantBoot) {
        setError(err instanceof Error ? err.message : t('Your comics could not be loaded.'));
        setLoading(false);
      }
    } finally {
      setLibraryReady(true);
    }
  }, []);

  useEffect(() => {
    void fetchLibrary();
  }, [fetchLibrary]);

  useEffect(() => {
    // The phone app does not have this font and uses the one of the phone
    if (!STORE_BUILD && settings.fontFamily === 'noto-sans-jp') void import('./website/notoSansJp').catch(() => {});
  }, [settings.fontFamily]);

  const originalUrl = activeSeries?.source_type === 'scraped' ? chapterData?.source_uri || activeSeries.start_url : '';
  const chapterOriginal =
    activeSeries && originalUrl.startsWith('https://')
      ? { url: originalUrl, publisher: activeSeries.source_publisher || activeSeries.source_site }
      : undefined;
  const toggleTranscript = chapterData && !chapterData.requires_purchase
    ? () => {
        const next: ReaderViewMode = comicViewMode === 'transcript' ? 'stream' : 'transcript';
        usualViewModeRef.current = next;
        setReaderViewMode(next);
        setComicViewMode(next);
      }
    : undefined;

  /** Panel Lab uses a dedicated Study pane in landscape, so hide the Options sidebar while it is active. */
  const inPanelLab =
    activeView === 'reader' &&
    comicViewMode === 'panel-lab' &&
    !loading &&
    !error &&
    Boolean(chapterData) &&
    !chapterData?.requires_purchase;
  /** Wide screens show the display settings beside the comic, so the button for them would be a second copy. */
  const displaySettingsOnPage = activeView === 'reader' && Boolean(activeSeries || chapterData);
  const showReaderSidebar = displaySettingsOnPage && !inPanelLab;
  const readerGrid = !inPanelLab ? [
    appearance.tabletSplit && 'md:max-lg:grid md:max-lg:grid-cols-[minmax(0,1fr)_min(var(--app-sidebar-width),42%)] md:max-lg:gap-4',
    appearance.desktopSidebar && 'lg:grid lg:grid-cols-[minmax(0,1fr)_min(var(--app-sidebar-width),42%)] lg:gap-8',
  ].filter(Boolean).join(' ') : '';
  const sidebarVisibility = !inPanelLab ? [
    appearance.tabletSplit && 'md:max-lg:block', appearance.desktopSidebar && 'lg:block',
  ].filter(Boolean).join(' ') : '';
  const hideDrawerButton = showReaderSidebar ? [
    appearance.tabletSplit && 'md:max-lg:hidden', appearance.desktopSidebar && 'lg:hidden',
  ].filter(Boolean).join(' ') : '';

  /** Nothing else can be seen or used while Panel Lab covers the screen. */
  const labCoversScreen = labFullScreen && inPanelLab;

  useEffect(() => (labCoversScreen ? holdBack() : undefined), [labCoversScreen]);

  // The translation window shows it by itself, next to its Listen button
  const newVersions = useNewVersions();
  const [dismissedVersions, setDismissedVersions] = useState(0);
  // Loading the page again would stop these
  const working = isUploadModalOpen || chapterConverting || splittingPanels || batchConvertState.status === 'running';
  const notice: typeof actionNotice = inspectionTarget && !actionNotice?.failedConversion
    ? null
    : (actionNotice ??
      (authError
        ? { message: authError }
        : newVersions > dismissedVersions && !working && !labCoversScreen
          ? { message: t('A new version of KanaPanel is ready.'), newVersion: true }
          : null));
  useEffect(() => {
    if (!isOnline) setActionNotice({ message: OFFLINE_NOTICE });
    else setActionNotice((now) => (now?.message === OFFLINE_NOTICE ? null : now));
  }, [isOnline]);
  const dismissNotice = () => {
    if (notice?.newVersion) setDismissedVersions(newVersions);
    setActionNotice(null);
    setAuthError(null);
  };
  // A notice lies over whatever is open, so it goes away by itself. Longer when it offers something.
  const noticeMs = notice?.goTo || notice?.requiresAuth ? 20_000 : 10_000;
  const noticeText = notice?.message;
  const passiveOfflineNotice = noticeText === OFFLINE_NOTICE;
  useEffect(() => {
    if (!noticeText || notice?.newVersion || notice?.failedConversion) return;
    const timer = window.setTimeout(dismissNotice, noticeMs);
    return () => window.clearTimeout(timer);
  }, [actionNotice, noticeText, noticeMs]);

  useEffect(
    () =>
      onNativeBack(() => {
        if (labCoversScreen) {
          // Panel Lab closes its text first, then leaves full screen
          pressEscape();
          return true;
        }
        if (activeView === 'reader') return false;
        setActiveView('reader');
        return true;
      }),
    [activeView, labCoversScreen]
  );

  // With no comics left, drop whatever an earlier visit or a deleted comic left on screen
  const hasActiveSeries = Boolean(activeSeries);
  useEffect(() => {
    if (!libraryReady || hasActiveSeries) return;
    setManifest(null);
    setChapterData(null);
    setCurrentChapterId('');
    setLoading(false);
  }, [libraryReady, hasActiveSeries]);

  // Load manifest + scraped status + scoped private Firestore chapters/progress/bookmarks for activeSeries
  // Uses memory + IndexedDB cache immediately (stale-while-revalidate) to eliminate loading spinners.
  useEffect(() => {
    if (!activeSeries) return;

    const slug = activeSeries.series_slug;
    const isSignedInReady = Boolean(user && profileReady);
    const alreadyBootstrapped = bootstrappedSlugRef.current === slug;

    let cancelled = false;
    setError(null);
    setUpdateState({ checking: false, result: null, error: null });
    setCloudChaptersCursor(null);
    setCloudChaptersHasMore(false);
    setActiveBookmarksCursor(null);
    setActiveBookmarksHasMore(false);

    // If bootstrap already loaded manifest + scraped status + chapter for this slug (and user is guest),
    // skip the redundant network round-trips!
    if (alreadyBootstrapped && !isSignedInReady) {
      bootstrappedSlugRef.current = null;
      return;
    }
    if (alreadyBootstrapped) {
      bootstrappedSlugRef.current = null;
    }

    const syncCachedManifest = getCachedManifestSync(slug, activeProfileId);
    if (syncCachedManifest) {
      if (syncCachedManifest.manifest) setManifest({ ...syncCachedManifest.manifest, series_slug: slug });
      if (syncCachedManifest.scrapeStatus?.chapters?.length) {
        setScrapeJobs((prev) => ({ ...prev, [slug]: syncCachedManifest.scrapeStatus! }));
      }
    } else if (!chapterData) {
      setLoading(true);
    }

    // The app combines the account manifest with chapters stored separately in Firestore.
    const fromAccount = STORE_BUILD && !isInApp(activeSeries.manifest_url);

    const allowEpisodes = isPublisherComic(activeSeries) && !hidesLinkComic(activeSeries, isAdmin);
    const readable = (chapter: ChapterSummary) =>
      chapter.has_panels_doc || isAccountFile(chapter.data_url) ||
      (allowEpisodes && chapter.data_url?.startsWith('/api/gigaviewer/episode?'));

    let stopWatching: (() => void) | undefined;
    const loadAllSources = async () => {
      if (!isOnline) {
        const saved = await listOfflineDownloads(activeProfileId).catch(() => []);
        if (cancelled) return;
        const chapters = saved.filter(({ series }) => series.series_slug === slug).map(({ summary }) => summary);
        if (chapters.length) {
          const wanted = pendingChapterRestoreRef.current || progressBySeries[slug]?.lastChapterId;
          pendingChapterRestoreRef.current = null;
          setCurrentChapterId((current) =>
            chapters.some((chapter) => chapter.chapter_id === current)
              ? current
              : chapters.find((chapter) => chapter.chapter_id === wanted)?.chapter_id ?? chapters[0].chapter_id
          );
          return;
        }
      }
      let savedChapters = syncCachedManifest?.manifest?.chapters ?? [];
      // Hydrate from IndexedDB immediately if available while network revalidates
      if (!syncCachedManifest) {
        const idbCached = await getCachedManifest(slug, activeProfileId);
        if (!cancelled && idbCached) {
          savedChapters = idbCached.manifest?.chapters ?? [];
          if (idbCached.manifest) setManifest({ ...idbCached.manifest, series_slug: slug });
          if (idbCached.scrapeStatus?.chapters?.length) {
            setScrapeJobs((prev) => ({ ...prev, [slug]: idbCached.scrapeStatus! }));
          }
        }
      }

      if (cancelled) return;
      if (fromAccount && !isSignedInReady) {
        // Not connected yet: show the saved copy. This runs again once the account is there.
        const last =
          (!pendingBookmarkTargetRef.current && progressBySeries[slug]?.lastChapterId) || pendingChapterRestoreRef.current;
        const start = savedChapters.find((c) => c.chapter_id === last) ?? savedChapters[0];
        if (cancelled || !start) return;
        pendingChapterRestoreRef.current = null;
        setCurrentChapterId((cur) => cur || start.chapter_id);
        return;
      }

      const manifestPromise =
        alreadyBootstrapped && manifest?.series_slug === slug
          ? Promise.resolve(manifest)
          : activeSeries.manifest_url && (!fromAccount || isAccountFile(activeSeries.manifest_url))
          ? fetchComicFile(resolveApiUrl(activeSeries.manifest_url), activeSeries.manifest_url)
              .then((r) => (r.ok ? (r.json() as Promise<SeriesManifest>) : null))
              .catch(() => null)
          : Promise.resolve(null);

      const scrapedPromise =
        STORE_BUILD || activeSeries.is_gallery || isInApp(activeSeries.manifest_url)
          ? Promise.resolve(null)
          : alreadyBootstrapped && scrapeJobs[slug]?.chapters.length
          ? Promise.resolve(scrapeJobs[slug])
          : fetch(resolveApiUrl(`/api/series/scrape-status/${encodeURIComponent(slug)}`), { cache: 'no-store' })
              .then((r) => (r.ok ? (r.json() as Promise<ScrapeJobStatus>) : null))
              .catch(() => null);

      // Keep the active private comic up to date while another device adds chapters.
      const noCloudChapters = { items: [] as ChapterSummary[], nextCursor: null as PageCursor, hasMore: false };
      let latestItems: ChapterSummary[] | undefined;
      let updateList: ((items: ChapterSummary[]) => void) | undefined;
      const cloudChaptersPromise = activeSeries.is_gallery
        ? Promise.resolve(noCloudChapters)
        : activeSeries.is_community
        ? loadCommunitySeriesChaptersPage(slug).catch(() => noCloudChapters)
        : isSignedInReady && user
        ? new Promise<typeof noCloudChapters>((resolve) => {
            stopWatching = watchUserChapters(user.uid, slug, (items) => {
              latestItems = STORE_BUILD ? items.filter(readable) : items;
              if (updateList) {
                updateList(latestItems);
                const first = latestItems[0];
                if (first) setCurrentChapterId((current) => current || first.chapter_id);
              } else {
                resolve({ ...noCloudChapters, items: latestItems });
              }
            }, () => resolve({ ...noCloudChapters, items: savedChapters }));
          })
        : Promise.resolve(noCloudChapters);

      // Single-doc progress read ONLY for the active manga (if not already loaded)
      const progressAtRequest = lastCloudProgressRef.current[slug];
      const progressPromise =
        isSignedInReady && user && !loadedProgressSlugsRef.current.has(slug)
          ? loadSeriesProgressDoc(user.uid, slug).catch(() => undefined)
          : Promise.resolve(undefined);

      // Paginated bookmarks read ONLY for the active manga
      const bookmarksPromise =
        isSignedInReady && user && !loadedBookmarkSlugsRef.current.has(slug)
          ? loadSeriesBookmarksPage(user.uid, slug).catch(() => ({
              items: [] as MangaBookmark[],
              nextCursor: null as PageCursor,
              hasMore: false,
            }))
          : Promise.resolve(undefined);

      const [manifestData, scrapedData, cloudChPage, progressDoc, bookmarksPage] = await Promise.all([
        manifestPromise,
        scrapedPromise,
        cloudChaptersPromise,
        progressPromise,
        bookmarksPromise,
      ]);

      if (cancelled) return;

      const fallbackManifest: SeriesManifest = manifestData ? { ...manifestData, series_slug: slug } : {
        series_slug: slug,
        english_title: activeSeries.english_title,
        series_title: activeSeries.series_title,
        series_title_kana: activeSeries.series_title_kana,
        cover_image_url: activeSeries.cover_image_url,
        source_url: activeSeries.start_url,
        chapters: [],
      };

      const fileChapters = fromAccount
        ? (manifestData?.chapters ?? []).filter(readable)
        : [];
      updateList = (items) => {
        if (cancelled) return;
        const next = fromAccount
          ? { ...fallbackManifest, chapters: mergeChaptersLists([items, fileChapters]) }
          : fallbackManifest;
        setCachedManifest(slug, next, scrapedData, activeProfileId);
        setManifest(next);
        setCloudChapterList({ slug, items });
      };
      updateList(latestItems ?? cloudChPage.items);
      setCloudChaptersCursor(cloudChPage.nextCursor);
      setCloudChaptersHasMore(cloudChPage.hasMore);

      const inAccount = isSignedInReady ? lastCloudProgressRef.current[slug] : undefined;
      let resolvedCloudLastId = (inAccount ? placeFromAccount(activeProfileId, inAccount) : progressBySeries[slug])
        ?.lastChapterId;
      if (progressDoc !== undefined && isSignedInReady) {
        if (!user || auth.currentUser?.uid !== user.uid || hydratedProfileIdRef.current !== activeProfileId) return;
        loadedProgressSlugsRef.current.add(slug);
        if (observeCloudProgress(user.uid, activeProfileId, slug, progressDoc, progressAtRequest) && progressDoc) {
          // This device may have read on without a connection, or another device may have read further
          const here = loadSavedProgress(activeProfileId);
          const local = here?.seriesSlug === slug ? here : null;
          const place = placeFromAccount(activeProfileId, progressDoc);
          resolvedCloudLastId = place.lastChapterId;
          setCloudProgressMap((prev) => ({ ...prev, [slug]: place }));
          const samePlace = local?.chapterId === place.lastChapterId && local.panelId === place.panelId;
          if (!pendingBookmarkTargetRef.current && place === progressDoc && !samePlace) {
            if (!pendingChapterRestoreRef.current || pendingChapterRestoreRef.current === local?.chapterId) {
              pendingChapterRestoreRef.current = place.lastChapterId;
              if (place.panelId) {
                pendingBookmarkTargetRef.current = {
                  seriesSlug: slug,
                  chapterId: place.lastChapterId,
                  panelId: place.panelId,
                };
              } else {
                pendingScrollRestoreRef.current = place.scrollY;
              }
            }
          }
        }
      }

      if (bookmarksPage !== undefined && isSignedInReady) {
        loadedBookmarkSlugsRef.current.add(slug);
        setActiveBookmarksCursor(bookmarksPage.nextCursor);
        setActiveBookmarksHasMore(bookmarksPage.hasMore);
        setCloudBookmarks((prev) => mergePaginatedById(prev, bookmarksPage.items));
      }

      if (scrapedData && scrapedData.chapters.length > 0) {
        setScrapeJobs((prev) => ({ ...prev, [slug]: scrapedData }));
      }

      const merged = mergeChaptersLists([
        latestItems ?? cloudChPage.items,
        fromAccount ? fileChapters : fallbackManifest.chapters || [],
        scrapedData?.chapters ?? [],
        // Found while the answers above were on their way
        scrapeJobsRef.current[slug]?.chapters ?? [],
      ]);

      if (merged.length === 0) {
        setCurrentChapterId('');
        setChapterData(null);
        setLoading(false);
        return;
      }

      const restoredId = pendingChapterRestoreRef.current || resolvedCloudLastId;
      pendingChapterRestoreRef.current = null;

      if (restoredId && merged.some((c) => c.chapter_id === restoredId)) {
        setCurrentChapterId(restoredId);
      } else if (!currentChapterId || !merged.some((c) => c.chapter_id === currentChapterId)) {
        setCurrentChapterId(merged[0].chapter_id);
      }
    };

    void loadAllSources();

    return () => {
      cancelled = true;
      stopWatching?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeSeries?.series_slug, user?.uid, profileReady, activeProfileId]);

  const activeScrapeJob = activeSeries ? scrapeJobs[activeSeries.series_slug] : undefined;

  const allChapterSummaries = useMemo(() => {
    const customList: ChapterSummary[] = Object.values(customChapters).map((c) => ({
      chapter_id: c.chapter_id,
      chapter_number: c.chapter_number,
      title: c.title,
      title_kana: c.title_kana,
      panel_count: c.panels.length,
      data_url: '',
      source_uri: c.source_uri,
      has_spaced_kana: !c.is_live_scraped,
    }));

    const slug = activeSeries?.series_slug;
    return mergeChaptersLists([
      manifest && manifest.series_slug === slug ? manifest.chapters : [],
      cloudChapterList.slug === slug ? cloudChapterList.items : [],
      activeScrapeJob?.chapters ?? [],
      customList,
      offlineDownloads.filter(({ series }) => series.series_slug === slug).map(({ summary }) => summary),
    ]);
  }, [activeSeries?.series_slug, manifest, cloudChapterList, activeScrapeJob, customChapters, offlineDownloads]);

  /** Newest copy of a chapter held by the account, the community or the server; null when none is dated. */
  const loadLatestChapter = useCallback(
    async (series: SeriesEntry, summary: ChapterSummary): Promise<ChapterData | null> => {
      const { series_slug: slug, is_community: isCommunity } = series;
      const base = {
        chapter_id: summary.chapter_id,
        chapter_number: summary.chapter_number,
        title: summary.title,
        title_kana: summary.title_kana,
        source_uri: summary.source_uri,
      };
      const fromCloud = async (): Promise<ChapterData | null> => {
        if (!summary.has_panels_doc) return null;
        const stored = isCommunity
          ? await loadCommunityChapterPanels(slug, summary.chapter_id)
          : user
            ? await loadUserChapterPanels(user.uid, slug, summary.chapter_id)
            : null;
        return stored && { ...base, panels: stored.panels, updated_at: stored.updatedAt };
      };
      const fromServer = async (): Promise<ChapterData | null> => {
        if (STORE_BUILD && (!isAccountFile(summary.data_url) || summary.has_panels_doc)) return null;
        const url = chapterFetchUrl(slug, summary);
        if (!url) return null;
        const res = await fetchComicFile(url, summary.data_url, 'no-cache');
        return res.ok ? ((await res.json()) as ChapterData) : null;
      };
      const copies = await Promise.all([fromCloud().catch(() => null), fromServer().catch(() => null)]);
      const dated = copies.filter((c): c is ChapterData => Boolean(c?.updated_at && Array.isArray(c.panels) && c.panels.length));
      dated.sort((a, b) => (b.updated_at ?? 0) - (a.updated_at ?? 0));
      return dated[0] ? normalizeChapterData(dated[0]) : null;
    },
    [user]
  );

  // Shared coalesced chapter fetcher used by both active chapter loading and background next-chapter prefetch
  const fetchChapterAndCache = useCallback(
    async (slug: string, summary: ChapterSummary, profileId: string): Promise<ChapterData> => {
      const cacheKey = `${profileId}::${slug}::${summary.chapter_id}`;
      return coalesceInFlight(inFlightChapterFetches, cacheKey, async () => {
        const fetchUrl = chapterFetchUrl(slug, summary);
        if (!fetchUrl) {
          throw new Error('Chapter data URL is missing.');
        }

        const res = await fetchComicFile(fetchUrl, summary.data_url);
        if (!res.ok) throw new Error(`Failed to load ${summary.title} (${res.status})`);
        const data = imagesBeside(summary.data_url, (await res.json()) as ChapterData);
        const normalized = normalizeChapterData(data);
        setCachedChapter(slug, normalized, profileId);
        return normalized;
      });
    },
    []
  );

  // Fetch chapter panels on demand whenever currentChapterId changes
  // Checks Memory LRU -> IndexedDB -> Split Firestore doc -> Coalesced network fetch
  useEffect(() => {
    if (!currentChapterId) return;

    const slug = activeSeries?.series_slug || 'default';
    const showChapter = (chapter: ChapterData) => {
      const published = Boolean(activeSeries?.is_gallery || activeSeries?.is_community);
      setChapterData(restoreLocalWordBoundaryCorrections(window.localStorage, activeProfileId, slug, chapter, published));
      setChapterDataSlug(slug);
    };

    if (customChapters[currentChapterId]) {
      const normalized = normalizeChapterData(customChapters[currentChapterId]);
      showChapter(normalized);
      setLoading(false);
      setError(null);
      return;
    }

    const summary = allChapterSummaries.find((c) => c.chapter_id === currentChapterId);
    if (!summary) return;

    const useSavedCopy = !isOnline && offlineDownloads.some(({ series, summary: saved }) =>
      series.series_slug === slug && saved.chapter_id === summary.chapter_id);

    // 1. If chapter already has inline panels in memory, render immediately
    if (!useSavedCopy && summary.panels && summary.panels.length > 0) {
      const normalized = normalizeChapterData({
        chapter_id: summary.chapter_id,
        chapter_number: summary.chapter_number,
        title: summary.title,
        title_kana: summary.title_kana,
        source_uri: summary.source_uri,
        panels: summary.panels,
      });
      setCachedChapter(slug, normalized, activeProfileId);
      showChapter(normalized);
      setLoading(false);
      setError(null);
      return;
    }

    // 2. Synchronous in-memory chapter LRU cache hit (0ms — zero spinner!)
    const syncCached = getCachedChapterSync(slug, summary.chapter_id, activeProfileId);
    if (!useSavedCopy && syncCached && (!summary.has_spaced_kana || !syncCached.is_live_scraped)) {
      showChapter(syncCached);
      setLoading(false);
      setError(null);
      if (pendingBookmarkTargetRef.current) {
        pendingScrollRestoreRef.current = null;
      } else if (pendingScrollRestoreRef.current !== null) {
        const targetY = pendingScrollRestoreRef.current;
        pendingScrollRestoreRef.current = null;
        window.requestAnimationFrame(() => {
          window.scrollTo({ top: targetY, behavior: 'auto' });
        });
      }
      return;
    }

    let cancelled = false;
    setError(null);

    const applyLoadedChapter = (normalized: ChapterData) => {
      showChapter(normalized);
      setLoading(false);
      if (librarySeries.length > 0 && activeSeries) {
        saveBootSnapshot(
          {
            library: {
              default_series: librarySeries[0]?.series_slug || activeSeries.series_slug,
              series: librarySeries,
            },
            activeSeriesSlug: activeSeries.series_slug,
            manifest: manifest?.series_slug === activeSeries.series_slug ? manifest : null,
            scrapeStatus: activeScrapeJob ?? null,
            chapter: normalized,
          },
          activeProfileId
        );
      }
      if (pendingBookmarkTargetRef.current) {
        pendingScrollRestoreRef.current = null;
      } else if (pendingScrollRestoreRef.current !== null) {
        const targetY = pendingScrollRestoreRef.current;
        pendingScrollRestoreRef.current = null;
        window.requestAnimationFrame(() => {
          window.scrollTo({ top: targetY, behavior: 'auto' });
        });
      }
    };

    const loadChapterContent = async () => {
      if (useSavedCopy) {
        const offline = await getOfflineChapter(activeProfileId, slug, summary.chapter_id).catch(() => null);
        if (cancelled) return;
        if (offline) {
          applyLoadedChapter(normalizeChapterData(offline));
          return;
        }
      }

      // 3. Persistent IndexedDB chapter cache hit (survives reloads & restarts, 0 network calls!)
      const idbCached = await getCachedChapter(slug, summary.chapter_id, activeProfileId);
      if (cancelled) return;
      if (idbCached && (!summary.has_spaced_kana || !idbCached.is_live_scraped)) {
        applyLoadedChapter(normalizeChapterData(idbCached));
        return;
      }

      // Only show loading state when we genuinely have to hit the network/Firestore
      setLoading(true);

      // The phone app reads the account's chapters only from the account; this runs again when it is there
      if (STORE_BUILD && summary.has_panels_doc && !(user && profileReady)) return;

      // 4. On-demand single-doc read from split `/chapterPanels/{chapterId}` (community or private)
      if (summary.has_panels_doc && activeSeries && (activeSeries.is_community || (user && profileReady))) {
        const cacheKey = `${activeSeries.series_slug}::${summary.chapter_id}`;
        const stored =
          cloudChapterPanelsCacheRef.current.get(cacheKey) ??
          (activeSeries.is_community
            ? await loadCommunityChapterPanels(activeSeries.series_slug, summary.chapter_id).catch(
                () => null
              )
            : user
            ? await loadUserChapterPanels(user.uid, activeSeries.series_slug, summary.chapter_id).catch(
                () => null
              )
            : null);
        if (cancelled) return;
        if (stored && stored.panels.length > 0) {
          cloudChapterPanelsCacheRef.current.set(cacheKey, stored);
          const normalized = normalizeChapterData({
            chapter_id: summary.chapter_id,
            chapter_number: summary.chapter_number,
            title: summary.title,
            title_kana: summary.title_kana,
            source_uri: summary.source_uri,
            updated_at: stored.updatedAt,
            panels: stored.panels,
          });
          setCachedChapter(slug, normalized, activeProfileId);
          applyLoadedChapter(normalized);
          return;
        }
      }

      // 5. Coalesced network fetch + cache persistence
      try {
        const normalized = await fetchChapterAndCache(slug, summary, activeProfileId);
        if (cancelled) return;
        applyLoadedChapter(normalized);
      } catch (err) {
        const offline = await getOfflineChapter(activeProfileId, slug, summary.chapter_id).catch(() => null);
        if (cancelled) return;
        if (offline) {
          applyLoadedChapter(normalizeChapterData(offline));
          return;
        }
        reportError('comic', err, { action: 'open a chapter' });
        setError(err instanceof Error ? err.message : t('Unable to load chapter panels.'));
        setLoading(false);
      }
    };

    void loadChapterContent();

    return () => {
      cancelled = true;
    };
  }, [
    currentChapterId,
    allChapterSummaries,
    customChapters,
    user,
    profileReady,
    activeProfileId,
    activeSeries,
    fetchChapterAndCache,
    isOnline,
    offlineDownloads,
    librarySeries,
    manifest,
    activeScrapeJob,
  ]);

  // Cached chapters open at once; this then replaces them if another device or the server has a newer copy.
  const chapterDataRef = useRef(chapterData);
  chapterDataRef.current = chapterData;
  const chapterSyncedAtRef = useRef(new Map<string, number>());
  const openChapterId = chapterData?.chapter_id;
  useEffect(() => {
    if (!activeSeries || !openChapterId || openChapterId !== currentChapterId || (user && !profileReady)) return;
    const slug = activeSeries.series_slug;
    const summary = allChapterSummaries.find((c) => c.chapter_id === openChapterId);
    if (!summary || (!summary.has_panels_doc && !chapterFetchUrl(slug, summary))) return;

    let cancelled = false;
    const sync = async () => {
      const key = `${activeProfileId}::${slug}::${openChapterId}::${Boolean(summary.has_panels_doc)}`;
      const last = chapterSyncedAtRef.current.get(key) ?? 0;
      if (document.hidden || !navigator.onLine || Date.now() - last < CHAPTER_SYNC_INTERVAL_MS) return;
      chapterSyncedAtRef.current.set(key, Date.now());
      const remote = await loadLatestChapter(activeSeries, summary);
      const published = Boolean(activeSeries.is_gallery || activeSeries.is_community);
      const latest = remote && restoreLocalWordBoundaryCorrections(window.localStorage, activeProfileId, slug, remote, published);
      const open = chapterDataRef.current;
      if (cancelled) {
        // The answer was not used, so the next run must ask again.
        chapterSyncedAtRef.current.delete(key);
        return;
      }
      if (!latest || open?.chapter_id !== openChapterId || !isNewerChapter(latest, open)) return;
      setChapterData(latest);
      setCachedChapter(slug, latest, activeProfileId);
      cloudChapterPanelsCacheRef.current.set(`${slug}::${openChapterId}`, { panels: latest.panels, updatedAt: latest.updated_at ?? 0 });
      setCustomChaptersBySeries((prev) =>
        prev[slug]?.[openChapterId] ? { ...prev, [slug]: { ...prev[slug], [openChapterId]: latest } } : prev
      );
    };
    void sync();
    const onReturn = () => void sync();
    document.addEventListener('visibilitychange', onReturn);
    window.addEventListener('online', onReturn);
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onReturn);
      window.removeEventListener('online', onReturn);
    };
  }, [activeSeries, activeProfileId, allChapterSummaries, currentChapterId, loadLatestChapter, openChapterId, profileReady, user]);

  // Prefetch the next chapter and its first two panel images while the reader is idle.
  useEffect(() => {
    if (!chapterData || !activeSeries) return;
    const slug = activeSeries.series_slug;

    let cancelled = false;

    const runIdleTasks = () => {
      if (cancelled) return;

      const { next } = getAdjacentChapters(allChapterSummaries, chapterData.chapter_id);
      if (next && !customChapters[next.chapter_id]) {
        const existingSync = getCachedChapterSync(slug, next.chapter_id, activeProfileId);
        if (existingSync) {
          prefetchChapterImages(existingSync, 2);
        } else {
          void getCachedChapter(slug, next.chapter_id, activeProfileId).then((idbHit) => {
            if (cancelled) return;
            if (idbHit) {
              prefetchChapterImages(idbHit, 2);
              return;
            }
            if (next.data_url || next.source_uri) {
              void fetchChapterAndCache(slug, next, activeProfileId)
                .then((prefetched) => {
                  if (!cancelled) prefetchChapterImages(prefetched, 2);
                })
                .catch(() => {});
            }
          });
        }
      }
    };

    const ric = (window as unknown as { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number })
      .requestIdleCallback;
    const cancelRic = (window as unknown as { cancelIdleCallback?: (id: number) => void })
      .cancelIdleCallback;

    if (ric) {
      const handle = ric(runIdleTasks, { timeout: 1500 });
      return () => {
        cancelled = true;
        cancelRic?.(handle);
      };
    }

    const timer = window.setTimeout(runIdleTasks, 600);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [chapterData, activeSeries, allChapterSummaries, customChapters, fetchChapterAndCache, activeProfileId]);

  // Leaving the page must not lose the place that is waiting to be saved to the account
  useEffect(() => {
    const flush = () => progressQueue.current.flush();
    const onVisibility = () => { if (document.hidden) flush(); };
    if (activeView !== 'reader') flush();
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('online', flush);
    window.addEventListener('pagehide', flush);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('online', flush);
      window.removeEventListener('pagehide', flush);
    };
  }, [activeView, activeSeriesSlug]);

  // Persist reading progress per profile & debounce sync to Firestore (>= 3s, skipping no-ops & small jitter)
  const persistProgressRecord = useCallback(
    (seriesSlug: string, nextRecord: SeriesProgressRecord, syncCloudImmediately = false) => {
      const storage = progressStorage();
      const uid = auth.currentUser?.uid;
      const confirmed = user && uid === user.uid && normalizeProfileId(uid) === activeProfileId;
      // The native reader can open the last account's downloaded comic while auth starts offline.
      const cachedAccount = STORE_BUILD && !authReady && !user && activeProfileId !== GUEST_PROFILE_ID &&
        getLastActiveProfileId(storage) === activeProfileId && (!uid || normalizeProfileId(uid) === activeProfileId);
      const guest = !user && !uid && activeProfileId === GUEST_PROFILE_ID;
      if (hydratedProfileIdRef.current !== activeProfileId || (!confirmed && !cachedAccount && !guest)) return;
      const now = Date.now();
      const place = { ...nextRecord, updatedAt: now };
      const priorLocal = localProgressRef.current[seriesSlug];
      const changed = shouldSyncProgressToCloud(priorLocal, place, true);
      if (priorLocal && !initialProgressAnchorRef.current.has(seriesSlug)) {
        initialProgressAnchorRef.current.set(seriesSlug, priorLocal);
      }
      if (changed) locallyEditedProgressSlugsRef.current.add(seriesSlug);
      setLocalProgressMap((prev) => ({ ...prev, [seriesSlug]: place }));
      writeScopedStorage(
        storage,
        PROGRESS_STORAGE_KEY,
        activeProfileId,
        JSON.stringify({
          seriesSlug,
          chapterId: nextRecord.lastChapterId,
          scrollY: nextRecord.scrollY,
          panelId: nextRecord.panelId,
          panelNumber: nextRecord.panelNumber,
          readChapters: nextRecord.readChapters,
          updatedAt: now,
        })
      );

      if ((confirmed || cachedAccount) && changed && /^[a-z0-9-]{2,80}$/.test(seriesSlug)) {
        const anchor = pendingReadingPlaces(storage, activeProfileId).get(seriesSlug)?.record ??
          lastCloudProgressRef.current[seriesSlug] ?? initialProgressAnchorRef.current.get(seriesSlug);
        if (!shouldSyncProgressToCloud(anchor, place, syncCloudImmediately)) return;
        queueReadingPlace(storage, activeProfileId, place);
        if (confirmed && profileReady) {
          setCloudProgressMap((prev) => ({ ...prev, [seriesSlug]: place }));
          queuePendingReadingPlace(user.uid, activeProfileId, seriesSlug, syncCloudImmediately);
        }
      }
    },
    [user, authReady, profileReady, activeProfileId, queuePendingReadingPlace]
  );

  // Track scroll position for reading progress
  useEffect(() => {
    // Panel Lab reports its own panel
    if (activeView !== 'reader' || effectiveViewMode !== 'stream') return;
    if (!activeSeries || !currentChapterId || !chapterData) return;

    const slug = activeSeries.series_slug;
    // While another comic or chapter opens, the old one is still on screen. Its place is not the new one's.
    if (chapterDataSlug !== slug || chapterData.chapter_id !== currentChapterId) return;
    let timer: number | null = null;
    const onScroll = () => {
      if (timer !== null) return;
      timer = window.setTimeout(() => {
        timer = null;
        const currentRead = progressBySeries[slug]?.readChapters ?? [];
        const visibleId = visibleStreamPanelId();
        const current = visibleId ? chapterData.panels.find((panel) => panel.panel_id === visibleId) : undefined;
        if (current) {
          setShownPanel((cur) =>
            cur?.chapterId === chapterData.chapter_id && cur.panelId === current.panel_id
              ? cur
              : { chapterId: chapterData.chapter_id, panelId: current.panel_id }
          );
        }
        persistProgressRecord(
          slug,
          {
            seriesSlug: slug,
            lastChapterId: currentChapterId,
            scrollY: Math.round(window.scrollY),
            readChapters: currentRead,
            panelId: current?.panel_id,
            panelNumber: chapterPanelNumber(chapterData.panels, current?.panel_id),
          },
          false
        );
      }, 400);
    };

    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      if (timer !== null) window.clearTimeout(timer);
    };
  }, [activeView, effectiveViewMode, activeSeries, currentChapterId, chapterData, chapterDataSlug, progressBySeries, persistProgressRecord]);

  /** Automatic bookmark while reading in Panel Lab. */
  const handlePanelShown = useCallback(
    (panel: PanelData, panelNumber: number) => {
      if (chapterData) setShownPanel({ chapterId: chapterData.chapter_id, panelId: panel.panel_id });
      if (!activeSeries || !chapterData || chapterDataSlug !== activeSeries.series_slug) return;
      const slug = activeSeries.series_slug;
      const saved = progressBySeries[slug];
      persistProgressRecord(slug, {
        seriesSlug: slug,
        lastChapterId: chapterData.chapter_id,
        scrollY: saved?.lastChapterId === chapterData.chapter_id ? saved.scrollY : 0,
        readChapters: saved?.readChapters ?? [],
        panelId: panel.panel_id,
        panelNumber,
      });
    },
    [activeSeries, chapterData, chapterDataSlug, progressBySeries, persistProgressRecord]
  );

  // Pagination handlers ("Load More" buttons)
  const handleLoadMoreIsland = useCallback(async () => {
    if (!user || !profileReady || !cloudIslandCursor || loadingMoreCloudIsland) return;
    setLoadingMoreCloudIsland(true);
    try {
      const page = await loadUserIslandPage(user.uid, {
        kind: islandFilter,
        cursor: cloudIslandCursor,
      });
      setCloudIslandItems((prev) => mergePaginatedById(prev, page.items));
      setCloudIslandCursor(page.nextCursor);
      setCloudIslandHasMore(page.hasMore);
      setKnownCloudSavedIds((prev) => {
        const next = new Set(prev);
        for (const it of page.items) next.add(it.id);
        return next;
      });
    } catch {
      // Handled by handleFirestoreError
    } finally {
      setLoadingMoreCloudIsland(false);
    }
  }, [user, profileReady, cloudIslandCursor, loadingMoreCloudIsland, islandFilter]);

  const handleLoadMoreCloudSeries = useCallback(async () => {
    if (!user || !profileReady || !cloudSeriesCursor || loadingMoreCloudSeries) return;
    setLoadingMoreCloudSeries(true);
    try {
      const page = await loadUserSeriesPage(user.uid, { cursor: cloudSeriesCursor });
      setCloudSeries((prev) => {
        const seen = new Set(prev.map((s) => s.series_slug));
        const next = [...prev];
        for (const s of page.items) {
          if (!seen.has(s.series_slug)) {
            seen.add(s.series_slug);
            next.push(s);
          }
        }
        return next;
      });
      setCloudSeriesCursor(page.nextCursor);
      setCloudSeriesHasMore(page.hasMore);
    } catch {
      // Handled by handleFirestoreError
    } finally {
      setLoadingMoreCloudSeries(false);
    }
  }, [user, profileReady, cloudSeriesCursor, loadingMoreCloudSeries]);

  const handleLoadMoreCommunitySeries = useCallback(async () => {
    if (!communitySeriesCursor || loadingMoreCommunitySeries) return;
    setLoadingMoreCommunitySeries(true);
    try {
      const page = await loadCommunitySeriesPage({ cursor: communitySeriesCursor });
      setCommunitySeries((prev) => {
        const seen = new Set(prev.map((s) => s.series_slug));
        const next = [...prev];
        for (const s of page.items) {
          if (!seen.has(s.series_slug)) {
            seen.add(s.series_slug);
            next.push(s);
          }
        }
        return next;
      });
      setCommunitySeriesCursor(page.nextCursor);
      setCommunitySeriesHasMore(page.hasMore);
    } catch {
      // Handled by handleFirestoreError
    } finally {
      setLoadingMoreCommunitySeries(false);
    }
  }, [communitySeriesCursor, loadingMoreCommunitySeries]);

  const handleLoadMoreCloudChapters = useCallback(async () => {
    if (!activeSeries?.is_community || !cloudChaptersCursor || loadingMoreCloudChapters) return;
    setLoadingMoreCloudChapters(true);
    try {
      const page = await loadCommunitySeriesChaptersPage(activeSeries.series_slug, {
        cursor: cloudChaptersCursor,
      });
      setCloudChapterList((prev) =>
        prev.slug === activeSeries.series_slug
          ? { ...prev, items: mergeChaptersLists([prev.items, page.items]) }
          : prev
      );
      setCloudChaptersCursor(page.nextCursor);
      setCloudChaptersHasMore(page.hasMore);
    } catch {
      // Handled by handleFirestoreError
    } finally {
      setLoadingMoreCloudChapters(false);
    }
  }, [activeSeries, cloudChaptersCursor, loadingMoreCloudChapters]);

  const handleLoadMoreBookmarks = useCallback(async () => {
    if (!user || !profileReady || !activeSeries || !activeBookmarksCursor || loadingMoreBookmarks) return;
    setLoadingMoreBookmarks(true);
    try {
      const page = await loadSeriesBookmarksPage(user.uid, activeSeries.series_slug, {
        cursor: activeBookmarksCursor,
      });
      setCloudBookmarks((prev) => mergePaginatedById(prev, page.items));
      setActiveBookmarksCursor(page.nextCursor);
      setActiveBookmarksHasMore(page.hasMore);
    } catch {
      // Handled by handleFirestoreError
    } finally {
      setLoadingMoreBookmarks(false);
    }
  }, [user, profileReady, activeSeries, activeBookmarksCursor, loadingMoreBookmarks]);

  const handleLoadMoreReports = useCallback(async () => {
    if (!isAdmin || !user || !profileReady || !openReportsCursor || loadingMoreReports) return;
    setLoadingMoreReports(true);
    try {
      const page = await loadOpenCommunityReportsPage({ cursor: openReportsCursor });
      setOpenReports((prev) => {
        const seen = new Set(prev.map((r) => r.reportId));
        const next = [...prev];
        for (const r of page.items) {
          if (!seen.has(r.reportId)) {
            seen.add(r.reportId);
            next.push(r);
          }
        }
        return next;
      });
      setOpenReportsCursor(page.nextCursor);
      setOpenReportsHasMore(page.hasMore);
    } catch {
      // Handled by handleFirestoreError
    } finally {
      setLoadingMoreReports(false);
    }
  }, [isAdmin, user, profileReady, openReportsCursor, loadingMoreReports]);

  const { prev: prevChapter, next: nextChapter } = useMemo(
    () => getAdjacentChapters(allChapterSummaries, currentChapterId),
    [allChapterSummaries, currentChapterId]
  );

  const handleToggleChapterRead = useCallback(
    (chapterId: string) => {
      if (!activeSeries) return;
      const slug = activeSeries.series_slug;
      const existing = progressBySeries[slug];
      const nextRead = toggleChapterRead(existing?.readChapters ?? [], chapterId);
      persistProgressRecord(
        slug,
        {
          ...existing,
          seriesSlug: slug,
          lastChapterId: existing?.lastChapterId || currentChapterId || chapterId,
          scrollY: existing?.scrollY ?? 0,
          readChapters: nextRead,
        },
        true
      );
    },
    [activeSeries, progressBySeries, currentChapterId, persistProgressRecord]
  );

  const handleMarkChapterRead = useCallback(
    (chapterId: string) => {
      if (!activeSeries || !chapterId) return;
      const slug = activeSeries.series_slug;
      const existing = progressBySeries[slug];
      const nextRead = markChapterRead(existing?.readChapters ?? [], chapterId);
      persistProgressRecord(
        slug,
        {
          seriesSlug: slug,
          lastChapterId: chapterId,
          scrollY: 0,
          readChapters: nextRead,
        },
        true
      );
    },
    [activeSeries, progressBySeries, persistProgressRecord]
  );

  const chapterLanguages = useMemo(
    () => [...new Set(chapterData?.panels.flatMap((panel) => panel.dialogues).map(lineLanguage))],
    [chapterData]
  );
  const comicLanguage =
    (chapterData && mainLanguage(chapterData.panels)) || (activeSeries && seriesLanguage(activeSeries)) || JAPANESE;
  const optionsLanguage = activeSeries ? comicLanguage : readerSettings.readerLanguage;
  const displayPreviewLine = useMemo(() => {
    if (chapterDataSlug !== activeSeries?.series_slug) return;
    for (const panel of chapterData?.panels ?? []) {
      const line = panel.dialogues.find((line) =>
        lineLanguage(line) === optionsLanguage && line.original_jp?.trim() && line.original_jp.length <= 160);
      if (line) return line;
    }
  }, [chapterData, chapterDataSlug, activeSeries?.series_slug, optionsLanguage]);

  // Which kinds and languages of comics are read. Each comic counts once after every start.
  const countedComicsRef = useRef(new Set<string>());
  useEffect(() => {
    const slug = activeSeries?.series_slug;
    if (activeView !== 'reader' || !chapterData || !slug || chapterDataSlug !== slug || countedComicsRef.current.has(slug)) return;
    countedComicsRef.current.add(slug);
    const kind = activeSeries.is_gallery ? 'free' : activeSeries.is_community ? 'shared' : activeSeries.source_type === 'scraped' ? 'link' : 'own';
    count('comic opened', { kind, comic_language: comicLanguage });
  }, [activeView, activeSeries, chapterData, chapterDataSlug, comicLanguage]);

  const countsUsage = useConsent()?.usage;
  useEffect(() => {
    if (countsUsage && authReady && (!user || profileReady)) countSettings(settings, Boolean(user));
  }, [countsUsage, authReady, user, profileReady]);

  const handleSpeak = useCallback(
    (params: {
      id: string;
      kana: string;
      originalJp?: string;
      /** Language of the text. Missing for Japanese. */
      lang?: string;
      kind: 'word' | 'sentence';
      syncTokens?: SyncTokenInput[];
      voiceOverride?: VoiceId;
      rateOverride?: number;
    }) => {
      if (speakingId === params.id || loadingSpeechId === params.id) {
        stopSpeech();
        setSpeakingId(null);
        setSpeakingWordIndex(null);
        setLoadingSpeechId(null);
        return;
      }

      const speechText = prepareSpeechText(params.kana, params.originalJp);
      if (!speechText) return;

      count('feature used', { feature: 'listen' });
      setActionNotice(null);
      setSpeakingId(null);
      setSpeakingWordIndex(null);
      setLoadingSpeechId(params.id);

      void playSpeech({
        id: params.id,
        text: speechText,
        language: params.lang ?? JAPANESE,
        voice: params.voiceOverride ?? settings.ttsVoice,
        rate: params.rateOverride ?? settings.ttsRate,
        kind: params.kind,
        syncTokens: params.syncTokens,
        onStart: () => {
          setLoadingSpeechId((cur) => (cur === params.id ? null : cur));
          setSpeakingId(params.id);
        },
        onWordIndexChange: (tokenIdx) => {
          setSpeakingWordIndex(tokenIdx);
        },
        onEnd: () => {
          setLoadingSpeechId((cur) => (cur === params.id ? null : cur));
          setSpeakingId((cur) => (cur === params.id ? null : cur));
          setSpeakingWordIndex(null);
        },
        onAuthRequired: (message) => {
          setLoadingSpeechId((cur) => (cur === params.id ? null : cur));
          setSpeakingId((cur) => (cur === params.id ? null : cur));
          setSpeakingWordIndex(null);
          setActionNotice({ message, requiresAuth: true });
        },
        onRateLimited: (message) => {
          setLoadingSpeechId((cur) => (cur === params.id ? null : cur));
          setSpeakingId((cur) => (cur === params.id ? null : cur));
          setSpeakingWordIndex(null);
          setActionNotice({ message, requiresAuth: false });
        },
        onError: (message) => {
          setLoadingSpeechId((cur) => (cur === params.id ? null : cur));
          setSpeakingId((cur) => (cur === params.id ? null : cur));
          setSpeakingWordIndex(null);
          setActionNotice({ message, requiresAuth: false });
        },
      });
    },
    [speakingId, loadingSpeechId, settings.ttsVoice, settings.ttsRate]
  );

  const handlePreviewVoice = useCallback(
    (voice: VoiceId, rate: number) => {
      // A test of another maker starts at once instead of stopping the one before it
      const makers = loadMakers();
      const pickKey = voicePickId(makers, comicLanguage);
      // The voice is tried in the language of the open comic
      const line = comicLanguage === JAPANESE ? undefined : chapterData?.panels.flatMap((p) => p.dialogues).find((d) => lineLanguage(d) === comicLanguage);
      const sample = line
        ? { kana: line.spaced_kana, originalJp: line.original_jp, lang: comicLanguage }
        : { kana: 'こんにちは！ いっしょ に まんが を よみましょう。', originalJp: 'こんにちは！一緒に漫画を読みましょう。' };
      handleSpeak({
        id: `preview-${pickKey}-${makers.voice}-${makers.picks[pickKey]?.id}-${voice}`,
        ...sample,
        kind: 'sentence',
        voiceOverride: voice,
        rateOverride: rate,
      });
    },
    [handleSpeak, chapterData, comicLanguage]
  );

  const scrollStreamToPanelId = useCallback((panelId: string, behavior: ScrollBehavior = 'smooth') => {
    const escaped =
      typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
        ? CSS.escape(panelId)
        : panelId.replace(/"/g, '\\"');
    const targetEl = document.querySelector<HTMLElement>(`article[data-panel-id="${escaped}"]`);
    if (targetEl) {
      targetEl.scrollIntoView({ behavior, block: 'start' });
    }
    setHighlightedPanelId(panelId);
    if (highlightTimerRef.current !== null) {
      window.clearTimeout(highlightTimerRef.current);
    }
    highlightTimerRef.current = window.setTimeout(() => {
      setHighlightedPanelId((cur) => (cur === panelId ? null : cur));
      setHighlightedDialogue((cur) => (cur?.panelId === panelId ? null : cur));
      highlightTimerRef.current = null;
    }, 2400);
  }, []);

  /** Keeps a panel at the top while its pictures finish loading and the page grows. */
  const streamScrollCancelRef = useRef<(() => void) | null>(null);
  const scrollStreamToPanelWhenReady = useCallback((panelId: string) => {
    streamScrollCancelRef.current?.();
    const escaped =
      typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
        ? CSS.escape(panelId)
        : panelId.replace(/"/g, '\\"');
    let frames = 0;
    let stable = 0;
    let lastHeight = -1;
    let raf = 0;
    let timer = 0;
    const stop = () => {
      if (raf) window.cancelAnimationFrame(raf);
      window.clearTimeout(timer);
      window.removeEventListener('wheel', stop);
      window.removeEventListener('touchstart', stop);
      window.removeEventListener('keydown', stop);
      streamScrollCancelRef.current = null;
    };
    const tick = () => {
      const targetEl = document.querySelector<HTMLElement>(`article[data-panel-id="${escaped}"]`);
      const height = document.documentElement.scrollHeight;
      if (targetEl) {
        targetEl.scrollIntoView({ behavior: 'instant', block: 'start' });
        const margin = parseFloat(window.getComputedStyle(targetEl).scrollMarginTop) || 0;
        const aligned = Math.abs(targetEl.getBoundingClientRect().top - margin) <= 2;
        if (aligned && height === lastHeight) stable += 1;
        else stable = 0;
      } else {
        stable = 0;
      }
      lastHeight = height;
      frames += 1;
      if (stable >= 8 || frames > 180) {
        stop();
        return;
      }
      raf = window.requestAnimationFrame(tick);
    };
    window.addEventListener('wheel', stop, { passive: true });
    window.addEventListener('touchstart', stop, { passive: true });
    window.addEventListener('keydown', stop);
    raf = window.requestAnimationFrame(tick);
    timer = window.setTimeout(stop, 2500);
    streamScrollCancelRef.current = stop;
  }, []);

  const scrollToPanelId = useCallback(
    (panelId: string, behavior: ScrollBehavior = 'smooth', bubbleIndex?: number) => {
      if (chapterData) setShownPanel({ chapterId: chapterData.chapter_id, panelId });
      if (comicViewMode === 'panel-lab') {
        setLabJump(typeof bubbleIndex === 'number' ? { panelId, bubbleIndex } : { panelId });
        return;
      }
      if (comicViewMode === 'whole-page') {
        const direction = chapterData ? chapterData.panel_order ?? settings.panelOrder : settings.panelOrder;
        const pageAvailable = chapterData
          ? wholePageAt(chapterData.panels, pageIndexOfPanel(chapterData.panels, panelId, direction), direction) !== null
          : false;
        if (pageAvailable) return;
        // A page without an uncut image shows the scrolling panels, so wait for them to mount.
        setComicViewMode('stream');
        scrollStreamToPanelWhenReady(panelId);
        return;
      }
      scrollStreamToPanelId(panelId, behavior);
    },
    [comicViewMode, chapterData, scrollStreamToPanelId, scrollStreamToPanelWhenReady, settings.panelOrder]
  );

  /** The panel whose place the scrolling view shows now. */
  const streamPanelIdInView = useCallback((): string | undefined => {
    if (!chapterData) return undefined;
    const panelId = visibleStreamPanelId();
    return panelId && chapterData.panels.some((panel) => panel.panel_id === panelId) ? panelId : undefined;
  }, [chapterData]);

  useEffect(() => {
    if (activeView !== 'reader' || loading || !chapterData) return;
    if (comicViewMode !== 'whole-page' || wholePageStart?.available) return;
    // Opening a place on a page without an uncut image shows the scrolling panels and follows the place.
    setComicViewMode('stream');
    if (wholePageStart?.panelId) scrollStreamToPanelWhenReady(wholePageStart.panelId);
  }, [activeView, loading, chapterData, comicViewMode, wholePageStart, scrollStreamToPanelWhenReady]);
  /** A page without an uncut image has no whole page view, so the panel view shows its first panel. */
  const leaveWholePage = useCallback(
    (panel: PanelData, panelNumber: number) => {
      handlePanelShown(panel, panelNumber);
      setComicViewMode('stream');
      scrollStreamToPanelWhenReady(panel.panel_id);
    },
    [handlePanelShown, scrollStreamToPanelWhenReady]
  );

  // Automatically jump to a pending bookmark panel once the target series + chapter finishes rendering
  useEffect(() => {
    const pending = pendingBookmarkTargetRef.current;
    if (!pending || activeView !== 'reader' || loading || !chapterData || !activeSeries) return;
    if (pending.seriesSlug !== activeSeries.series_slug || chapterDataSlug !== pending.seriesSlug || pending.chapterId !== chapterData.chapter_id) {
      return;
    }
    pendingBookmarkTargetRef.current = null;
    pendingScrollRestoreRef.current = null;
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        // Avoid saving an intermediate panel while restoring a long scroll.
        scrollToPanelId(pending.panelId, 'instant', pending.bubbleIndex);
      });
    });
  }, [activeView, loading, chapterData, chapterDataSlug, activeSeries, scrollToPanelId]);

  useEffect(() => {
    return () => {
      stopSpeech();
      streamScrollCancelRef.current?.();
      if (highlightTimerRef.current !== null) {
        window.clearTimeout(highlightTimerRef.current);
      }
    };
  }, []);

  const handleSelectSeries = useCallback((slug: string) => {
    stopSpeech();
    setSpeakingId(null);
    setLoadingSpeechId(null);
    pendingScrollRestoreRef.current = null;
    pendingChapterRestoreRef.current = null;
    // Panel Lab restores savedPanelId itself. The stream also needs to scroll
    // when reopening an already loaded comic from My comics.
    const place = progressBySeries[slug];
    pendingBookmarkTargetRef.current = comicViewMode === 'stream' && place?.lastChapterId && place.panelId
      ? { seriesSlug: slug, chapterId: place.lastChapterId, panelId: place.panelId }
      : null;
    setActiveView('reader');
    setActiveSeriesSlug(slug);
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [progressBySeries, comicViewMode]);

  const handleSelectChapter = useCallback(
    (chapterId: string, markPreviousId?: string) => {
      stopSpeech();
      setSpeakingId(null);
      setLoadingSpeechId(null);
      pendingScrollRestoreRef.current = null;
      pendingBookmarkTargetRef.current = null;
      setActiveView('reader');
      setCurrentChapterId(chapterId);
      window.scrollTo({ top: 0, behavior: 'auto' });
      if (activeSeries) {
        const slug = activeSeries.series_slug;
        const existingRead = progressBySeries[slug]?.readChapters ?? [];
        const nextRead = markPreviousId
          ? markChapterRead(existingRead, markPreviousId)
          : existingRead;
        persistProgressRecord(
          slug,
          {
            seriesSlug: slug,
            lastChapterId: chapterId,
            scrollY: 0,
            readChapters: nextRead,
          },
          true
        );
      }
    },
    [activeSeries, progressBySeries, persistProgressRecord]
  );

  const handleTogglePanelBookmark = useCallback(
    (panel: PanelData, panelNumber: number) => {
      if (!activeSeries || !chapterData) return;
      const slug = activeSeries.series_slug;
      const id = makeBookmarkId(slug, chapterData.chapter_id, panel.panel_id);
      const alreadyBookmarked = bookmarks.some((bm) => bm.id === id);

      if (alreadyBookmarked) {
        if (user && profileReady) {
          setCloudBookmarks((prev) => removeBookmark(prev, id));
          void deleteCloudBookmark(user.uid, id).catch(() => {});
        }
        setLocalBookmarks((prev) => removeBookmark(prev, id));
        return;
      }

      const firstLine = panel.dialogues[0];
      const snippet = firstLine
        ? (!settings.showOriginalJp ? firstLine.spaced_kana : firstLine.original_jp).slice(0, 120)
        : '';

      const nextRecord = {
        seriesSlug: slug,
        seriesTitle: activeSeries.english_title || activeSeries.series_title,
        chapterId: chapterData.chapter_id,
        chapterNumber: chapterData.chapter_number,
        chapterTitle:
          !settings.showOriginalJp && chapterData.title_kana
            ? chapterData.title_kana
            : chapterData.title,
        panelId: panel.panel_id,
        panelNumber,
        pageNumber: panel.page_number ?? panelNumber,
        snippet,
      };

      if (user && profileReady) {
        const savedAt = Date.now();
        setCloudBookmarks((prev) => upsertBookmark(prev, { ...nextRecord, savedAt }));
        void upsertCloudBookmark(user.uid, { ...nextRecord, id, savedAt }).catch(() => {});
        return;
      }

      setLocalBookmarks((prev) => upsertBookmark(prev, nextRecord));
    },
    [activeSeries, chapterData, bookmarks, user, profileReady, settings.showOriginalJp]
  );

  const handleDeleteBookmark = useCallback(
    (id: string) => {
      if (user && profileReady) {
        setCloudBookmarks((prev) => removeBookmark(prev, id));
        void deleteCloudBookmark(user.uid, id).catch(() => {});
      }
      setLocalBookmarks((prev) => removeBookmark(prev, id));
    },
    [user, profileReady]
  );

  const handleJumpToBookmark = useCallback(
    (bookmark: Pick<MangaBookmark, 'seriesSlug' | 'chapterId' | 'panelId'> & { bubbleIndex?: number }) => {
      stopSpeech();
      setSpeakingId(null);
      setLoadingSpeechId(null);
      pendingScrollRestoreRef.current = null;
      const alreadyInReader = activeView === 'reader';
      setActiveView('reader');

      if (activeSeries?.series_slug === bookmark.seriesSlug) {
        if (
          alreadyInReader &&
          currentChapterId === bookmark.chapterId &&
          chapterData?.chapter_id === bookmark.chapterId
        ) {
          pendingBookmarkTargetRef.current = null;
          window.requestAnimationFrame(() => {
            scrollToPanelId(bookmark.panelId, 'smooth', bookmark.bubbleIndex);
          });
        } else {
          pendingBookmarkTargetRef.current = {
            seriesSlug: bookmark.seriesSlug,
            chapterId: bookmark.chapterId,
            panelId: bookmark.panelId,
            ...(typeof bookmark.bubbleIndex === 'number' ? { bubbleIndex: bookmark.bubbleIndex } : {}),
          };
          if (currentChapterId !== bookmark.chapterId) {
            setCurrentChapterId(bookmark.chapterId);
          }
        }
        return;
      }

      pendingChapterRestoreRef.current = bookmark.chapterId;
      pendingBookmarkTargetRef.current = {
        seriesSlug: bookmark.seriesSlug,
        chapterId: bookmark.chapterId,
        panelId: bookmark.panelId,
        ...(typeof bookmark.bubbleIndex === 'number' ? { bubbleIndex: bookmark.bubbleIndex } : {}),
      };
      setActiveSeriesSlug(bookmark.seriesSlug);
    },
    [activeView, activeSeries, currentChapterId, chapterData, scrollToPanelId]
  );

  // Live Node.js Backend Auto-Scrape (Episode 1 -> Latest) + Cloud Publish
  const handleAutoScrapeSeries = useCallback(
    async (series: SeriesEntry) => {
      const slug = series.series_slug;
      try {
        const authHeaders = await getFirebaseAuthHeaders();
        const res = await fetch(resolveApiUrl('/api/series/auto-scrape'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...authHeaders },
          body: JSON.stringify({
            seriesSlug: slug,
            englishTitle: series.english_title,
            startUrl: series.start_url,
            maxChapters: 1000,
          }),
        });
        const initial = (await res.json()) as ScrapeJobStatus & { error?: string };
        if (!res.ok) {
          const errMsg = initial.error || msg('Could not look for chapters.');
          if (res.status === 401 || res.status === 429) {
            setActionNotice({ message: errMsg, requiresAuth: res.status === 401 });
          }
          setScrapeJobs((prev) => ({
            ...prev,
            [slug]: {
              seriesSlug: slug,
              status: 'error',
              discoveredCount: 0,
              maxChapters: 350,
              error: errMsg,
              chapters: [],
            },
          }));
          return;
        }

        setScrapeJobs((prev) => ({ ...prev, [slug]: initial }));

        if (pollTimersRef.current[slug]) {
          window.clearInterval(pollTimersRef.current[slug]);
        }

        let failures = 0;
        const poll = async () => {
          try {
            const statusRes = await fetch(
              resolveApiUrl(`/api/series/scrape-status/${encodeURIComponent(slug)}`),
              { cache: 'no-store', headers: await getFirebaseAuthHeaders() }
            );
            if (!statusRes.ok) throw new Error(`No answer (${statusRes.status})`);
            failures = 0;
            const statusData = (await statusRes.json()) as ScrapeJobStatus;
            setScrapeJobs((prev) => ({ ...prev, [slug]: statusData }));

            if (statusData.status !== 'running') {
              window.clearInterval(pollTimersRef.current[slug]);
              delete pollTimersRef.current[slug];

              const updatedSeries: SeriesEntry = {
                ...series,
                series_title: statusData.japaneseTitle || series.series_title,
                series_title_kana: statusData.japaneseTitle || series.series_title_kana,
                cover_image_url: statusData.coverImageUrl || series.cover_image_url,
                last_episode_url: statusData.lastEpisodeUrl || series.start_url,
                manifest_url: series.manifest_url || statusData.manifestUrl || '',
                chapter_count: Math.max(series.chapter_count || 0, statusData.discoveredCount),
                source_type: series.source_type === 'bundled' ? 'bundled' : 'scraped',
              };

              setCustomSeries((prev) => [
                ...prev.filter((s) => s.series_slug !== slug),
                updatedSeries,
              ]);

              if (user && profileReady && statusData.chapters.length > 0) {
                try {
                  const existingChIds = new Set(
                    cloudChapterList.slug === slug ? cloudChapterList.items.map((c) => c.chapter_id) : []
                  );
                  const saved = await publishUserSeriesAndChaptersAtomic(
                    user.uid,
                    updatedSeries,
                    statusData.chapters,
                    existingChIds
                  );
                  if (auth.currentUser?.uid !== user.uid) return;
                  setCloudSeries((prev) => [
                    ...prev.filter((s) => s.series_slug !== slug),
                    saved,
                  ]);
                } catch {
                  // Non-fatal if user lacks verified email or quota hit
                }
              }
            }
          } catch {
            // Try again for half a minute
            failures += 1;
            if (failures < 20) return;
            window.clearInterval(pollTimersRef.current[slug]);
            delete pollTimersRef.current[slug];
            const error = msg('The connection was lost while looking for chapters. Please try again.');
            setScrapeJobs((prev) => ({ ...prev, [slug]: { ...(prev[slug] ?? initial), status: 'error', error } }));
          }
        };

        pollTimersRef.current[slug] = window.setInterval(() => {
          void poll();
        }, 1500);
        void poll();
      } catch (err) {
        setScrapeJobs((prev) => ({
          ...prev,
          [slug]: {
            seriesSlug: slug,
            status: 'error',
            discoveredCount: 0,
            maxChapters: 350,
            error: err instanceof Error ? err.message : t('Looking for chapters did not work. Please try again.'),
            chapters: [],
          },
        }));
      }
    },
    [user, profileReady, cloudChapterList]
  );

  const handleConvertAllCloud = useCallback(
    async (runCloudOcr = true, seriesSubset?: SeriesEntry[], force = false) => {
      try {
        const authHeaders = await getFirebaseAuthHeaders();
        const targetSeries = seriesSubset ?? allSeries;
        const res = await fetch(resolveApiUrl('/api/series/convert-all'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...authHeaders },
          body: JSON.stringify({
            runCloudOcr,
            force,
            ocrChaptersPerSeries: runCloudOcr ? 1000 : 0,
            series: targetSeries.map((s) => ({
              seriesSlug: s.series_slug,
              englishTitle: s.english_title,
              startUrl: s.start_url,
            })),
          }),
        });
        const initial = (await res.json()) as BatchConvertStatus & { error?: string };
        if (!res.ok) {
          const errMsg = initial.error || msg('The conversion could not be started.');
          if (res.status === 401 || res.status === 403) {
            setActionNotice({ message: errMsg, requiresAuth: res.status === 401 });
          }
          setBatchConvertState((prev) => ({
            ...prev,
            status: 'error',
            error: errMsg,
          }));
          if (seriesSubset) setReprocessingSeriesSlug(null);
          return;
        }
        setBatchConvertState(initial);

        if (pollTimersRef.current.__batch_all__) {
          window.clearInterval(pollTimersRef.current.__batch_all__);
        }

        const pollBatch = async () => {
          try {
            const pollAuthHeaders = await getFirebaseAuthHeaders();
            const stRes = await fetch(resolveApiUrl('/api/series/convert-all-status'), {
              headers: pollAuthHeaders,
            });
            if (!stRes.ok) return;
            const stData = (await stRes.json()) as BatchConvertStatus;
            setBatchConvertState(stData);

            // Refresh chapter counts from series summaries
            if (stData.seriesSummary.length > 0) {
              setScrapeJobs((prev) => {
                const next = { ...prev };
                for (const item of stData.seriesSummary) {
                  if (item.chapterCount > 0) {
                    next[item.seriesSlug] = {
                      ...(next[item.seriesSlug] ?? {
                        seriesSlug: item.seriesSlug,
                        maxChapters: 1000,
                        chapters: [],
                      }),
                      status: item.status === 'completed' ? 'completed' : 'running',
                      discoveredCount: item.chapterCount,
                      totalPages: item.totalPages,
                      publicChapterCount: item.publicChapterCount,
                    };
                  }
                }
                return next;
              });
            }

            if (stData.status !== 'running') {
              window.clearInterval(pollTimersRef.current.__batch_all__);
              delete pollTimersRef.current.__batch_all__;
              setReprocessingSeriesSlug(null);
              void fetchLibrary();
            }
          } catch {
            // Keep polling on transient error
          }
        };

        pollTimersRef.current.__batch_all__ = window.setInterval(() => {
          void pollBatch();
        }, 2000);
        void pollBatch();
      } catch (err) {
        setBatchConvertState((prev) => ({
          ...prev,
          status: 'error',
          error: err instanceof Error ? err.message : t('Batch conversion failed.'),
        }));
        if (seriesSubset) setReprocessingSeriesSlug(null);
      }
    },
    [allSeries, fetchLibrary]
  );

  const refreshReprocessedUploadedSeries = useCallback(
    async (series: SeriesEntry) => {
      const slug = series.series_slug;
      if (user && profileReady) {
        try {
          const manifestRes = await fetchComicFile(resolveApiUrl(series.manifest_url), series.manifest_url, 'no-cache');
          if (manifestRes.ok) {
            const fresh = (await manifestRes.json()) as SeriesManifest;
            const refreshed = [];
            const refreshedChapters: ChapterData[] = [];
            for (const summary of fresh.chapters || []) {
              const url = chapterFetchUrl(slug, summary);
              if (!url) continue;
              const chapterRes = await fetchComicFile(url, summary.data_url, 'no-cache');
              if (!chapterRes.ok) continue;
              const chapter = (await chapterRes.json()) as ChapterData;
              cloudChapterPanelsCacheRef.current.delete(`${slug}::${summary.chapter_id}`);
              refreshedChapters.push(chapter);
              refreshed.push({
                chapter_id: chapter.chapter_id,
                chapter_number: chapter.chapter_number,
                title: chapter.title,
                title_kana: chapter.title_kana,
                panel_count: chapter.panels.length,
                data_url: summary.data_url,
                source_uri: chapter.source_uri,
                has_spaced_kana: chapter.panels.some((panel) => panel.dialogues.length > 0),
                fullPanels: chapter.panels,
              });
            }
            if (refreshed.length > 0) {
              const prepared = await backgroundUploadTagging(series, refreshedChapters);
              const updatedSeries = withComicDetails(series, series, refreshedChapters, prepared);
              const updated = await publishUserSeriesAndChaptersAtomic(
                user.uid, updatedSeries, refreshed, undefined, false, undefined, prepared.inferred
              );
              setCloudSeries((prev) => [...prev.filter((item) => item.series_slug !== slug), updated]);
            }
          }
        } catch {
          // The server files are already updated; opening the comic will read them.
        }
      }
      await clearSeriesCaches(slug, activeProfileId);
      setLibraryVisit((n) => n + 1);
      void fetchLibrary();
    },
    [activeProfileId, fetchLibrary, user, profileReady]
  );

  const handleReprocessUploadedLocal = useCallback(
    async () => {
      const series = reprocessUploaded;
      if (!series || !user) return;
      const slug = series.series_slug;
      const controller = new AbortController();
      setReprocessUploadedBusy(true);
      setReprocessUploadedError('');
      setReprocessUploadedStatus(t('Preparing pages...'));
      setReprocessUploadedProgress(NO_PROGRESS);
      setReprocessingSeriesSlug(slug);
      setReprocessingProgress({ done: 0, total: 0 });
      try {
        const manifestRes = await fetchComicFile(resolveApiUrl(series.manifest_url), series.manifest_url, 'no-cache');
        if (!manifestRes.ok) throw new Error(t('The comic could not be converted.'));
        const manifest = (await manifestRes.json()) as SeriesManifest;
        const summaries = (manifest.chapters || []).filter((summary) => summary && typeof summary.chapter_id === 'string');
        const localChapters: Array<Record<string, unknown>> = [];
        const fetchPageFile = async (url: string, name: string) => {
          const res = await fetchComicFile(resolveApiUrl(url), url);
          if (!res.ok) throw new Error(t('The page images could not be loaded. Please try again.'));
          const blob = await res.blob();
          return new File([blob], name, { type: blob.type || 'image/webp' });
        };
        for (const summary of summaries) {
          const dataUrl = chapterFetchUrl(slug, summary);
          if (!dataUrl) continue;
          const chapterRes = await fetchComicFile(dataUrl, summary.data_url, 'no-cache');
          if (!chapterRes.ok) continue;
          const chapter = (await chapterRes.json()) as ChapterData;
          const oldPanels = chapter.panels || [];
          const isStoredPage = (url: unknown): url is string =>
            typeof url === 'string' && (url.startsWith('/data/uploads/') || url.startsWith('/data/processed/'));
          const pageMap = new Map<string, { url: string; pageNumber: number }>();
          const panelOnly: Array<{ index: number; url: string }> = [];
          oldPanels.forEach((panel, index) => {
            const source = [panel.uncut_image_url, panel.source_page_url, panel.page_image_url].find(isStoredPage);
            const whole = panel.is_panel_cut !== true && isStoredPage(panel.image_url) ? panel.image_url : null;
            const pageUrl = source || whole;
            if (pageUrl) {
              if (!pageMap.has(pageUrl)) {
                pageMap.set(pageUrl, {
                  url: pageUrl,
                  pageNumber: typeof panel.page_number === 'number' ? panel.page_number : pageMap.size + 1,
                });
              }
            } else if (isStoredPage(panel.image_url)) {
              panelOnly.push({ index, url: panel.image_url });
            }
          });
          let nextPanels: PanelData[] = oldPanels;
          let nextSplit = chapter.panel_split_mode ?? 'none';
          const chapterNumber = summary.chapter_number || chapter.chapter_number || 1;
          if (pageMap.size > 0) {
            const pages = [...pageMap.values()];
            const files = await Promise.all(pages.map((page, index) =>
              fetchPageFile(page.url, `page_${String(index + 1).padStart(4, '0')}.webp`)));
            const built = await recognizeImportPages(files, {
              ...reprocessUploadedOptions,
              readerLanguage: settings.readerLanguage,
              chapterNumber,
              signal: controller.signal,
              uid: user.uid,
              setStatusMessage: setReprocessUploadedStatus,
              preview: () => {},
              setProgress: setReprocessUploadedProgress,
            });
            nextPanels = built.chapter.panels.map((panel, index) => ({
              ...panel,
              image_url: pages[index]?.url ?? panel.image_url,
              panel_id: `${summary.chapter_id}_page_${String(index + 1).padStart(4, '0')}`,
              page_number: pages[index]?.pageNumber ?? index + 1,
              alt: `${chapter.title || summary.title} — Page ${pages[index]?.pageNumber ?? index + 1}`,
            }));
            nextSplit = 'none';
          } else if (panelOnly.length > 0) {
            const files = await Promise.all(panelOnly.map((item, index) =>
              fetchPageFile(item.url, `panel_${String(index + 1).padStart(4, '0')}.webp`)));
            const built = await recognizeImportPages(files, {
              ...reprocessUploadedOptions,
              readerLanguage: settings.readerLanguage,
              chapterNumber,
              signal: controller.signal,
              uid: user.uid,
              setStatusMessage: setReprocessUploadedStatus,
              preview: () => {},
              setProgress: setReprocessUploadedProgress,
            });
            nextPanels = oldPanels.map((panel, index) => {
              const at = panelOnly.findIndex((item) => item.index === index);
              if (at < 0) return panel;
              const dialogues = (built.chapter.panels[at]?.dialogues ?? []).map((line) => ({
                ...line,
                bbox: line.bbox ?? line.page_bbox,
              }));
              return { ...panel, dialogues };
            });
            nextSplit = chapter.panel_split_mode ?? 'none';
          }
          localChapters.push({
            chapter_id: summary.chapter_id,
            panels: nextPanels,
            panel_split_mode: nextSplit,
          });
        }
        if (localChapters.length === 0) throw new Error(t('The page images could not be loaded. Please try again.'));
        const authHeaders = await getFirebaseAuthHeaders();
        const saveRes = await fetch(resolveApiUrl('/api/series/reprocess-upload-local'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...authHeaders },
          body: JSON.stringify({ seriesSlug: slug, manifestUrl: series.manifest_url, chapters: localChapters }),
        });
        const saved = (await saveRes.json().catch(() => ({}))) as { error?: string };
        if (!saveRes.ok) throw new Error(saved.error || t('The comic could not be converted.'));
        await refreshReprocessedUploadedSeries(series);
        setActionNotice({ message: t('{title} is converted.', { title: series.english_title }) });
        setReprocessUploaded(null);
      } catch (err) {
        const message = err instanceof Error ? err.message : t('The comic could not be converted.');
        setReprocessUploadedError(message);
        setActionNotice({ message });
      } finally {
        setReprocessUploadedBusy(false);
        setReprocessingSeriesSlug(null);
        setReprocessingProgress(null);
      }
    },
    [reprocessUploaded, reprocessUploadedOptions, refreshReprocessedUploadedSeries, settings.readerLanguage, user]
  );

  const handleReprocessUploadedSeries = useCallback(
    async (series: SeriesEntry) => {
      const slug = series.series_slug;
      const timerKey = `upload-reprocess:${slug}`;
      setReprocessingProgress({ done: 0, total: 0 });
      const authHeaders = await getFirebaseAuthHeaders();
      const res = await fetch(resolveApiUrl('/api/series/reprocess-upload'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({
          seriesSlug: slug,
          manifestUrl: series.manifest_url,
          mode: 'smart',
          language: cleanLanguage(series.language) ?? undefined,
          direction: series.identification?.metadata.direction === 'vertical' ? 'vertical'
            : series.identification?.metadata.direction === 'rtl' ? 'rtl' : 'horizontal',
          allowAiHelp: true,
        }),
      });
      const initial = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        const errMsg = initial.error || msg('The comic could not be converted.');
        if (res.status === 401 || res.status === 402 || res.status === 429) {
          setActionNotice({ message: errMsg, requiresAuth: res.status === 401 });
        }
        setReprocessingSeriesSlug(null);
        setReprocessingProgress(null);
        return;
      }
      if (pollTimersRef.current[timerKey]) window.clearInterval(pollTimersRef.current[timerKey]);
      let failures = 0;
      const poll = async () => {
        try {
          const statusRes = await fetch(
            resolveApiUrl(`/api/series/reprocess-upload-status?seriesSlug=${encodeURIComponent(slug)}`),
            { cache: 'no-store', headers: await getFirebaseAuthHeaders() }
          );
          if (!statusRes.ok) throw new Error(`No answer (${statusRes.status})`);
          failures = 0;
          const status = (await statusRes.json()) as {
            status: 'idle' | 'running' | 'completed' | 'error';
            error?: string;
            completedChapters?: number;
            totalChapters?: number;
          };
          if (status.totalChapters) {
            setReprocessingProgress({ done: status.completedChapters ?? 0, total: status.totalChapters });
          }
          if (status.status === 'running') return;
          window.clearInterval(pollTimersRef.current[timerKey]);
          delete pollTimersRef.current[timerKey];
          setReprocessingSeriesSlug(null);
          setReprocessingProgress(null);
          if (status.status === 'idle') {
            await refreshReprocessedUploadedSeries(series);
            setActionNotice({ message: t('The connection to KanaPanel was lost. Please try again.') });
            return;
          }
          if (status.status === 'completed') await refreshReprocessedUploadedSeries(series);
          else if (status.status === 'error') setActionNotice({ message: status.error || msg('The comic could not be converted.') });
          if (status.status === 'completed') setActionNotice({ message: t('{title} is converted.', { title: series.english_title }) });
        } catch {
          failures += 1;
          if (failures < 20) return;
          window.clearInterval(pollTimersRef.current[timerKey]);
          delete pollTimersRef.current[timerKey];
          setReprocessingSeriesSlug(null);
          setReprocessingProgress(null);
          setActionNotice({ message: t('The connection to KanaPanel was lost. Please try again.') });
        }
      };
      pollTimersRef.current[timerKey] = window.setInterval(() => void poll(), 2000);
      void poll();
    },
    [refreshReprocessedUploadedSeries]
  );

  const handleReprocessSeries = useCallback(
    async (series: SeriesEntry) => {
      if (series.source_type === 'uploaded' && series.manifest_url.startsWith('/data/uploads/')) {
        const language = cleanLanguage(series.language) ?? '';
        setReprocessUploadedOptions({
          ...defaultLocalOcrOptions,
          ocrLanguage: language && language in languageCodes ? language : '',
          ocrDirection: series.identification?.metadata.direction === 'vertical' ? 'vertical'
            : series.identification?.metadata.direction === 'rtl' ? 'rtl' : 'horizontal',
          allowCloudFallback: true,
          allowUncertainAiFallback: true,
          allowTextCorrection: true,
        });
        setReprocessUploadedStatus('');
        setReprocessUploadedProgress(NO_PROGRESS);
        setReprocessUploadedError('');
        setReprocessUploaded(series);
        return;
      }
      if (!isAdmin) {
        await handleAutoScrapeSeries(series);
        return;
      }
      setReprocessingSeriesSlug(series.series_slug);
      await handleConvertAllCloud(true, [series], true);
    },
    [isAdmin, handleAutoScrapeSeries, handleConvertAllCloud, handleReprocessUploadedSeries]
  );

  /** Saves a chapter to the signed-in account so other devices get it. Returns false if that failed. */
  const saveChapterToAccount = useCallback(
    async (chapter: ChapterData, dataUrl: string): Promise<boolean> => {
      if (!activeSeries || activeSeries.is_community || !user || !profileReady) return true;
      if (!dataUrl && !canStorePanelsDoc(chapter.panels)) return false;
      const prepared = await backgroundUploadTagging(activeSeries, [chapter]);
      if (hydratedProfileIdRef.current !== user.uid) return false;
      let updatedSeries: SeriesEntry = {
        ...withComicDetails(activeSeries, activeSeries, [chapter], prepared),
        chapter_count: Math.max(activeSeries.chapter_count, allChapterSummaries.length),
      };
      try {
        updatedSeries = await publishUserSeriesAndChaptersAtomic(user.uid, updatedSeries, [
          {
            chapter_id: chapter.chapter_id,
            chapter_number: chapter.chapter_number,
            title: chapter.title,
            title_kana: chapter.title_kana,
            panel_count: chapter.panels.length,
            data_url: dataUrl,
            source_uri: chapter.source_uri,
            has_spaced_kana: chapter.panels.some((p) => p.dialogues.length > 0),
            fullPanels: chapter.panels,
          },
        ], undefined, false, undefined, prepared.inferred);
        if (auth.currentUser?.uid !== user.uid || hydratedProfileIdRef.current !== user.uid) return false;
      } catch (err) {
        console.warn('Could not save the chapter to the account:', err);
        return false;
      }
      if (auth.currentUser?.uid !== user.uid || hydratedProfileIdRef.current !== user.uid) return false;
      cloudChapterPanelsCacheRef.current.set(`${activeSeries.series_slug}::${chapter.chapter_id}`, {
        panels: chapter.panels,
        updatedAt: chapter.updated_at ?? 0,
      });
      setCloudSeries((prev) => [
        ...prev.filter((s) => s.series_slug !== activeSeries.series_slug),
        updatedSeries,
      ]);
      return true;
    },
    [activeSeries, allChapterSummaries.length, profileReady, user]
  );

  /** Tells the reader that a conversion ended, outside KanaPanel if it is in the background. */
  const announce = useCallback(async (title: string, body: string, isCurrent: () => boolean = () => true) => {
    if (isCurrent() && !(await notifyInBackground(title, body)) && isCurrent()) {
      setActionNotice({ message: `${title}. ${body}` });
    }
  }, []);

  const clearConversionFailure = useCallback((key: string, chapterSplitScope?: string) => {
    setActionNotice((current) => {
      const failed = current?.failedConversion;
      return failed === key || (chapterSplitScope && failed?.startsWith(`${chapterSplitScope}:`)) ? null : current;
    });
  }, []);

  const announceConversionFailure = useCallback(async (
    key: string,
    message: string,
    isCurrent: () => boolean,
    options?: { requiresAuth?: boolean; partial?: boolean },
  ) => {
    if (!isCurrent()) return;
    const text = message === 'Cloud Gemini OCR failed: AI could not read the selected pages.'
      ? msg('AI could not read the selected pages.')
      : message;
    const title = options?.partial ? t('Panels are ready') : t('Conversion stopped');
    if (!options?.requiresAuth && await notifyInBackground(title, t(text))) return;
    if (isCurrent()) setActionNotice({ message: text, requiresAuth: options?.requiresAuth, failedConversion: key });
  }, []);

  /** `waitingJobId` is a conversion that was started before the page was closed. */
  const handleConvertCurrentChapterCloud = useCallback(async (waitingJobId?: string) => {
    if (!activeSeries || !chapterData?.source_uri) return;
    const uid = user?.uid;
    const isCurrentProfile = () => auth.currentUser?.uid === uid && hydratedProfileIdRef.current === activeProfileId;
    if (!isCurrentProfile()) return;
    const showProgress = (progress: ConversionProgress) => {
      if (isCurrentProfile()) setConversionProgress(progress);
    };
    const chapterKey = `${activeProfileId}::${activeSeries.series_slug}::${chapterData.chapter_id}`;
    const conversionKey = JSON.stringify([activeProfileId, activeSeries.series_slug, chapterData.chapter_id, 'read']);
    const isOpen = () => openChapterRef.current === `${activeSeries.series_slug}::${chapterData.chapter_id}`;
    const jobId = waitingJobId ?? crypto.randomUUID();
    rememberConversion(chapterKey, jobId);
    clearConversionFailure(conversionKey);
    setChapterConverting(true);
    try {
      if (waitingJobId) setConversionProgress(NO_PROGRESS);
      const waited = waitingJobId ? await waitForConversion(waitingJobId, showProgress) : undefined;
      if (!isCurrentProfile()) return;
      if (waited === null) {
        // It ended in another tab, or the server forgot it. A chapter that was finished is on the server.
        const summary = allChapterSummaries.find((c) => c.chapter_id === chapterData.chapter_id);
        const finished = summary && (await loadLatestChapter(activeSeries, summary));
        if (finished && isCurrentProfile()) {
          const merged = mergeChapterReaderEdits(finished, chapterData);
          if (isOpen()) setChapterData(merged.chapter);
          if (merged.conflicts > 0) {
            setActionNotice({
              message: plural(
                merged.conflicts,
                'OCR changed {count} edited line. Your edit was kept for review.',
                'OCR changed {count} edited lines. Your edit was kept for review.'
              ),
            });
          }
          if (merged.chapter !== finished) {
            addCustomChapters(activeSeries.series_slug, [merged.chapter]);
            setEditedChapter(activeSeries.series_slug, merged.chapter, activeProfileId);
            await saveChapterToAccount(merged.chapter, summary?.data_url ?? '');
          }
        }
        return;
      }
      const res = waited ?? (await runConversion(
        '/api/series/convert-chapter',
        {
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            seriesSlug: activeSeries.series_slug,
            chapterId: chapterData.chapter_id,
            chapterNumber: chapterData.chapter_number,
            episodeUrl: chapterData.source_uri,
            language: settings.readerLanguage,
          }),
        },
        showProgress,
        true,
        jobId
      ));
      const payload = await res.json();
      if (!isCurrentProfile()) return;
      if (!res.ok) {
        const errMsg = payload.error || msg('The conversion did not work.');
        void announceConversionFailure(conversionKey, errMsg, isCurrentProfile, { requiresAuth: res.status === 401 });
        return;
      }
      const merged = mergeChapterReaderEdits(normalizeChapterData(payload as ChapterData), chapterData);
      const converted = merged.chapter;
      if (isOpen()) setChapterData(converted);
      if (merged.conflicts > 0) {
        setActionNotice({
          message: plural(
            merged.conflicts,
            'OCR changed {count} edited line. Your edit was kept for review.',
            'OCR changed {count} edited lines. Your edit was kept for review.'
          ),
        });
      }
      addCustomChapters(activeSeries.series_slug, [converted]);
      setEditedChapter(activeSeries.series_slug, converted, activeProfileId);
      const saved = await saveChapterToAccount(
        converted,
        `/data/processed/${activeSeries.series_slug}/${converted.chapter_id}/data.json`
      );
      if (!isCurrentProfile()) return;
      if (!saved) {
        setActionNotice({ message: t('The chapter is ready on this device. It could not be saved to your account.') });
      } else if (merged.conflicts === 0) {
        void announce(t('Ready to read'), t('{title} is converted.', { title: chapterName(converted.title) }), isCurrentProfile);
      }
    } catch (err) {
      void announceConversionFailure(conversionKey, err instanceof Error ? err.message : t('The conversion did not work.'), isCurrentProfile);
    } finally {
      forgetConversion(chapterKey, jobId);
      if (isCurrentProfile()) setChapterConverting(false);
    }
  }, [activeSeries, chapterData, activeProfileId, allChapterSummaries, loadLatestChapter, addCustomChapters, announce, announceConversionFailure, clearConversionFailure, saveChapterToAccount, settings.readerLanguage, user]);

  // A conversion that was running when the page was closed
  useEffect(() => {
    if (!chapterData || chapterData.chapter_id !== currentChapterId || chapterConverting || !(user && profileReady)) return;
    if (!activeSeries || chapterDataSlug !== activeSeries.series_slug || linkToConvertRef.current) return;
    const jobId = rememberedConversion(`${activeProfileId}::${activeSeries.series_slug}::${chapterData.chapter_id}`);
    if (jobId) void handleConvertCurrentChapterCloud(jobId);
  }, [chapterData, chapterDataSlug, activeSeries, activeProfileId, currentChapterId, chapterConverting, user, profileReady, handleConvertCurrentChapterCloud]);

  useEffect(() => {
    setSplitError(null);
  }, [activeSeriesSlug, currentChapterId]);

  /** The chapter on screen, for work that ends after the reader may have opened another one. */
  const openChapterRef = useRef('');
  openChapterRef.current = `${activeSeries?.series_slug || activeSeriesSlug || 'chapter'}::${currentChapterId}`;

  /** Chapters whose automatic cut was started. */
  const autoCutRef = useRef(new Set<string>());

  /** `auto` is the cut that runs by itself when a chapter opens. It never uses up a conversion. */
  const handleSplitCurrentChapterPanels = useCallback(async (auto = false, retry?: 'page' | 'chapter', panelIndex?: number) => {
    if (!chapterData || chapterData.panels.length === 0) return;
    const slug = activeSeries?.series_slug || activeSeriesSlug || 'chapter';
    const isOpen = () => openChapterRef.current === `${slug}::${chapterData.chapter_id}`;
    const isCurrentProfile = () => auth.currentUser?.uid === user?.uid && hydratedProfileIdRef.current === activeProfileId;
    const selected = retry === 'page' && panelIndex !== undefined ? chapterData.panels[panelIndex] : undefined;
    const chapterSplitScope = JSON.stringify([activeProfileId, slug, chapterData.chapter_id, 'split']);
    const conversionKey = `${chapterSplitScope}:${retry ?? 'initial'}:${selected?.page_number ?? selected?.panel_id ?? ''}`;
    const reportFailure = (message: string, options?: { requiresAuth?: boolean; partial?: boolean }) => {
      if (!auto) void announceConversionFailure(conversionKey, message, isCurrentProfile, options);
      else if (isOpen() && isCurrentProfile()) setSplitError(message);
    };
    const savedDataUrl = allChapterSummaries.find((c) => c.chapter_id === chapterData.chapter_id)?.data_url ?? '';
    if (!auto) clearConversionFailure(conversionKey, retry === 'chapter' ? chapterSplitScope : undefined);
    setConversionProgress(NO_PROGRESS);
    setSplittingPanels(true);
    setSplitError(null);
    try {
      if (savedDataUrl.startsWith(DEVICE_PREFIX)) {
        const { cutDeviceChapter } = await import('./native/cutPages');
        const rawCut = await cutDeviceChapter(chapterData, savedDataUrl, readerSettings.panelOrder, (done, total) => setConversionProgress({ done, total }));
        const mergedCut = mergeChapterReaderEdits(rawCut, chapterData);
        const cut = mergedCut.chapter;
        if (isOpen()) setChapterData(cut);
        setEditedChapter(slug, cut, activeProfileId);
        if (mergedCut.conflicts > 0) {
          setActionNotice({
            message: plural(
              mergedCut.conflicts,
              'OCR changed {count} edited line. Your edit was kept for review.',
              'OCR changed {count} edited lines. Your edit was kept for review.'
            ),
          });
        }
        return;
      }
      let source = chapterData;
      if (auto && user && !activeSeries?.is_community) {
        // The account may hold a better copy that has not arrived yet, which must not be replaced
        let stored: Awaited<ReturnType<typeof loadUserChapterPanels>>;
        try {
          stored = await loadUserChapterPanels(user.uid, slug, chapterData.chapter_id);
        } catch {
          autoCutRef.current.delete(`${slug}::${chapterData.chapter_id}`); // No connection: cut it another time
          return;
        }
        if (stored && stored.panels.length > 0) {
          source = normalizeChapterData({ ...chapterData, panels: stored.panels, updated_at: stored.updatedAt });
          if (findWholePageIndexes(source.panels).size === 0) {
            if (isOpen()) setChapterData(source);
            setCachedChapter(slug, source, activeProfileId);
            return;
          }
        }
      }
      const res = await runConversion(
        '/api/panels/split-chapter',
        {
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            seriesSlug: slug,
            chapterId: chapterData.chapter_id,
            chapterTitle: chapterData.title,
            panels: source.panels,
            retry,
            panelIndex,
            useAi: Boolean(user),
            auto,
            language: settings.readerLanguage,
            direction: readerSettings.panelOrder,
          }),
        },
        setConversionProgress,
        !auto
      );
      const payload = (await res.json()) as {
        panels?: PanelData[];
        tag_suggestions?: string[];
        tag_confidence?: ChapterData['tag_confidence'];
        panelSplitMode?: ChapterData['panel_split_mode'];
        aiFailedPages?: number;
        updatedAt?: number;
        /** Why the pages were cut without AI, if they were. */
        notice?: string;
        error?: string;
      };
      if (!res.ok) {
        const errMsg = payload.error || msg('Could not cut the pages into panels.');
        reportFailure(errMsg, { requiresAuth: res.status === 401 });
        return;
      }
      if (!Array.isArray(payload.panels) || payload.panels.length === 0) {
        reportFailure(t('No panels were returned for this chapter.'));
        return;
      }
      const mergedSplit = mergeChapterReaderEdits(
        normalizeChapterData({
          ...source,
          panels: payload.panels,
          tag_suggestions: payload.tag_suggestions ?? source.tag_suggestions,
          tag_confidence: payload.tag_confidence ?? source.tag_confidence,
          panel_split_mode: payload.panelSplitMode ?? source.panel_split_mode,
          panel_order: payload.panelSplitMode === 'gutter' ? readerSettings.panelOrder : source.panel_order,
          updated_at: payload.updatedAt,
        }),
        source
      );
      const nextChapter = mergedSplit.chapter;
      if (mergedSplit.conflicts > 0) {
        setActionNotice({
          message: plural(
            mergedSplit.conflicts,
            'OCR changed {count} edited line. Your edit was kept for review.',
            'OCR changed {count} edited lines. Your edit was kept for review.'
          ),
        });
      }
      const warning = payload.notice || (payload.aiFailedPages
        ? plural(payload.aiFailedPages, 'Text on {count} page could not be read. Try again in a few minutes.', 'Text on {count} pages could not be read. Try again in a few minutes.')
        : null);
      if (isOpen()) setChapterData(nextChapter);
      if (warning) reportFailure(warning, { partial: true });
      else if (!auto && mergedSplit.conflicts === 0) {
        void announce(t('Panels are ready'), plural(nextChapter.panels.length, '{title}: {count} panel.', '{title}: {count} panels.', { title: chapterName(nextChapter.title) }), isCurrentProfile);
      }
      addCustomChapters(slug, [nextChapter]);
      setEditedChapter(slug, nextChapter, activeProfileId);
      if (!(await saveChapterToAccount(nextChapter, savedDataUrl)) && isOpen()) {
        setSplitError(t('Panels are cut on this device, but could not be saved to your account.'));
      }
    } catch (err) {
      reportFailure(err instanceof Error ? err.message : t('Panel splitting request failed.'));
    } finally {
      setSplittingPanels(false);
    }
  }, [chapterData, user, activeSeries, activeSeriesSlug, activeProfileId, allChapterSummaries, addCustomChapters, announce, announceConversionFailure, clearConversionFailure, saveChapterToAccount, settings.readerLanguage, readerSettings.panelOrder]);

  // Whole pages are too small to read on a phone, so they are cut as soon as a chapter opens
  useEffect(() => {
    if (activeView !== 'reader' || readingDirection === 'vertical') return;
    if (!chapterData || chapterData.chapter_id !== currentChapterId || splittingPanels || chapterConverting) return;
    if (chapterDataSlug !== (activeSeries?.series_slug || 'default')) return; // Still the comic that was open before
    const onDevice = chapterData.panels[0]?.image_url.startsWith(DEVICE_PREFIX);
    if (!onDevice && (!isOnline || !(user && profileReady))) return;
    // Being read with AI, or about to be
    if (rememberedConversion(`${activeProfileId}::${chapterDataSlug}::${chapterData.chapter_id}`)) return;
    if (linkToConvertRef.current === chapterDataSlug && chapterData.is_live_scraped && !chapterData.requires_purchase) return;
    if (autoCutRef.current.has(openChapterRef.current) || findWholePageIndexes(chapterData.panels).size === 0) return;
    autoCutRef.current.add(openChapterRef.current);
    void handleSplitCurrentChapterPanels(true);
  }, [chapterData, chapterDataSlug, activeSeries, currentChapterId, splittingPanels, chapterConverting, user, profileReady, activeProfileId, activeView, isOnline, readingDirection, handleSplitCurrentChapterPanels]);

  // Panels that were cut without AI follow the reader's choice at once
  useEffect(() => {
    if (!chapterData || !chapterData.panels.some((p) => p.panel_bbox)) return;
    const hasText = chapterData.panels.some((p) => p.dialogues.length > 0);
    if (chapterData.panel_split_mode !== 'gutter' && hasText) return;
    // Panels from the account do not say their order. With text they are from before there was a choice.
    if ((chapterData.panel_order ?? (hasText ? 'rtl' : undefined)) === readerSettings.panelOrder) return;
    const ordered = orderPanels(chapterData, readerSettings.panelOrder);
    setChapterData(ordered);
    setCachedChapter(chapterDataSlug, ordered, activeProfileId);
  }, [chapterData, chapterDataSlug, readerSettings.panelOrder, activeProfileId]);

  /** Opens a comic from a link and looks for its chapters. */
  const openLinkedSeries = useCallback(
    async (series: SeriesEntry) => {
      const slug = series.series_slug;
      linkToConvertRef.current = slug;
      setError(null);
      setChapterData(null);
      setLoading(true);
      setScrapeJobs((prev) => ({
        ...prev,
        [slug]: {
          seriesSlug: slug,
          status: 'running',
          maxChapters: 1000,
          discoveredCount: prev[slug]?.chapters.length ?? 0,
          chapters: prev[slug]?.chapters ?? [],
        },
      }));
      handleSelectSeries(slug);
      await handleAutoScrapeSeries(series);
    },
    [handleAutoScrapeSeries, handleSelectSeries]
  );

  const handleReadFromLink = useCallback(
    async (link: string, englishTitle: string) => {
      const uid = user?.uid ?? null;
      assertFirebaseAccount(uid);
      const url = tonariEpisode(link) ?? link;
      if (!STORE_BUILD) askToNotify();
      const headers = uid ? await getFirebaseAuthHeaders(uid) : {};
      assertFirebaseAccount(uid);
      const res = await fetch(resolveApiUrl('/api/series/lookup'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify({ url }),
      });
      const found = (await res.json()) as {
        title?: string;
        author?: string;
        publisher?: string;
        coverImageUrl?: string;
        error?: string;
      };
      assertFirebaseAccount(uid);
      if (!res.ok) throw new Error(found.error || 'This link could not be opened.');
      const validated = validateMangaSeriesInput({
        englishTitle: englishTitle || found.title,
        title: found.title,
        coverImageUrl: found.coverImageUrl,
        originalAuthor: found.author,
        sourcePublisher: found.publisher,
        startUrl: url,
      });
      if (validated.ok === false) throw new Error(validated.error);
      const previous = [...cloudSeries, ...customSeries].find((s) => s.series_slug === validated.series.series_slug);
      const series = withComicDetails(validated.series, previous);

      setCustomSeries((prev) => [...prev.filter((s) => s.series_slug !== series.series_slug), series]);
      if (user && profileReady) {
        try {
          await publishUserSeriesAndChaptersAtomic(user.uid, series, []);
          assertFirebaseAccount(uid);
          setCloudSeries((prev) => [
            ...prev.filter((s) => s.series_slug !== series.series_slug),
            { ...series, created_by_uid: user.uid },
          ]);
        } catch {
          // Saved again when the episode list is ready
        }
      }
      assertFirebaseAccount(uid);
      setIsUploadModalOpen(false);
      await openLinkedSeries(series);
    },
    [user, profileReady, openLinkedSeries, cloudSeries, customSeries]
  );

  // A new link opens on its first episode as soon as that is found, and is then made readable.
  useEffect(() => {
    const slug = activeSeries?.series_slug;
    if (!slug || linkToConvertRef.current !== slug) return;
    const first = allChapterSummaries[0];
    if (!first) {
      if (!activeScrapeJob || activeScrapeJob.status === 'running') return;
      linkToConvertRef.current = null;
      setLoading(false);
      setError(activeScrapeJob.error || t('No chapters were found at this link.'));
      return;
    }
    if (currentChapterId !== first.chapter_id) {
      setCurrentChapterId(first.chapter_id);
      return;
    }
    if (!chapterData || chapterData.source_uri !== first.source_uri || chapterConverting) return;
    linkToConvertRef.current = null;
    if (chapterData.is_live_scraped && !chapterData.requires_purchase) {
      void handleConvertCurrentChapterCloud();
    }
  }, [activeSeries, activeScrapeJob, allChapterSummaries, currentChapterId, chapterData, chapterConverting, handleConvertCurrentChapterCloud]);

  const handleUploadComplete = useCallback(
    async (result: UploadedPipelineResult, open = true, signal?: AbortSignal, beforeOpen?: () => Promise<void>) => {
      if (result.accountUid && (user?.uid !== result.accountUid || !profileReady)) return false;
      const uid = user?.uid ?? null;
      const verify = () => assertFirebaseAccount(uid, signal);
      verify();
      if (result.appendToExisting && (!user || !profileReady)) throw new Error(t('Upload failed.'));
      const previous = [...cloudSeries, ...customSeries].find((s) => s.series_slug === result.series.series_slug);
      if (previous && previous.manifest_url !== result.series.manifest_url) {
        throw new Error('Upload identifier already in use.');
      }
      const profileAtStart = activeProfileId;
      const isCurrentProfile = () => hydratedProfileIdRef.current === profileAtStart && (auth.currentUser?.uid ?? null) === uid && !signal?.aborted;
      const initialSeries = withComicDetails(result.series, previous, [], {
        hints: { language: undefined, tags: [] },
        inferred: { applied: [], suggestions: [] },
      });
      const tagging = backgroundUploadTagging(result.series, result.chapters);
      const prepared = user && profileReady ? await tagging : undefined;
      const finalized = (details: PreparedUploadTagging) => withComicDetails(result.series, previous, result.chapters, details);
      let series = prepared ? finalized(prepared) : initialSeries;
      verify();
      if (!isCurrentProfile()) return false;
      const publishInputs = result.chapters.map((ch) => ({
        chapter_id: ch.chapter_id,
        chapter_number: ch.chapter_number,
        title: ch.title,
        title_kana: ch.title_kana,
        panel_count: ch.panels.length,
        data_url: ch.data_url,
        source_uri: ch.source_uri,
        has_spaced_kana: true,
        fullPanels: ch.panels,
      }));

      let finalActiveSlug = series.series_slug;

      if (user && profileReady) {
        // Save to user's private profile library
        series = await publishUserSeriesAndChaptersAtomic(
          user.uid, series, publishInputs, undefined, true, signal, prepared?.inferred, result.appendToExisting,
        );
        verify();
        if (!isCurrentProfile()) return false;
        if (!result.appendToExisting) {
          for (const ch of result.chapters) {
            cloudChapterPanelsCacheRef.current.set(
              `${series.series_slug}::${ch.chapter_id}`,
              { panels: ch.panels, updatedAt: ch.updated_at ?? 0 }
            );
          }
        }
        setCloudSeries((prev) => [
          ...prev.filter((s) => s.series_slug !== series.series_slug),
          series,
        ]);

        // Also publish to the public Community Gallery if toggled on
        if (result.shareToCommunity && !result.appendToExisting) {
          try {
            const communityEntry = await publishCommunitySeriesAndChaptersAtomic(
              user,
              series,
              publishInputs,
              signal,
            );
            verify();
            if (!isCurrentProfile()) return false;
            finalActiveSlug = communityEntry.series_slug;
            for (const ch of result.chapters) {
              cloudChapterPanelsCacheRef.current.set(
                `${communityEntry.series_slug}::${ch.chapter_id}`,
                { panels: ch.panels, updatedAt: ch.updated_at ?? 0 }
              );
            }
            setCommunitySeries((prev) => [
              communityEntry,
              ...prev.filter((s) => s.series_slug !== communityEntry.series_slug),
            ]);
          } catch (err) {
            verify();
            if (!isCurrentProfile()) return false;
            setActionNotice({
              message:
                err instanceof Error
                  ? t('Saved to your profile, but community publish failed: {message}', { message: t(err.message) })
                  : t('Saved to your profile, but community publish failed.'),
            });
          }
        }
      } else {
        setCustomSeries((prev) => [
          ...prev.filter((s) => s.series_slug !== series.series_slug),
          series,
        ]);
      }

      if (!(user && profileReady)) void tagging.then(finalized).then((taggedSeries) => {
        if (!isCurrentProfile()) return;
        setCustomSeries((prev) => prev.map((item) => item === initialSeries ? taggedSeries : item));
      }).catch((error) => console.warn('Background comic tagging failed:', error));

      if (!result.appendToExisting) addCustomChapters(finalActiveSlug, result.chapters);
      if (!open) return true;
      await beforeOpen?.();
      verify();
      if (!isCurrentProfile()) return false;
      setActiveSeriesSlug(finalActiveSlug);
      if (!result.appendToExisting) setManifest({ ...result.manifest, series_slug: finalActiveSlug });
      if (result.chapters[0]) {
        setCurrentChapterId(result.chapters[0].chapter_id);
      }
      setActiveView('reader');
      window.scrollTo({ top: 0, behavior: 'auto' });
      return true;
    },
    [activeProfileId, user, profileReady, cloudSeries, customSeries]
  );

  const handleComicSaved = useCallback(
    async (comic: SavedComic, uploadToAccount = true, open = true, signal?: AbortSignal, beforeOpen?: () => Promise<void>,
      requireAccountSync = false) => {
      const uid = user?.uid ?? null;
      const verify = () => assertFirebaseAccount(uid, signal);
      verify();
      if (requireAccountSync && (!user || !profileReady)) throw new Error(t('Upload failed.'));
      const { manifest: savedManifest, chapter } = comic;
      const previous = [...cloudSeries, ...customSeries].find((s) => s.series_slug === comic.series.series_slug);
      const profileAtStart = activeProfileId;
      const isCurrentProfile = () => hydratedProfileIdRef.current === profileAtStart && (auth.currentUser?.uid ?? null) === uid && !signal?.aborted;
      const initialSeries = withComicDetails(comic.series, previous, [], {
        hints: { language: undefined, tags: [] },
        inferred: { applied: [], suggestions: [] },
      });
      const tagging = backgroundUploadTagging(comic.series, [chapter]);
      const prepared = user && profileReady && uploadToAccount ? await tagging : undefined;
      const finalized = (details: PreparedUploadTagging) => withComicDetails(comic.series, previous, [chapter], details);
      let series = prepared ? finalized(prepared) : initialSeries;
      verify();
      if (!isCurrentProfile()) return;
      let savedPlace: SeriesProgressRecord | undefined =
        progressBySeries[series.series_slug] ?? localProgressMap[series.series_slug];
      if (user && profileReady && (uploadToAccount || open) && navigator.onLine) {
        try {
          const slug = series.series_slug;
          const progressAtRequest = lastCloudProgressRef.current[slug];
          const cloudPlace = await loadSeriesProgressDoc(user.uid, slug);
          verify();
          if (!isCurrentProfile()) return;
          loadedProgressSlugsRef.current.add(slug);
          const acknowledged = lastCloudProgressRef.current[slug];
          if (!observeCloudProgress(user.uid, activeProfileId, slug, cloudPlace, progressAtRequest)) {
            savedPlace = localProgressRef.current[slug] ?? acknowledged ?? savedPlace;
          } else if (cloudPlace) {
            const accountPlace = placeFromAccount(activeProfileId, cloudPlace);
            savedPlace = accountPlace;
            setCloudProgressMap((prev) => ({ ...prev, [series.series_slug]: accountPlace }));
          } else {
            savedPlace = conflictedProgressSlugsRef.current.has(series.series_slug)
              ? undefined
              : localProgressMap[series.series_slug];
          }
        } catch {
          // Keep the already-loaded place on this device; a later chapter open retries the cloud read.
        }
      }
      verify();
      if (user && profileReady && uploadToAccount) {
        try {
          const upload = await uploadDeviceComic(user.uid, comic, signal);
          const thumbnail = await deviceCoverForAccount(comic.series).catch(() => undefined);
          verify();
          if (!isCurrentProfile()) return;
          const accountSeries: SeriesEntry = {
            ...series,
            ...(thumbnail && { identification: { ...series.identification, metadata: series.identification?.metadata ?? {}, coverDataUrl: thumbnail } }),
            source_site: 'upload',
            manifest_url: upload.manifestUrl,
            cover_image_url: upload.coverImageUrl,
            is_custom: false,
          };
          const saved = await publishUserSeriesAndChaptersAtomic(user.uid, accountSeries, upload.chapters.map((item) => ({
            chapter_id: item.chapter_id,
            chapter_number: item.chapter_number,
            title: item.title,
            title_kana: item.title_kana,
            panel_count: item.panels.length,
            data_url: item.data_url,
            source_uri: item.source_uri,
            has_spaced_kana: item.panels.some((panel) => panel.dialogues.length > 0),
          })), undefined, requireAccountSync || Boolean(series.identification?.editionPreference), signal, prepared?.inferred);
          verify();
          if (!isCurrentProfile()) return;
          series = { ...series, tags: saved.tags, tag_suggestions: saved.tag_suggestions, removed_tags: saved.removed_tags };
          setCloudSeries((previous) => [
            ...previous.filter((item) => item.series_slug !== series.series_slug),
            saved,
          ]);
        } catch (error) {
          verify();
          if (!isCurrentProfile()) return;
          console.warn('Comic account upload failed:', error);
          if (requireAccountSync) throw new Error(t('The pages uploaded, but account sync did not finish. Retry to finish saving.'));
          setActionNotice({ message: t('Upload failed.') });
        }
      }
      setCustomSeries((prev) => [...prev.filter((s) => s.series_slug !== series.series_slug), series]);
      if (!(user && profileReady && uploadToAccount)) void tagging.then(finalized).then((taggedSeries) => {
        if (!isCurrentProfile()) return;
        setCustomSeries((prev) => prev.map((item) => item === initialSeries ? taggedSeries : item));
      }).catch((error) => console.warn('Background comic tagging failed:', error));
      // Replaced chapters must not open from their old copies
      if (previous) await clearSeriesCaches(series.series_slug, activeProfileId);
      verify();
      for (const key of autoCutRef.current) if (key.startsWith(`${series.series_slug}::`)) autoCutRef.current.delete(key);
      setCachedManifest(series.series_slug, savedManifest, null, activeProfileId);
      const restoredChapter = normalizeChapterData(chapter);
      setEditedChapter(series.series_slug, restoredChapter, activeProfileId);
      if (!open) return;
      await beforeOpen?.();
      verify();
      setChapterData(restoredChapter);
      setChapterDataSlug(series.series_slug);
      setLoading(false);
      setError(null);
      if (savedPlace?.lastChapterId === chapter.chapter_id && savedPlace.panelId) {
        pendingBookmarkTargetRef.current = {
          seriesSlug: series.series_slug,
          chapterId: chapter.chapter_id,
          panelId: savedPlace.panelId,
        };
      } else if (savedPlace?.lastChapterId === chapter.chapter_id) {
        pendingScrollRestoreRef.current = savedPlace.scrollY;
      }
      pendingChapterRestoreRef.current = chapter.chapter_id;
      setActiveSeriesSlug(series.series_slug);
      setManifest(savedManifest);
      setCurrentChapterId(chapter.chapter_id);
      setIsUploadModalOpen(false);
      setRelinkTarget(null);
      setActiveView('reader');
      window.scrollTo({ top: 0, behavior: 'auto' });
    },
    [activeProfileId, user, profileReady, cloudSeries, customSeries, progressBySeries, localProgressMap, placeFromAccount, observeCloudProgress]
  );

  const handleLoadPrivateComicDetails = useCallback(async (series: SeriesEntry): Promise<SeriesEntry> => {
    if (!series.is_community || !series.account_slug || !user || series.created_by_uid !== user.uid) return series;
    if (user.uid !== activeProfileId) throw new Error('Account unavailable');
    const personal = await loadOwnComicDetails(user.uid, series.account_slug);
    assertFirebaseAccount(user.uid);
    if (hydratedProfileIdRef.current !== activeProfileId) throw new Error('Account unavailable');
    if (!personal) return series;
    setCloudSeries((items) => items.some((item) => item.series_slug === personal.series_slug)
      ? items.map((item) => item.series_slug === personal.series_slug ? personal : item)
      : [...items, personal]);
    return {
      ...series,
      tags: personal.tags,
      tag_suggestions: personal.tag_suggestions,
      removed_tags: personal.removed_tags,
    };
  }, [user, activeProfileId]);

  const handleEditSeries = async (edited: SeriesEntry, privateOnly = false) => {
    const uid = user?.uid ?? null;
    assertFirebaseAccount(uid);
    const current = allSeries.find((s) => s.series_slug === edited.series_slug);
    if (!current || current.is_gallery || current.source_type === 'bundled' ||
        (current.is_community && (!user || current.created_by_uid !== user.uid))) {
      throw new Error('Submission unavailable');
    }
    const slug = current.account_slug ?? current.series_slug;
    const communityEdit = current.is_community === true;
    const local = customSeries.some((s) => s.series_slug === slug);
    const account = current.is_community || cloudSeries.some((s) => s.series_slug === slug);
    const details: SeriesEntry = {
      ...edited,
      tags: cleanTags(edited.tags),
      removed_tags: cleanTags(edited.removed_tags),
      series_title: current.series_title === current.english_title ? edited.english_title : current.series_title,
      series_title_kana: current.series_title_kana === current.english_title ? edited.english_title : current.series_title_kana,
    };
    if (account) {
      if (!user || !profileReady || user.uid !== activeProfileId) throw new Error('Account unavailable');
      await editComicDetails(user.uid, details, privateOnly);
      assertFirebaseAccount(uid);
      if (hydratedProfileIdRef.current !== activeProfileId) return;
    } else if (!local) {
      throw new Error('Missing submission');
    }
    let localDetails = details;
    if (local && !communityEdit && (privateOnly || details.identification)) {
      const deviceEntry = customSeries.find((s) => s.series_slug === slug);
      if (deviceEntry?.manifest_url.startsWith(DEVICE_PREFIX)) {
        const saved = await editDeviceIdentification(activeProfileId, slug, details.identification, edited.cover_image_url);
        if (saved) {
          localDetails = { ...details, identification: saved.identification, cover_image_url: saved.coverImageUrl };
        }
      }
    }
    assertFirebaseAccount(uid);
    const update = (items: SeriesEntry[], device = false, publicOnly = false) => items.map((s) => {
      if (s.is_community ? s.created_by_uid !== activeProfileId || s.account_slug !== slug : s.series_slug !== slug) return s;
      const listing = device ? localDetails : details;
      return {
        ...s,
        ...(publicOnly ? { identification: undefined } :
          communityEdit ? {} : { identification: listing.identification, language: listing.language }),
        ...(device && !communityEdit && { cover_image_url: listing.cover_image_url }),
        english_title: listing.english_title,
        series_title: listing.series_title,
        series_title_kana: listing.series_title_kana,
        original_author: listing.original_author,
        source_publisher: listing.source_publisher,
        description: listing.description,
        collection: listing.collection,
        collection_order: listing.collection_order,
        tags: publicOnly ? publicTagCodes(listing.tags) : listing.tags,
        removed_tags: publicOnly ? undefined : listing.removed_tags,
        tag_suggestions: publicOnly ? undefined : listing.tag_suggestions,
      };
    });
    if (local) {
      if (!account) {
        const key = scopedStorageKey(CUSTOM_SERIES_STORAGE_KEY, activeProfileId);
        window.localStorage.setItem(key, JSON.stringify(update(customSeries, true)));
      }
      setCustomSeries((prev) => update(prev, true));
    }
    if (account) {
      setCloudSeries((prev) => update(prev));
      if (!privateOnly) setCommunitySeries((items) => update(items, false, true));
    }
  };

  const handleRestoreEarlierPages = async (slug: string) => {
    const uid = user?.uid ?? null;
    assertFirebaseAccount(uid);
    if (hydratedProfileIdRef.current !== activeProfileId) throw new Error('Account unavailable');
    const restored = await restoreDeviceComicPages(activeProfileId, slug);
    assertFirebaseAccount(uid);
    await handleComicSaved(restored, false, false);
  };

  const handleSetPreferredEdition = async (slug: string, preferred: boolean) => {
    const uid = user?.uid ?? null;
    const profileId = activeProfileId;
    const validate = () => {
      assertFirebaseAccount(uid);
      if (hydratedProfileIdRef.current !== profileId) throw new Error('Account unavailable');
    };
    validate();
    const local = customSeries.find((series) => series.series_slug === slug)?.manifest_url.startsWith(DEVICE_PREFIX);
    const synced = cloudSeries.some((series) => series.series_slug === slug);
    if (!local && !synced) throw new Error('Missing edition');
    if (synced) {
      if (!uid || !profileReady || uid !== profileId) throw new Error('Account unavailable');
      const identification = await setAccountEditionPreference(uid, slug, preferred);
      validate();
      setCloudSeries((previous) => previous.map((series) => series.series_slug === slug ? { ...series, identification } : series));
    }
    if (local) {
      const identification = await setDeviceEditionPreference(profileId, slug, preferred);
      validate();
      setCustomSeries((previous) => previous.map((series) => series.series_slug === slug ? { ...series, identification } : series));
    }
  };

  const handleUpdateIdentification = async (slug: string, incoming: StoredComicIdentification) => {
    const current = allSeries.find((s) => s.series_slug === slug && !s.is_community);
    if (!current) throw new Error('Missing submission');
    await handleEditSeries(identifyExistingDuplicate(current, incoming), true);
  };

  const handleRetagLibrary = useCallback(async () => {
    const accountSlugs = new Set(cloudSeries.map((series) => series.series_slug));
    const localSlugs = new Set(customSeries.map((series) => series.series_slug));
    const targets = allSeries.filter((series) => (accountSlugs.has(series.series_slug) || localSlugs.has(series.series_slug)) &&
      !series.is_gallery && !series.is_community);
    for (const series of targets) {
      const slug = series.series_slug;
      const chapters = await getCachedChaptersForSeries(slug, activeProfileId);
      if (activeSeries?.series_slug === slug && chapterData && !chapters.some((chapter) => chapter.chapter_id === chapterData.chapter_id)) chapters.push(chapterData);
      const { inferred } = await backgroundUploadTagging(series, chapters);
      if (hydratedProfileIdRef.current !== activeProfileId) return;
      const merge = (items: SeriesEntry[]) => items.map((item) =>
        item.series_slug === slug && item.english_title === series.english_title
          ? { ...item, ...mergeInferredTagFields(item, inferred) }
          : item
      );
      if (accountSlugs.has(slug)) {
        if (!user || !profileReady || user.uid !== activeProfileId) continue;
        const saved = await retagAccountComic(user.uid, slug, series.english_title, inferred);
        if (hydratedProfileIdRef.current !== activeProfileId) return;
        if (!saved) continue;
        setCloudSeries((items) => items.map((item) => {
          if (item.series_slug !== slug || item.english_title !== series.english_title) return item;
          const keys = ['tags', 'tag_suggestions', 'removed_tags'] as const;
          const changedHere = keys.some((key) => JSON.stringify(item[key]) !== JSON.stringify(series[key]));
          return changedHere ? item : { ...item, ...saved };
        }));
      }
      if (localSlugs.has(slug)) setCustomSeries(merge);
    }
  }, [activeProfileId, activeSeries, allSeries, chapterData, cloudSeries, customSeries, profileReady, user]);

  const handleDeleteComic = useCallback(
    async (slug: string) => {
      await deleteComic(activeProfileId, slug);
      await clearSeriesCaches(slug, activeProfileId);
      offlineOperation.current?.abort();
      await removeOfflineDownloads(activeProfileId, slug).catch(() => {});
      setOfflineCatalog((catalog) => catalog?.profile === activeProfileId
        ? { ...catalog, items: catalog.items.filter(({ series: saved }) => saved.series_slug !== slug) }
        : catalog);
      setCustomSeries((prev) => prev.filter((s) => s.series_slug !== slug));
      setActiveSeriesSlug((cur) => (cur === slug ? librarySeries[0]?.series_slug ?? '' : cur));
    },
    [activeProfileId, librarySeries]
  );

  const handleCheckUpdates = useCallback(async () => {
    if (!activeSeries) return;
    setUpdateState({ checking: true, result: null, error: null });
    try {
      const authHeaders = await getFirebaseAuthHeaders();
      const res = await fetch(resolveApiUrl('/api/series/check-updates'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({
          seriesSlug: activeSeries.series_slug,
          startUrl: activeSeries.start_url,
          lastEpisodeUrl:
            activeSeries.last_episode_url || chapterData?.source_uri || activeSeries.start_url,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        const errMsg = data.error || msg('Update check failed.');
        if (res.status === 401 || res.status === 429) {
          setActionNotice({ message: errMsg, requiresAuth: res.status === 401 });
        }
        setUpdateState({
          checking: false,
          result: null,
          error: errMsg,
        });
        return;
      }
      setUpdateState({
        checking: false,
        result: data as SeriesUpdateResult,
        error: null,
      });
    } catch {
      setUpdateState({
        checking: false,
        result: null,
        error: t('Network unavailable — offline mode active.'),
      });
    }
  }, [activeSeries, chapterData]);

  const handleGoogleSignIn = useCallback(async () => {
    setAuthError(null);
    try {
      const signedIn = await signInWithGoogle();
      setActionNotice(null);
      return signedIn;
    } catch (err) {
      const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
      const friendlyMessage = formatGoogleSignInError(err, ua);
      setAuthError(friendlyMessage);
      setActionNotice({
        message: friendlyMessage,
        requiresAuth: true,
      });
      return null;
    }
  }, []);

  const handleSignOut = useCallback(async () => {
    setAuthError(null);
    offlineOperation.current?.abort();
    try {
      await signOutUser();
      await removeOfflineDownloads(activeProfileId).catch(() => {});
      setOfflineCatalog((catalog) => catalog?.profile === activeProfileId ? undefined : catalog);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : t('Unable to sign out.'));
    }
  }, [activeProfileId]);

  const handleOpenAccountLegal = useCallback((tab: AccountLegalTab = 'account') => {
    setAccountLegalModalState({ open: true, tab });
  }, []);

  const clearProfileImportFiles = useCallback(async (owner: string) => {
    try {
      await clearImportDrafts(owner);
    } catch {
      throw new Error(t('Saved import files could not be removed. Please try again.'));
    }
  }, []);

  const handleClearLocalProfileData = useCallback(async () => {
    const profileToClear = activeProfileId;
    const uid = user?.uid ?? null;
    assertFirebaseAccount(uid);
    if (hydratedProfileIdRef.current !== profileToClear || normalizeProfileId(uid) !== profileToClear) {
      throw new Error(t('This device could not be cleared. Try again.'));
    }
    setIsUploadModalOpen(false);
    await clearProfileImportFiles(uid ?? GUEST_PROFILE_ID);
    assertFirebaseAccount(uid);
    progressQueue.current.reset();
    setLocalBubbleCrop(null);
    clearPendingReadingPlaces(profileToClear);
    clearProfileStorage(progressStorage(), profileToClear, PROFILE_STORAGE_KEYS);
    forgetAllUnsavedConversions(profileToClear);
    clearOwnKeys();
    clearMakers();
    offlineOperation.current?.abort();
    await clearProfileCaches(profileToClear);
    await deleteProfileComics(profileToClear);
    if (hydratedProfileIdRef.current !== profileToClear || (auth.currentUser?.uid ?? null) !== uid) return;
    setOfflineCatalog({ profile: profileToClear, items: [] });
    setCustomSeries([]);
    setCustomChaptersBySeries({});
    setLocalIslandItems([]);
    setLocalBookmarks([]);
    setStudyLanguage('');
    setStudyPlan(loadStudyPlan(window.localStorage, profileToClear));
    setLibraryDataVersion((version) => version + 1);
    if (!user) {
      setSettings({ ...DEFAULT_SETTINGS });
      setLocalProgressMap({});
    }
  }, [activeProfileId, user, clearProfileImportFiles]);

  const handleDeleteAccountAndCloudData = useCallback(async () => {
    if (!user) return;
    const uid = user.uid;
    // 1. Google must confirm the reader first. If that fails after the data is gone, an empty account stays.
    try {
      await confirmWithGoogle();
    } catch {
      throw new Error('Google could not confirm that it is you. Nothing was deleted. Please try again.');
    }
    setIsUploadModalOpen(false);
    assertFirebaseAccount(uid);
    // 2. Confirm the private import files can be cleared before deleting the account's data.
    await clearProfileImportFiles(uid);
    assertFirebaseAccount(uid);
    offlineOperation.current?.abort();
    // A reading place that still waits to be saved would come back after the deletion
    progressQueue.current.reset();
    // 3. Delete uploaded comics and all user-owned Firestore documents while still authenticated
    try {
      await deleteAllUploadedComicFiles();
      assertFirebaseAccount(uid);
      await deleteAllUserCloudData(uid);
    } catch (err) {
      console.error('Account deletion stopped:', err);
      throw new Error('Some of your data could not be deleted, so your account is still there. Check your connection and try again.');
    }
    // 4. Wipe the remaining device-local profile storage and caches for this UID.
    setLocalBubbleCrop(null);
    clearPendingReadingPlaces(uid);
    clearProfileStorage(progressStorage(), uid, PROFILE_STORAGE_KEYS);
    await clearProfileCaches(uid);
    await deleteProfileComics(uid);
    // 5. Permanently delete the Firebase Auth account
    assertFirebaseAccount(uid);
    if (!STORE_BUILD) window.sessionStorage.setItem(ACCOUNT_DELETED_KEY, '1');
    try {
      await deleteCurrentAuthUser();
    } catch (err) {
      window.sessionStorage.removeItem(ACCOUNT_DELETED_KEY);
      throw err;
    }
    // 6. Switch active profile cleanly to Guest
    setLastActiveProfileId(window.localStorage, GUEST_PROFILE_ID);
    if (STORE_BUILD) setActionNotice({ message: t('Your account and its data have been deleted.') });
  }, [user, clearProfileImportFiles]);

  const handleDeleteOwnSeries = useCallback(
    async (series: SeriesEntry) => {
      const slug = series.series_slug;
      try {
        if (user) {
          await deleteUploadedComicFiles(series.manifest_url);
          const removedShares = await deleteUserSeriesAndShares(user.uid, series);
          setCommunitySeries((prev) => prev.filter((s) => !removedShares.includes(s.series_slug)));
        }
        window.clearInterval(pollTimersRef.current[slug]);
        delete pollTimersRef.current[slug];
        setCloudSeries((prev) => prev.filter((s) => s.series_slug !== slug));
        setCustomSeries((prev) => prev.filter((s) => s.series_slug !== slug));
        setCustomChaptersBySeries(({ [slug]: _removed, ...rest }) => rest);
        for (const key of cloudChapterPanelsCacheRef.current.keys()) {
          if (key.startsWith(`${slug}::`)) cloudChapterPanelsCacheRef.current.delete(key);
        }
        offlineOperation.current?.abort();
        await clearSeriesCaches(slug, activeProfileId);
        await removeOfflineDownloads(activeProfileId, slug).catch(() => {});
        setOfflineCatalog((catalog) => catalog?.profile === activeProfileId
          ? { ...catalog, items: catalog.items.filter(({ series: saved }) => saved.series_slug !== slug) }
          : catalog);
        setActiveSeriesSlug((cur) => (cur === slug ? librarySeries[0]?.series_slug ?? '' : cur));
        setActionNotice({ message: t('Deleted {englishTitle}.', { englishTitle: series.english_title }) });
      } catch (err) {
        setActionNotice({
          message: err instanceof Error ? err.message : t('This comic could not be deleted. Please try again.'),
        });
      }
    },
    [user, activeProfileId, librarySeries]
  );

  const handleDeleteCommunitySeries = useCallback(
    async (seriesId: string) => {
      try {
        const removed = communitySeries.find((s) => s.series_slug === seriesId);
        await deleteCommunitySeriesAndChapters(seriesId);
        // An uploader keeps their private copy; a moderator removes the files too.
        if (removed && removed.created_by_uid !== user?.uid) {
          await deleteUploadedComicFiles(removed.manifest_url);
        }
        setCommunitySeries((prev) => prev.filter((s) => s.series_slug !== seriesId));
        setActionNotice({ message: t('The shared comic was removed.') });
      } catch (err) {
        setActionNotice({
          message:
            err instanceof Error ? err.message : t('Unable to delete this community upload.'),
        });
      }
    },
    [communitySeries, user]
  );

  const handleSubmitCommunityReport = useCallback(
    async (payload: {
      seriesId: string;
      seriesTitle: string;
      reason: CommunityReportReason;
      details: string;
    }) => {
      if (!user) {
        throw new Error('Sign in with Google to submit a report.');
      }
      const created = await submitCommunityReport({
        reporterUid: user.uid,
        seriesId: payload.seriesId,
        seriesTitle: payload.seriesTitle,
        reason: payload.reason,
        details: payload.details,
      });
      if (isAdmin) {
        setOpenReports((prev) => [created, ...prev]);
      }
    },
    [user, isAdmin]
  );

  const handleResolveModerationReport = useCallback(
    async (params: {
      report: CommunityReportEntry;
      action: 'remove-and-resolve' | 'resolve' | 'dismiss';
    }) => {
      const { report, action } = params;
      if (action === 'remove-and-resolve') {
        const manifestUrl = await loadCommunityManifestUrl(report.seriesId);
        await deleteUploadedComicFiles(manifestUrl);
        await deleteCommunitySeriesAndChapters(report.seriesId, {
          reportId: report.reportId,
          status: 'resolved',
          resolutionNote: 'Community upload removed by moderator.',
        });
        setCommunitySeries((prev) => prev.filter((s) => s.series_slug !== report.seriesId));
      } else {
        await resolveCommunityReport({
          reportId: report.reportId,
          status: action === 'dismiss' ? 'dismissed' : 'resolved',
          resolutionNote:
            action === 'dismiss' ? 'Reviewed and dismissed.' : 'Resolved by moderator.',
        });
      }
      setOpenReports((prev) => prev.filter((r) => r.reportId !== report.reportId));
      setActionNotice({
        message:
          action === 'remove-and-resolve'
            ? t('Removed "{seriesTitle}" and resolved report.', { seriesTitle: report.seriesTitle })
            : action === 'dismiss'
            ? t('Report dismissed.')
            : t('Report resolved.'),
      });
    },
    []
  );

  const activeSeriesTitle = activeSeries
    ? !settings.showOriginalJp && activeSeries.series_title_kana
      ? activeSeries.series_title_kana
      : activeSeries.series_title
    : '';

  const linkFoundNothing =
    allChapterSummaries.length === 0 && (activeScrapeJob?.status === 'error' || activeScrapeJob?.status === 'completed');
  const findingFirstChapter = activeScrapeJob?.status === 'running' && allChapterSummaries.length === 0;
  const activeChapterTitle = chapterData
    ? !settings.showOriginalJp && chapterData.title_kana
      ? chapterData.title_kana
      : chapterData.title
    : activeSeries && allChapterSummaries.length === 0
    ? comicName(activeSeries.english_title)
    : t('Loading chapter...');

  /** Words and sentences that were saved before their translation arrived, by ID. */
  const savedUntranslatedRef = useRef(new Map<string, { item: LanguageIslandItem; target: InspectionTarget }>());
  const completeSavedItemRef = useRef<(target: InspectionTarget, found: CachedWordTranslation) => void>(() => {});
  completeSavedItemRef.current = (target, found) => {
    const id = makeIslandItemId(target.kind, target.kana, target.lang);
    const saved = savedUntranslatedRef.current.get(id);
    if (!saved || !found.translation || saved.target.dialogue !== target.dialogue ||
      saved.target.studyText !== target.studyText || saved.target.translationLang !== target.translationLang) return;
    savedUntranslatedRef.current.delete(id);
    const item = {
      ...saved.item,
      translation: found.translation,
      originalJp: found.kanji || saved.item.originalJp,
      romaji: found.reading || saved.item.romaji,
      ...(found.dictionary && { dictionary: found.dictionary }),
    };
    const complete = (prev: LanguageIslandItem[]) => prev.map((it) => (it.id === id ? item : it));
    setLocalIslandItems(complete);
    if (!user || !profileReady) return;
    setCloudIslandItems(complete);
    void upsertCloudIslandItem(user.uid, item).catch(() => {});
  };

  /**
   * Translates the open word or sentence with the maker the reader chose. `again` asks that maker even
   * if a translation is already known.
   */
  const fetchTranslation = useCallback(async (target: InspectionTarget, again = false) => {
    const reqId = ++wordTranslateReqRef.current;
    const uid = auth.currentUser?.uid;
    const show = (change: Partial<InspectionTarget>) => {
      if (auth.currentUser?.uid !== uid || wordTranslateReqRef.current !== reqId) return;
      setInspectionTarget((prev) =>
        prev && prev.kind === target.kind && prev.kana === target.kana && prev.lang === target.lang
          ? {
              ...prev, translating: false, translationError: undefined,
              translationRequiresAuth: false, retryContextAfterSignIn: false, ...change,
            }
          : prev
      );
    };
    const showResult = (found: CachedWordTranslation) => {
      if (auth.currentUser?.uid !== uid) return;
      completeSavedItemRef.current(target, found);
      show({
        translation: found.translation,
        originalJp: found.kanji || target.originalJp,
        romaji: found.reading || target.romaji,
        googleTranslate: found.googleTranslate,
        dictionary: found.dictionary,
      });
    };

    const request = inspectionTranslationRequest(target, again);
    const cachedHit = cachedInspectionTranslation(target, again);
    if (cachedHit) {
      showResult(cachedHit);
      return;
    }

    show({ translating: true });
    try {
      showResult(await translateText(request, { refresh: again }));
    } catch (err) {
      show({
        translationError: err instanceof MakerError ? err.message : t('Translation unavailable right now.'),
        translationRequiresAuth: err instanceof SignInNeeded,
        retryContextAfterSignIn: err instanceof SignInNeeded && request.contextual === true,
      });
    }
  }, []);

  // Languages that could not be translated, until the reader opens another chapter, chooses another
  // translator, signs in or is back online
  const [failedLanguages, setFailedLanguages] = useState<string[]>([]);
  useEffect(() => {
    const tryAgain = () => setFailedLanguages((failed) => (failed.length > 0 ? [] : failed));
    tryAgain();
    window.addEventListener(TRANSLATOR_READY, tryAgain);
    return () => window.removeEventListener(TRANSLATOR_READY, tryAgain);
  }, [chapterDataSlug, chapterData?.chapter_id, comicShowTranslation, settings.readerLanguage, makers, user, isOnline]);

  const revealChapterScope = JSON.stringify([activeProfileId, activeSeriesSlug, currentChapterId, chapterDataSlug]);
  const revealChapterScopeRef = useRef(revealChapterScope);
  revealChapterScopeRef.current = revealChapterScope;

  const revealLineTranslation = async (panelId: string, lineIndex: number, line: DialogueEntry) => {
    if (!chapterData) return false;
    if (!needsTranslation(line, settings.readerLanguage)) return true;
    const uid = auth.currentUser?.uid;
    const result = await translateText({
      kind: 'sentence',
      text: line.original_jp || line.spaced_kana,
      sentenceJp: line.original_jp || line.spaced_kana,
      source: lineLanguage(line),
      target: settings.readerLanguage,
    });
    if (!result.translation.trim()) throw new MakerError('Translation unavailable right now.');
    const currentChapter = chapterDataRef.current;
    if (auth.currentUser?.uid !== uid || revealChapterScopeRef.current !== revealChapterScope ||
        !currentChapter || currentChapter.chapter_id !== chapterData.chapter_id) return false;
    // Keep concurrent updates to other lines and discard replies to a line that was edited or replaced.
    const panelIndex = currentChapter.panels.findIndex((panel) =>
      panel.panel_id === panelId && panel.dialogues[lineIndex] === line);
    if (panelIndex < 0) return false;
    const panel = currentChapter.panels[panelIndex];
    const dialogues = [...panel.dialogues];
    dialogues[lineIndex] = withTranslation(line, settings.readerLanguage, result.translation, result.googleTranslate);
    const panels = [...currentChapter.panels];
    panels[panelIndex] = { ...panel, dialogues };
    const next = { ...currentChapter, panels };
    chapterDataRef.current = next;
    setChapterData(next);
    setEditedChapter(chapterDataSlug, next, activeProfileId);
    return true;
  };

  const translatingOpenChapter = activeView === 'reader' && comicShowTranslation &&
    !settings.hideTranslationUntilTapped && Boolean(chapterData) &&
    chapterDataSlug === activeSeries?.series_slug && chapterData?.chapter_id === currentChapterId &&
    !chapterConverting && !splittingPanels;
  const canReadChapterWithAi = chapterData?.is_live_scraped && !chapterData.requires_purchase &&
    chapterData.source_uri && chapterDataSlug === activeSeries?.series_slug && chapterData.chapter_id === currentChapterId;

  // Each answer starts the next batch for the chapter the reader is viewing.
  useEffect(() => {
    if (!translatingOpenChapter || !chapterData) return;
    if (!isOnline && makers.translation !== 'device') return;
    if (STORE_BUILD && chapterData.local_ocr && !canAutoTranslatePrivateOcr(makers.translation)) return;
    if (!STORE_BUILD && makers.translation === 'kanapanel' && !(user && profileReady)) return;
    const reader = settings.readerLanguage;
    const chapterId = chapterData.chapter_id;
    const waiting = (chapter: ChapterData) => untranslatedLanguages(chapter, reader).filter((l) => !failedLanguages.includes(l));
    const [language] = waiting(chapterData);
    if (!language) return;
    let over = false;
    translateNextLines(chapterData, reader, language)
      .then((apply) => {
        const current = chapterDataRef.current;
        if (over || !current || current.chapter_id !== chapterId) return;
        const next = apply(current);
        chapterDataRef.current = next;
        setChapterData(next);
        setEditedChapter(chapterDataSlug, next, activeProfileId);
        const savedAt = allChapterSummaries.find((c) => c.chapter_id === chapterId)?.data_url ?? '';
        if (STORE_BUILD && savedAt.startsWith(DEVICE_PREFIX) && waiting(next).length === 0) {
          void import('./native/comicStore').then(({ replaceChapter }) => replaceChapter(next, savedAt)).catch(() => {});
        }
      })
      .catch((err: unknown) => {
        if (over) return;
        setFailedLanguages((failed) => [...failed, language]);
        // One message for a chapter. Free comics open without internet and without an account, so they say nothing
        if (failedLanguages.length > 0 || activeSeries?.is_gallery) return;
        setActionNotice({
          message: `${t('This chapter could not be translated.')} ${err instanceof MakerError ? t(err.message) : t('Please try again later.')}`,
          requiresAuth: err instanceof SignInNeeded,
        });
      });
    return () => {
      over = true;
    };
  }, [translatingOpenChapter, settings.readerLanguage, chapterData, chapterDataSlug, failedLanguages, activeSeries, user, profileReady, activeProfileId, allChapterSummaries, isOnline, makers.translation]);

  const warmedTranslation = useRef('');
  const readingProgress = progressBySeries[chapterDataSlug];
  const nearingNextChapter = readingProgress?.lastChapterId === currentChapterId &&
    isNearChapterEnd(readingProgress?.panelNumber ?? 0, chapterData?.panels.length ?? 0);

  // Only the opening batch of the next chapter is warmed, after the reader has reached the end.
  useEffect(() => {
    if (!translatingOpenChapter || !nearingNextChapter || !nextChapter || !isOnline ||
      !user || !profileReady || makers.translation !== 'kanapanel' || document.hidden) return;

    const slug = chapterDataSlug;
    const reader = settings.readerLanguage;
    const id = nextChapter.chapter_id;
    const key = JSON.stringify([activeProfileId, slug, id, reader]);
    if (warmedTranslation.current === key) return;

    let cancelled = false;
    const warm = async () => {
      const chapter = customChapters[id] ?? getCachedChapterSync(slug, id, activeProfileId) ??
        await getCachedChapter(slug, id, activeProfileId) ??
        (nextChapter.data_url ? await fetchChapterAndCache(slug, nextChapter, activeProfileId) : null);
      if (cancelled || !chapter || chapter.requires_purchase || warmedTranslation.current === key) return;
      const [source] = untranslatedLanguages(chapter, reader);
      if (!source) return;
      warmedTranslation.current = key;
      const apply = await translateNextLines(chapter, reader, source);
      if (!cancelled) {
        const current = getCachedChapterSync(slug, id, activeProfileId) ?? chapter;
        setEditedChapter(slug, apply(current), activeProfileId);
      }
    };
    void warm().catch(() => {}); // The regular translation path can retry when the next chapter opens.
    return () => { cancelled = true; };
  }, [translatingOpenChapter, nearingNextChapter, nextChapter, isOnline, user, profileReady,
    makers.translation, chapterDataSlug, settings.readerLanguage, activeProfileId, customChapters, fetchChapterAndCache]);

  // A rejected request can resume once after a successful sign-in from this inspection.
  const handleInspectionSignIn = useCallback(async () => {
    const target = inspectionTarget;
    const requestId = wordTranslateReqRef.current;
    const previousUid = auth.currentUser?.uid;
    const signedIn = await handleGoogleSignIn();
    if (!target?.translationRequiresAuth || !signedIn || auth.currentUser?.uid !== signedIn.uid ||
        (previousUid && previousUid !== signedIn.uid) || wordTranslateReqRef.current !== requestId) return;

    if (target.retryContextAfterSignIn) {
      void fetchTranslation(target, true);
      return;
    }
    if (target.kind === 'word') {
      const cached = cachedInspectionTranslation(target);
      const dictHit = target.lang === JAPANESE && target.translationLang === ENGLISH
        ? lookupWordGloss(target.kana)
        : { gloss: '', kanji: '' };
      const resolved = cached?.translation || dictHit.gloss;
      if (resolved) {
        setInspectionTarget((prev) => prev === target ? {
          ...prev,
          translation: resolved,
          originalJp: cached?.kanji || dictHit.kanji || prev.originalJp,
          romaji: cached?.reading || prev.romaji,
          googleTranslate: cached?.googleTranslate,
          dictionary: cached?.dictionary,
          translating: false,
          translationError: undefined,
          translationRequiresAuth: false,
        } : prev);
        return;
      }
    } else if (target.contextSentenceTranslation) {
      setInspectionTarget((prev) => prev === target ? {
        ...prev,
        translation: target.contextSentenceTranslation || prev.translation,
        translationError: undefined,
        translationRequiresAuth: false,
      } : prev);
      return;
    }
    void fetchTranslation(target);
  }, [inspectionTarget, handleGoogleSignIn, fetchTranslation]);

  // On-demand single-doc saved check when inspecting a word/sentence (avoids loading all Island docs)
  const checkIslandSavedOnDemand = useCallback(
    (kind: 'word' | 'sentence', kana: string, lang: string) => {
      if (!user || !profileReady) return;
      const id = makeIslandItemId(kind, kana, lang);
      if (savedItemIds.has(id) || checkedCloudIslandIdsRef.current.has(id)) return;
      checkedCloudIslandIdsRef.current.add(id);
      void checkCloudIslandItemExists(user.uid, id)
        .then((existsInCloud) => {
          if (existsInCloud) {
            setKnownCloudSavedIds((prev) => {
              const next = new Set(prev);
              next.add(id);
              return next;
            });
          }
        })
        .catch(() => {});
    },
    [user, profileReady, savedItemIds]
  );

  const handleInspectWord = useCallback(
    (word: LineWord, dialogue: DialogueEntry, islandItem?: LanguageIslandItem) => {
      ++wordTranslateReqRef.current;
      count('feature used', { feature: 'word' });
      const lang = lineLanguage(dialogue);
      const translationLang = settings.readerLanguage;
      const target: InspectionTarget = {
        kind: 'word',
        kana: word.kana,
        originalJp: word.surface || word.kana,
        romaji: word.romaji,
        studyText: word.surface || word.kana,
        dialogue,
        pronunciation: word.pronunciation,
        dictionaryForm: word.dictionaryForm,
        partOfSpeech: word.partOfSpeech,
        translation: '',
        lang,
        translationLang,
        seriesTitle: islandItem?.seriesTitle ?? (activeSeries?.english_title || activeSeriesTitle),
        chapterTitle: islandItem?.chapterTitle ?? activeChapterTitle,
        ...(islandItem && islandSourceFields(islandItem)),
        contextSentenceKana: dialogue.spaced_kana,
        contextSentenceJp: dialogue.original_jp,
        contextSentenceTranslation: lineTranslation(dialogue, translationLang),
      };
      if (!user && !STORE_BUILD) {
        setInspectionTarget({
          ...target,
          translationError: t('Sign in with Google to translate words.'),
          translationRequiresAuth: true,
        });
        return;
      }

      checkIslandSavedOnDemand('word', word.kana, lang);
      let known = cachedInspectionTranslation(target);
      // The words that comics and the app come with are explained in English
      if (word.gloss && translationLang === ENGLISH) {
        known = { translation: word.gloss, kanji: word.surface || '' };
      }
      const nextTarget: InspectionTarget = known
        ? {
            ...target,
            translation: known.translation,
            originalJp: known.kanji || target.originalJp,
            romaji: known.reading || target.romaji,
            googleTranslate: known.googleTranslate,
            dictionary: known.dictionary,
          }
        : { ...target, translating: true };
      setInspectionTarget(nextTarget);
      if (!known) void fetchTranslation(nextTarget);
    },
    [user, settings.readerLanguage, activeSeries, activeSeriesTitle, activeChapterTitle, fetchTranslation, checkIslandSavedOnDemand]
  );

  const handleInspectSentence = useCallback(
    (dialogue: DialogueEntry) => {
      ++wordTranslateReqRef.current;
      const lang = lineLanguage(dialogue);
      const translationLang = settings.readerLanguage;
      const translation = lineTranslation(dialogue, translationLang);
      const panel = chapterData?.panels.find((p) => p.dialogues.includes(dialogue));
      const bubbleIndex = panel ? panel.dialogues.indexOf(dialogue) : -1;
      const source = islandSourceFields({
        sourceSeriesSlug: activeSeries?.series_slug || chapterDataSlug,
        sourceChapterId: chapterData?.chapter_id,
        sourcePanelId: panel?.panel_id,
        sourcePageNumber: panel?.page_number,
        sourceBubbleIndex: bubbleIndex >= 0 ? bubbleIndex : undefined,
      });
      const target: InspectionTarget = {
        kind: 'sentence',
        kana: lineToSave(dialogue),
        originalJp: dialogue.original_jp,
        romaji: lineRomanization(dialogue),
        studyText: dialogue.original_jp || dialogue.spaced_kana,
        dialogue,
        pronunciation: dialogue.pronunciation,
        translation,
        lang,
        translationLang,
        seriesTitle: activeSeries?.english_title || activeSeriesTitle,
        chapterTitle: activeChapterTitle,
        ...source,
      };
      if (!user && !STORE_BUILD) {
        setInspectionTarget({
          ...target,
          translation: '',
          translationError: t('Sign in with Google to view sentence translations.'),
          translationRequiresAuth: true,
          contextSentenceTranslation: translation,
        });
        return;
      }

      checkIslandSavedOnDemand('sentence', target.kana, lang);
      setInspectionTarget(target);
      if (needsTranslation(dialogue, translationLang)) void fetchTranslation(target);
    },
    [user, settings.readerLanguage, activeSeries, activeSeriesTitle, activeChapterTitle, chapterData, chapterDataSlug, fetchTranslation, checkIslandSavedOnDemand]
  );

  const islandSourceLine = (item: LanguageIslandItem) =>
    item.sourceSeriesSlug === chapterDataSlug ? islandSourceDialogue(item, chapterData) : undefined;

  const handleInspectIslandItem = (item: LanguageIslandItem, dialogue: DialogueEntry) => {
    ++wordTranslateReqRef.current;
    const lang = lineLanguage(dialogue);
    const studyText = item.originalJp || item.kana;
    const answer = islandStudyTranslation(item, dialogue, settings.readerLanguage);
    const target: InspectionTarget = {
      ...islandSourceFields(item),
      kind: item.kind,
      kana: item.kana,
      originalJp: studyText,
      romaji: item.romaji || lineRomanization(dialogue),
      studyText,
      dialogue,
      pronunciation: dialogue.pronunciation,
      translation: answer.text,
      translationLang: answer.lang,
      lang,
      dictionary: item.dictionary,
      seriesTitle: item.seriesTitle,
      chapterTitle: item.chapterTitle,
    };
    if (!target.translation && !user && !STORE_BUILD) {
      setInspectionTarget({
        ...target,
        translationError: item.kind === 'word'
          ? t('Sign in with Google to translate words.')
          : t('Sign in with Google to view sentence translations.'),
        translationRequiresAuth: true,
      });
      return;
    }
    setInspectionTarget(target);
    if (!target.translation && (target.kind === 'word' || needsTranslation(dialogue, target.translationLang))) {
      void fetchTranslation(target);
    }
  };

  /** Keeps a corrected chapter on this device, in the account and in the open reader. */
  const saveEditedChapter = useCallback(
    async (next: ChapterData, sync = true) => {
      const slug = activeSeries?.series_slug || chapterDataSlug || 'chapter';
      if (chapterDataRef.current?.chapter_id === next.chapter_id) {
        setChapterData(next);
        setChapterDataSlug(slug);
      }
      addCustomChapters(slug, [next]);
      setEditedChapter(slug, next, activeProfileId);
      const savedDataUrl = allChapterSummaries.find((c) => c.chapter_id === next.chapter_id)?.data_url ?? '';
      if (STORE_BUILD && savedDataUrl.startsWith(DEVICE_PREFIX)) {
        void import('./native/comicStore')
          .then(({ replaceChapter }) => replaceChapter(next, savedDataUrl))
          .catch(() => {});
      }
      const saved = !sync || await saveChapterToAccount(next, savedDataUrl);
      if (!saved) setActionNotice({ message: t('The correction could not be saved to your account.') });
    },
    [activeSeries, activeProfileId, addCustomChapters, allChapterSummaries, chapterDataSlug, saveChapterToAccount]
  );

  const inspectedDialogue = inspectionTarget?.dialogue;
  const wordBoundaryLocation = useMemo(() => {
    const chapter = chapterDataRef.current;
    if (!chapter || !inspectedDialogue) return null;
    for (const panel of chapter.panels) {
      const lineIndex = panel.dialogues.indexOf(inspectedDialogue);
      if (lineIndex >= 0) return { chapterId: chapter.chapter_id, panelId: panel.panel_id, lineIndex };
    }
    return null;
  }, [inspectedDialogue]);

  const handleSaveWordBoundaries = useCallback(
    (boundaries: readonly number[] | undefined) => {
      const chapter = chapterDataRef.current;
      if (!chapter || !wordBoundaryLocation || !inspectedDialogue) return;
      const { chapterId, panelId, lineIndex } = wordBoundaryLocation;
      const panelIndex = chapter.panels.findIndex((panel) => panel.panel_id === panelId);
      const panel = chapter.panels[panelIndex];
      const line = panel?.dialogues[lineIndex];
      if (chapter.chapter_id !== chapterId || !line || line.original_jp !== inspectedDialogue.original_jp ||
          line.spaced_kana !== inspectedDialogue.spaced_kana || lineLanguage(line) !== lineLanguage(inspectedDialogue)) {
        setActionNotice({ message: t('The line changed. Open it again to fix its words.') });
        return;
      }
      const next = editDialogueWordBoundaries(chapter, panelIndex, lineIndex, boundaries);
      if (next !== chapter) {
        chapterDataRef.current = next;
        const slug = activeSeries?.series_slug || chapterDataSlug || 'chapter';
        saveLocalWordBoundaryCorrection(window.localStorage, activeProfileId, slug, next, panelId, lineIndex);
        setLightboxState((open) => open?.panel.panel_id === panelId ? { ...open, panel: next.panels[panelIndex] } : open);
        void saveEditedChapter(next, !activeSeries?.is_gallery);
      }
      ++wordTranslateReqRef.current;
      setInspectionTarget(null);
    },
    [activeProfileId, activeSeries, chapterDataSlug, inspectedDialogue, saveEditedChapter, wordBoundaryLocation]
  );

  const handleOpenEditDialogue = useCallback(
    (panel: PanelData, lineIndex: number) => {
      const currentPanel = chapterData?.panels.find((p) => p.panel_id === panel.panel_id);
      const line = currentPanel?.dialogues[lineIndex];
      if (!currentPanel || !line) return;
      const lang = lineLanguage(line);
      setDialogueEditor({
        mode: 'edit',
        panelId: currentPanel.panel_id,
        lineIndex,
        initialText: line.original_jp,
        initialReading: line.spaced_kana,
        lang,
        speakerId: line.speaker_id ?? '',
        bbox: line.bbox,
        position: lineIndex + 1,
        lineCount: currentPanel.dialogues.length,
        conflictText: line.edit_conflict ? (line.conflict_original_jp ?? '') : undefined,
        wasSaved: savedItemIds.has(makeIslandItemId('sentence', lineToSave(line), lang)),
      });
    },
    [chapterData, savedItemIds]
  );

  const handleOpenAddDialogue = useCallback(
    (panel: PanelData, bbox?: NormalizedBox2D) => {
      const currentPanel = chapterData?.panels.find((p) => p.panel_id === panel.panel_id);
      if (!chapterData || !currentPanel) return;
      setDialogueEditor({
        mode: 'add',
        panelId: currentPanel.panel_id,
        initialText: '',
        initialReading: '',
        lang: comicLanguage || JAPANESE,
        speakerId: '',
        bbox: bbox ?? [300, 250, 500, 750],
        position: currentPanel.dialogues.length + 1,
        lineCount: currentPanel.dialogues.length,
      });
    },
    [chapterData, comicLanguage]
  );

  const handleSaveDialogueEditor = useCallback(
    async (values: DialogueEditorValues) => {
      const target = dialogueEditor;
      const current = chapterDataRef.current;
      if (!target || !current) return;
      const panelIndex = current.panels.findIndex((p) => p.panel_id === target.panelId);
      if (panelIndex < 0) {
        setDialogueEditor(null);
        return;
      }
      let next = current;
      if (target.mode === 'edit' && target.lineIndex !== undefined) {
        const result = editDialogueLine(current, panelIndex, target.lineIndex, values.originalJp, {
          spacedKana: values.spacedKana,
          speakerId: values.speakerId,
          bbox: values.bbox,
          now: Date.now(),
        });
        next = result.chapter;
        if (target.lineIndex !== values.position - 1) {
          next = moveDialogueLine(next, panelIndex, target.lineIndex, values.position - 1, Date.now());
        }
        if (result.orphanedItemId && savedItemIds.has(result.orphanedItemId)) {
          setActionNotice({ message: t('The corrected line is saved. The older saved study item was kept.') });
        }
      } else if (target.mode === 'add') {
        const result = addDialogueLine(current, panelIndex, {
          originalJp: values.originalJp,
          spacedKana: values.spacedKana,
          lang: values.lang,
          speakerId: values.speakerId,
          bbox: values.bbox,
          index: values.position - 1,
          now: Date.now(),
        });
        next = result.chapter;
      }
      setDialogueEditor(null);
      if (next !== current) await saveEditedChapter(next);
    },
    [dialogueEditor, savedItemIds, saveEditedChapter]
  );

  const handleToggleSaveInspection = useCallback(
    (target: InspectionTarget) => {
      const id = makeIslandItemId(target.kind, target.kana, target.lang);
      const alreadySaved = savedItemIds.has(id);
      if (!alreadySaved) count('feature used', { feature: 'save-word' });
      const cleanItem = {
        kind: target.kind,
        kana: target.kana,
        originalJp: target.originalJp,
        romaji: target.romaji,
        translation: target.translation || '',
        ...(target.dictionary && { dictionary: target.dictionary }),
        ...islandLanguages(target.lang, target.translationLang),
        seriesTitle: target.seriesTitle,
        chapterTitle: target.chapterTitle,
        ...islandSourceFields(target),
      };
      if (alreadySaved || cleanItem.translation) savedUntranslatedRef.current.delete(id);
      else savedUntranslatedRef.current.set(id, { item: { ...cleanItem, id, savedAt: Date.now() }, target });

      if (user && profileReady) {
        if (alreadySaved) {
          setCloudIslandItems((prev) => removeIslandItem(prev, id));
          setKnownCloudSavedIds((prev) => {
            const next = new Set(prev);
            next.delete(id);
            return next;
          });
          setCloudIslandCounts((prev) =>
            prev
              ? {
                  all: Math.max(0, prev.all - 1),
                  word: target.kind === 'word' ? Math.max(0, prev.word - 1) : prev.word,
                  sentence: target.kind === 'sentence' ? Math.max(0, prev.sentence - 1) : prev.sentence,
                }
              : prev
          );
          void deleteCloudIslandItem(user.uid, id).catch(() => {});
          setLocalIslandItems((prev) => removeIslandItem(prev, id)); // It may still wait to be uploaded
        } else {
          const savedAt = Date.now();
          const nextItem: LanguageIslandItem = { ...cleanItem, id, savedAt };
          if (islandFilter === 'all' || islandFilter === target.kind) {
            setCloudIslandItems((prev) => [nextItem, ...prev.filter((it) => it.id !== id)]);
          }
          setKnownCloudSavedIds((prev) => {
            const next = new Set(prev);
            next.add(id);
            return next;
          });
          checkedCloudIslandIdsRef.current.add(id);
          setCloudIslandCounts((prev) =>
            prev
              ? {
                  all: prev.all + 1,
                  word: target.kind === 'word' ? prev.word + 1 : prev.word,
                  sentence: target.kind === 'sentence' ? prev.sentence + 1 : prev.sentence,
                }
              : prev
          );
          void upsertCloudIslandItem(user.uid, { ...cleanItem, id, savedAt }).catch(() => {
            setCloudIslandItems((prev) => removeIslandItem(prev, id));
            setKnownCloudSavedIds((prev) => new Set([...prev].filter((known) => known !== id)));
            setCloudIslandCounts((prev) =>
              prev
                ? { ...prev, all: Math.max(0, prev.all - 1), [target.kind]: Math.max(0, prev[target.kind] - 1) }
                : prev
            );
            setActionNotice({ message: t('Could not save {kana}. Try again.', { kana: target.kana }) });
          });
        }
        return;
      }

      setLocalIslandItems((prev) => {
        if (prev.some((it) => it.id === id)) {
          return removeIslandItem(prev, id);
        }
        return upsertIslandItem(prev, cleanItem);
      });
    },
    [savedItemIds, user, profileReady, islandFilter]
  );

  const handleRemoveIslandItem = useCallback(
    (id: string) => {
      savedUntranslatedRef.current.delete(id);
      if (user && profileReady) {
        const targetItem = cloudIslandItems.find((it) => it.id === id);
        setCloudIslandItems((prev) => removeIslandItem(prev, id));
        setKnownCloudSavedIds((prev) => {
          const next = new Set(prev);
          next.delete(id);
          return next;
        });
        if (targetItem) {
          setCloudIslandCounts((prev) =>
            prev
              ? {
                  all: Math.max(0, prev.all - 1),
                  word: targetItem.kind === 'word' ? Math.max(0, prev.word - 1) : prev.word,
                  sentence:
                    targetItem.kind === 'sentence' ? Math.max(0, prev.sentence - 1) : prev.sentence,
                }
              : prev
          );
        }
        void deleteCloudIslandItem(user.uid, id).catch(() => {});
      }
      setLocalIslandItems((prev) => removeIslandItem(prev, id));
    },
    [user, profileReady, cloudIslandItems]
  );

  const savedChapters = useMemo(() => new Set(offlineDownloads
    .filter(({ series }) => series.series_slug === activeSeries?.series_slug)
    .map(({ summary }) => summary.chapter_id)), [offlineDownloads, activeSeries?.series_slug]);
  const offlineImages = useOfflineImages(activeProfileId, chapterDataSlug, chapterData?.chapter_id ?? '', offlineDownloads);
  const canSaveWholeComic = !cloudChaptersHasMore &&
    allChapterSummaries.length > 1 &&
    allChapterSummaries.length >= (activeSeries?.chapter_count ?? 0);
  const comicSaved = canSaveWholeComic &&
    allChapterSummaries.every(({ chapter_id }) => savedChapters.has(chapter_id));

  const toggleDownload = async (wholeComic: boolean, remove: boolean) => {
    if (!activeSeries || !chapterData || offlineOperation.current) return;
    const slug = activeSeries.series_slug;
    if (chapterDataSlug !== slug || chapterData.chapter_id !== currentChapterId) return;
    const controller = new AbortController();
    const { signal } = controller;
    offlineOperation.current = controller;
    setOfflineError(false);
    setOfflineProgress(t('Working…'));
    try {
      if (remove) {
        await removeOfflineDownloads(activeProfileId, slug, wholeComic ? undefined : chapterData.chapter_id);
      } else {
        const chapters = allChapterSummaries.filter((summary) => !savedChapters.has(summary.chapter_id) &&
          (wholeComic || summary.chapter_id === chapterData.chapter_id));
        for (const [index, summary] of chapters.entries()) {
          signal.throwIfAborted();
          setOfflineProgress(t('Saving chapter {chapterNumber} of {total}…', { chapterNumber: index + 1, total: chapters.length }));
          const chapter = summary.chapter_id === chapterData.chapter_id
            ? chapterData
            : customChapters[summary.chapter_id] ?? await loadLatestChapter(activeSeries, summary) ??
              await fetchChapterAndCache(slug, summary, activeProfileId);
          await saveOfflineChapter(activeProfileId, activeSeries, summary, chapter, resolveMediaUrl, signal);
        }
      }
    } catch {
      if (!signal.aborted && hydratedProfileIdRef.current === activeProfileId) setOfflineError(true);
    } finally {
      try {
        const items = await listOfflineDownloads(activeProfileId);
        if (hydratedProfileIdRef.current === activeProfileId) setOfflineCatalog({ profile: activeProfileId, items });
      } catch {
        if (!signal.aborted && hydratedProfileIdRef.current === activeProfileId) setOfflineError(true);
      }
      offlineOperation.current = null;
      setOfflineProgress('');
    }
  };

  const offlineDownload = activeSeries && chapterData?.chapter_id === currentChapterId && chapterDataSlug === activeSeries.series_slug &&
    !chapterData.requires_purchase && !isPublisherComic(activeSeries) && !activeSeries.is_community &&
    !(STORE_BUILD && isInApp(activeSeries.manifest_url)) ? {
      chapterSaved: savedChapters.has(chapterData.chapter_id),
      comicSaved,
      canSaveWholeComic,
      online: isOnline,
      progress: offlineProgress,
      error: offlineError,
      onToggle: (wholeComic: boolean, remove: boolean) => void toggleDownload(wholeComic, remove),
      onCancel: () => offlineOperation.current?.abort(),
    } : undefined;

  const inspectionIsSaved = inspectionTarget
    ? savedItemIds.has(makeIslandItemId(inspectionTarget.kind, inspectionTarget.kana, inspectionTarget.lang))
    : false;

  const studyLanguages = useMemo(() => [...new Set([
    ...gallery.map(comic => comic.language),
    ...allSeries.flatMap(comic => comic.language && comic.language !== UNKNOWN_LANGUAGE ? [comic.language] : []),
  ])], [allSeries]);
  const appOptions = {
    signedIn: Boolean(user),
    online: isOnline,
    appearance,
    onAppearanceChange: updateAppearance,
    studyLanguage,
    studyLanguages,
    onStudyLanguageChange: updateStudyLanguage,
    studyPlan,
    onStudyPlanChange: updateStudyPlan,
  };

  const currentChapterIsRead = currentChapterId
    ? isChapterRead(activeReadChapters, currentChapterId)
    : false;

  return (
    <OfflineImages.Provider value={offlineImages}>
    <div
      className="min-h-dvh flex flex-col"
      style={{
        backgroundColor: 'var(--reader-bg)',
        color: 'var(--reader-text)',
      }}
    >
      {/* Top bar. The pages stay in the middle whatever stands at the right. On a phone they are at the bottom. */}
      <header
        ref={trackHeaderHeight}
        inert={labCoversScreen}
        className={`sticky top-0 z-30 min-h-[var(--ui-nav-height)] border-b px-3 sm:px-6 items-center justify-between gap-x-3 max-w-full ${inlineNavigation ? 'grid grid-cols-[minmax(0,1fr)_minmax(0,max-content)_minmax(0,1fr)]' : 'flex'}`}
        style={{
          backgroundColor: 'var(--reader-bg)',
          borderColor: 'var(--reader-border)',
          paddingTop: 'env(safe-area-inset-top, 0px)',
        }}
      >
        <Button variant="unstyled"
          type="button"
          onClick={() => {
            setActiveView('reader');
            window.scrollTo({ top: 0, behavior: readingScrollBehavior() });
          }}
          className="text-base sm:text-lg font-bold ltr:tracking-tight min-w-0 text-start min-h-[48px] flex items-center gap-2.5 sm:justify-self-start"
        >
          {!STORE_BUILD && <img src="/icon.png" alt="" className="w-[32px] h-[32px] shrink-0 rounded-md" />}
          <span className="block truncate">KanaPanel</span>
        </Button>

        <nav aria-label={t('Primary navigation')} className={`${inlineNavigation ? 'flex' : 'hidden'} min-w-0 items-center justify-center gap-[var(--ui-space-small)] text-base font-semibold`}>
          {(
            [
              ['reader', t('Reader')],
              ['gallery', t('My comics')],
              // The store app keeps KanaPanel's free comics inside My comics.
              ...(!STORE_BUILD ? [['library', t('Library')] as const] : []),
              ['island', islandBadgeCount > 0 ? t('Language Island ({count})', { count: islandBadgeCount }) : t('Language Island')],
            ] as const
          ).map(([view, label]) => {
            const active = activeView === view;
            return (
              <Button variant="unstyled"
                key={view}
                type="button"
                onClick={() => setActiveView(view)}
                aria-current={active ? 'page' : undefined}
                className={`min-h-[48px] en:whitespace-nowrap shrink-0 border-b-2 transition-colors tabular-nums ${
                  active ? '' : 'opacity-75 hover:opacity-100'
                }`}
                style={{ borderBottomColor: active ? 'var(--reader-accent)' : 'transparent' }}
              >
                {label}
              </Button>
            );
          })}
        </nav>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0 sm:justify-self-end">
          {activeView === 'island' && <div ref={setIslandHeaderActions} className="empty:hidden" />}
          {(activeView === 'gallery' || activeView === 'library') && <div ref={setGalleryHeaderActions} className="empty:hidden" />}

          <Button variant="unstyled"
            type="button"
            onClick={() => setOptionsOpen('menu')}
            aria-label={t('Options')}
            className={`min-h-[48px] min-w-[48px] rounded-xl border-2 text-base font-bold flex items-center justify-center gap-2 en:whitespace-nowrap shrink-0 ${
              inlineNavigation ? 'px-0 xl:px-3' : 'px-0'
            } ${
              hideDrawerButton
            }`}
            style={{ borderColor: 'var(--reader-border)', backgroundColor: 'var(--reader-surface)' }}
          >
            <SlidersHorizontal className="size-[20px] shrink-0" aria-hidden="true" />
            <span className={inlineNavigation ? 'hidden xl:inline' : 'hidden'}>{t('Options')}</span>
          </Button>

          {user ? (
            <Button variant="unstyled"
              key="account"
              type="button"
              data-testid="account-btn"
              onClick={() => setAccountMenuOpen(true)}
              aria-label={t('Account: {name}', { name: user.displayName || user.email || t('Signed in') })}
              aria-haspopup="dialog"
              aria-expanded={accountMenuOpen}
              className="min-h-[48px] min-w-[48px] rounded-full border-2 overflow-hidden flex items-center justify-center shrink-0"
              style={{ borderColor: 'var(--reader-border)', backgroundColor: 'var(--reader-surface)' }}
            >
              {user.photoURL ? (
                <img src={user.photoURL} alt="" referrerPolicy="no-referrer" className="w-[44px] h-[44px] object-cover" />
              ) : (
                <UserRound className="size-[22px]" aria-hidden="true" />
              )}
            </Button>
          ) : !authReady ? null : (
            <Button
              key="sign-in"
              type="button"
              onClick={() => void handleGoogleSignIn()}
              aria-label={t('Sign in with Google')}
              className="en:whitespace-nowrap shrink-0"
            >
              <LogIn aria-hidden="true" />
              <span>{t('Sign in')}</span>
            </Button>
          )}
        </div>
      </header>

      {/* Keep action messages reachable during a sheet. Announce passive status without covering the form. */}
      {createPortal(
        <div id={NOTICE_ID}>
          <Status as="span" className="sr-only" data-testid="action-notice-status">
            {noticeText && t(noticeText)}
          </Status>
          {notice && (
            <div
              data-testid="action-notice-banner"
              className={`fixed z-[60] inset-x-2 [body:has([role=dialog])_&]:end-[76px] [body:has([role=dialog])_&]:top-2 rounded-2xl border-2 p-3 shadow-lg sm:max-w-xl sm:mx-auto ${
                labCoversScreen ? 'top-2' : notice.failedConversion
                  ? 'bottom-[calc(max(var(--tab-bar-height,0px),env(safe-area-inset-bottom,0px))+0.5rem)] [body:has([role=dialog])_&]:bottom-auto'
                  : 'top-16'
              } ${passiveOfflineNotice ? '[body:has([aria-modal=true])_&]:hidden' : ''}`}
              style={{
                backgroundColor: 'var(--reader-surface)',
                borderColor: 'var(--reader-text)',
                color: 'var(--reader-text)',
                marginTop: 'env(safe-area-inset-top, 0px)',
              }}
            >
              <div className="flex items-start gap-2">
                <p aria-hidden="true" className="flex-1 min-w-0 self-center text-base font-bold leading-snug break-words">{t(notice.message)}</p>
                <IconButton variant="unstyled"
                  type="button"
                  onClick={dismissNotice}
                  aria-label={t('Close message')}
                  className="min-h-[48px] min-w-[48px] rounded-xl border flex items-center justify-center shrink-0"
                  style={{ borderColor: 'var(--reader-border)' }}
                >
                  <X className="w-5 h-5" aria-hidden="true" />
                </IconButton>
              </div>
              {notice.goTo && (
                <Button variant="primary"
                  type="button"
                  data-testid="action-notice-go-btn"
                  onClick={() => {
                    const place = notice.goTo!;
                    const storage = progressStorage();
                    const pending = pendingReadingPlaces(storage, activeProfileId).get(place.seriesSlug);
                    if (pending) settleReadingPlace(storage, activeProfileId, pending, false, place);
                    else rememberReadingRevision(storage, activeProfileId, place.seriesSlug, place);
                    locallyEditedProgressSlugsRef.current.delete(place.seriesSlug);
                    conflictedProgressSlugsRef.current.delete(place.seriesSlug);
                    lastCloudProgressRef.current[place.seriesSlug] = place;
                    dismissNotice();
                    handleJumpToBookmark({
                      seriesSlug: place.seriesSlug,
                      chapterId: place.lastChapterId,
                      panelId: place.panelId ?? '',
                    });
                  }}
                  className="mt-2"
                >
                  {t('Go there')}
                </Button>
              )}
              {notice.newVersion && (
                <Button variant="primary" type="button" data-testid="new-version-btn" onClick={() => window.location.reload()} className="mt-2">
                  {t('Reload')}
                </Button>
              )}
              {notice.requiresAuth && !user && (
                <Button variant="primary"
                  type="button"
                  data-testid="action-notice-signin-btn"
                  onClick={() => void handleGoogleSignIn()}
                  className="mt-2"
                >
                  <LogIn aria-hidden="true" />
                  {t('Sign in')}
                </Button>
              )}
            </div>
          )}
        </div>,
        document.body
      )}

      {/* Main Content (with bottom safe padding for fixed mobile tab bar) */}
      <main className={`flex-1 w-full max-w-full min-w-0 ${inPanelLab && !labCoversScreen ? 'pb-0 flex flex-col min-h-0' : 'pb-[max(5rem,var(--tab-bar-height,0px))] sm:pb-0'}`}>
        {showSetup && authReady && (STORE_BUILD || (user && profileReady)) && activeView === 'reader' && !chapterData && (
          <div className="px-3 pt-4">
            <SetupWizard
              key={activeProfileId}
              appearance={appearance}
              theme={settings.theme}
              language={studyLanguage}
              languages={studyLanguages}
              plan={studyPlan}
              onPreview={setSetupPreview}
              onFinish={finishSetup}
              onSkip={() => setShowSetup(false)}
            />
          </div>
        )}
        {((activeView === 'gallery' || activeView === 'library') || (!activeSeries && !chapterData && !loading)) && (
          <ImproveQuestion onChoose={() => setOptionsOpen('improve')} />
        )}
        {activeView === 'gallery' || (activeView === 'library' && !STORE_BUILD) ? (
          <Suspense
            fallback={
              <div className="py-20 text-center text-sm" style={{ color: 'var(--reader-text-muted)' }}>
                {t('Loading gallery...')}
              </div>
            }
          >
            {STORE_BUILD ? (
              <StoreLibraryView
                key={libraryProfileKey}
                profileId={activeProfileId}
                headerActions={galleryHeaderActions}
                signedOut={authReady && !user}
                linkComics={linkComicsInAccount}
                seriesList={allSeries}
                readerLanguage={settings.readerLanguage}
                studyLanguage={studyLanguage}
                libraryLayout={appearance.libraryLayout}
                activeSeriesSlug={activeSeries?.series_slug ?? ''}
                progressBySeries={progressBySeries}
                onAddComic={() => openUploadModal()}
                onSelectSeries={handleSelectSeries}
                onSelectTextMatch={(seriesSlug, chapterId, panelId) => {
                  stopSpeech();
                  pendingScrollRestoreRef.current = null;
                  pendingChapterRestoreRef.current = null;
                  pendingBookmarkTargetRef.current = { seriesSlug, chapterId, panelId };
                  setComicViewMode('stream');
                  setActiveView('reader');
                  setActiveSeriesSlug(seriesSlug);
                  setCurrentChapterId(chapterId);
                  window.scrollTo({ top: 0, behavior: 'auto' });
                }}
                onEditSeries={handleEditSeries}
                onSetPreferredEdition={handleSetPreferredEdition}
                onRestoreEarlierPages={handleRestoreEarlierPages}
                onDeleteComic={handleDeleteComic}
                onRetag={customSeries.length || cloudSeries.length ? handleRetagLibrary : undefined}
              />
            ) : (
            <MangaGalleryView
              key={libraryProfileKey}
              profileId={activeProfileId}
              headerActions={galleryHeaderActions}
              user={user}
              isAdmin={isAdmin}
              seriesList={allSeries}
              readerLanguage={settings.readerLanguage}
              studyLanguage={studyLanguage}
              libraryLayout={appearance.libraryLayout}
              activeSeriesSlug={activeSeries?.series_slug ?? ''}
              activeChapterId={autoBookmark?.chapterId}
              activePanelNumber={autoBookmark?.panelNumber}
              activeChapterPanelCount={
                autoBookmark
                  ? allChapterSummaries.find((c) => c.chapter_id === autoBookmark.chapterId)?.panel_count
                  : undefined
              }
              activePlace={
                autoBookmark &&
                [
                  allChapterSummaries.find((c) => c.chapter_id === autoBookmark.chapterId)?.title,
                  t('Panel {panelNumber}', { panelNumber: autoBookmark.panelNumber }),
                ]
                  .filter(Boolean)
                  .join(' · ')
              }
              progressBySeries={progressBySeries}
              savedItems={islandItems}
              scrapeJobs={scrapeJobs}
              onSelectSeries={handleSelectSeries}
              onReadFromLink={handleReadFromLink}
              onEditSeries={handleEditSeries}
              onSetPreferredEdition={handleSetPreferredEdition}
              onRestoreEarlierPages={handleRestoreEarlierPages}
              onLoadPrivateDetails={handleLoadPrivateComicDetails}
              onDeleteOwnSeries={handleDeleteOwnSeries}
              onAutoScrapeSeries={handleAutoScrapeSeries}
              onReprocessSeries={handleReprocessSeries}
              reprocessingSeriesSlug={reprocessingSeriesSlug}
              reprocessingProgress={reprocessingProgress}
              onOpenUploadModal={() => openUploadModal()}
              onRetag={customSeries.length || cloudSeries.length ? handleRetagLibrary : undefined}
              onReportCommunitySeries={(series) => setReportingSeries(series)}
              onDeleteCommunitySeries={handleDeleteCommunitySeries}
              hasMoreCloudSeries={Boolean(user && profileReady && cloudSeriesHasMore)}
              loadingMoreCloudSeries={loadingMoreCloudSeries}
              onLoadMoreCloudSeries={() => void handleLoadMoreCloudSeries()}
              hasMoreCommunitySeries={communitySeriesHasMore}
              loadingMoreCommunitySeries={loadingMoreCommunitySeries}
              onLoadMoreCommunitySeries={() => void handleLoadMoreCommunitySeries()}
              place={activeView === 'library' ? 'library' : 'mine'}
            />
            )}
          </Suspense>
        ) : activeView === 'admin' && user ? (
          <Suspense
            fallback={
              <div className="py-20 text-center text-sm" style={{ color: 'var(--reader-text-muted)' }}>
                {t('Loading...')}
              </div>
            }
          >
            <AdminView
              user={user}
              role={adminRole}
              batchConvertState={batchConvertState}
              openReports={openReports}
              onConvertAllCloud={handleConvertAllCloud}
              onResolveModerationReport={handleResolveModerationReport}
              hasMoreReports={openReportsHasMore}
              loadingMoreReports={loadingMoreReports}
              onLoadMoreReports={() => void handleLoadMoreReports()}
            />
          </Suspense>
        ) : activeView === 'pipeline' ? (
          <Suspense
            fallback={
              <div className="py-20 text-center text-sm" style={{ color: 'var(--reader-text-muted)' }}>
                {t('Loading pipeline guide...')}
              </div>
            }
          >
            <PipelineGuideView onOpenMyComics={() => setActiveView('gallery')} />
          </Suspense>
        ) : activeView === 'island' ? (
          <Suspense
            fallback={
              <div className="py-20 text-center text-sm" style={{ color: 'var(--reader-text-muted)' }}>
                {t('Loading Language Island...')}
              </div>
            }
          >
            <LanguageIslandView
              key={activeProfileId}
              items={islandItems}
              profileId={activeProfileId}
              headerActions={islandHeaderActions}
              exportUnavailable={Boolean(user && !profileReady)}
              loadExportItems={user && profileReady ? (signal) => loadUserIslandForExport(user.uid, signal) : undefined}
              authorizeExport={(signal) => assertFirebaseAccount(user?.uid ?? null, signal)}
              settings={settings}
              savedItemIds={savedItemIds}
              speakingId={speakingId}
              speakingWordIndex={speakingWordIndex}
              loadingSpeechId={loadingSpeechId}
              serverCounts={user && profileReady ? cloudIslandCounts : null}
              activeFilter={islandFilter}
              onFilterChange={setIslandFilter}
              loadingItems={Boolean(user && profileReady && loadingCloudIsland)}
              hasMore={Boolean(user && profileReady && cloudIslandHasMore)}
              loadingMore={loadingMoreCloudIsland}
              onLoadMore={() => void handleLoadMoreIsland()}
              onSpeakText={handleSpeak}
              sourceLineForItem={islandSourceLine}
              onInspectItem={handleInspectIslandItem}
              onInspectWord={handleInspectWord}
              onRemoveItem={handleRemoveIslandItem}
              onOpenSource={(item) =>
                handleJumpToBookmark({
                  seriesSlug: item.sourceSeriesSlug!,
                  chapterId: item.sourceChapterId!,
                  panelId: item.sourcePanelId!,
                  bubbleIndex: item.sourceBubbleIndex,
                })
              }
              onBackToReader={() => setActiveView('reader')}
            />
          </Suspense>
        ) : !activeSeries && !chapterData && !error && (!authReady || (user && !cloudLibraryChecked)) ? (
          <p role="status" className="py-20 text-center text-lg font-semibold">
            {t('Opening your comics...')}
          </p>
        ) : !activeSeries && !chapterData && !loading && !error ? (
          <EmptyLibrary
            signedOut={!user}
            linkComics={linkComicsInAccount}
            onAddComic={() => {
              // On the website, links and files are added at the top of My comics
              if (STORE_BUILD) openUploadModal();
              else setActiveView('gallery');
            }}
          />
        ) : (
          <>
          <div className={
            inPanelLab
              ? `w-full mx-auto max-w-[96rem] flex flex-col min-h-0 ${labCoversScreen ? '' : 'h-[calc(100dvh-var(--header-height,var(--ui-nav-height,56px))-var(--tab-bar-height,0px))] overflow-hidden'}`
              : `w-full mx-auto md:px-4 md:py-4 lg:px-6 lg:py-8 lg:max-w-[var(--app-reader-width)] items-start ${readerGrid}`
          }>
            {/* Primary Vertical Graphic-Novel Stream */}
            <div className={inPanelLab ? 'w-full min-w-0 flex-1 min-h-0 flex flex-col' : 'w-full min-w-0'}>
              {/* Chapter Title & Quick Controls Bar */}
              <div
                inert={labCoversScreen}
                className={`border-b ${inPanelLab ? 'shrink-0 px-3 sm:px-6 py-1.5 sm:py-2 space-y-2' : 'px-3 sm:px-6 py-2 sm:py-4 space-y-3'}`}
                style={{ borderColor: 'var(--reader-border)' }}
              >
                <ChapterBar
                  seriesTitle={activeSeries ? comicName(activeSeries.english_title) : t('My comics')}
                  chapterTitle={activeChapterTitle}
                  onOpenText={() => setOptionsOpen('quick-text')}
                  language={comicLanguage}
                  chapterTitleStyle={{
                    fontFamily: getFontCssFamily(settings.fontFamily, comicLanguage),
                    letterSpacing: letterSpacingFor(settings, comicLanguage),
                  }}
                  author={activeSeries?.original_author}
                  original={chapterOriginal}
                  viewMode={
                    effectiveViewMode === 'panel-lab' || effectiveViewMode === 'whole-page' ? effectiveViewMode : 'stream'
                  }
                  onViewMode={(next) => {
                    if (next === 'panel-lab') count('feature used', { feature: 'panel-lab' });
                    let panelId =
                      (shownPanel && shownPanel.chapterId === chapterData?.chapter_id ? shownPanel.panelId : undefined) ??
                      labJump?.panelId ??
                      (autoBookmark && autoBookmark.chapterId === chapterData?.chapter_id ? autoBookmark.panelId : undefined);
                    if (effectiveViewMode === 'stream') {
                      const inView = streamPanelIdInView();
                      if (inView && chapterData) {
                        panelId = inView;
                        setShownPanel({ chapterId: chapterData.chapter_id, panelId: inView });
                      }
                    }
                    // Switching immediately after opening still uses the saved position.
                    if (
                      next === 'panel-lab' && comicViewMode === 'stream' && usedStreamRef.current &&
                      chapterDataSlug === activeSeriesSlug && chapterData?.chapter_id === currentChapterId
                    ) {
                      const visibleId = visibleStreamPanelId();
                      if (visibleId) setLabJump({ panelId: visibleId });
                    }
                    const direction = chapterData ? chapterData.panel_order ?? settings.panelOrder : settings.panelOrder;
                    const nextPageAvailable = chapterData && panelId
                      ? wholePageAt(chapterData.panels, pageIndexOfPanel(chapterData.panels, panelId, direction), direction) !== null
                      : true;
                    const scrollStreamTo =
                      chapterData && panelId &&
                      ((next === 'whole-page' && !nextPageAvailable) ||
                        (next === 'stream' && effectiveViewMode === 'whole-page'))
                        ? panelId
                        : undefined;
                    usualViewModeRef.current = next;
                    setReaderViewMode(next);
                    setComicViewMode(next);
                    if (scrollStreamTo) scrollStreamToPanelWhenReady(scrollStreamTo);
                  }}
                  transcriptOpen={comicViewMode === 'transcript'}
                  onToggleTranscript={toggleTranscript}
                  pageFit={
                    !loading && !findingFirstChapter && !error && chapterData && !chapterData.requires_purchase && effectiveViewMode === 'stream'
                      ? { selected: readerSettings.pageFit, choose: (fit) => panelStreamRef.current?.chooseFit(fit) }
                      : undefined
                  }
                  onRememberLayout={
                    activeSeriesSlug
                      ? () => {
                          if (comicViewMode === 'transcript') return;
                          setComicPreference(window.localStorage, activeProfileId, activeSeriesSlug, {
                            viewMode: comicViewMode,
                            fit: comicFitNow,
                            showTranslation: comicShowTranslation,
                          });
                          setComicPrefs(loadComicPreferences(window.localStorage, activeProfileId));
                        }
                      : undefined
                  }
                  onResetLayout={
                    activeSeriesSlug
                      ? () => {
                          setComicPreference(window.localStorage, activeProfileId, activeSeriesSlug, null);
                          setComicPrefs(loadComicPreferences(window.localStorage, activeProfileId));
                          setComicViewMode(usualViewModeRef.current);
                        }
                      : undefined
                  }
                  chapterRead={currentChapterIsRead}
                  onToggleRead={currentChapterId ? () => handleToggleChapterRead(currentChapterId) : undefined}
                  letters={lettersShown(comicLanguage, settings)}
                  onLetters={(letters) => {
                    count('feature used', { feature: 'letters' });
                    setSettings((prev) => ({ ...prev, ...withLetters(letters) }));
                  }}
                  bookmarkCount={activeSeriesBookmarks.length}
                  onOpenBookmarks={() => {
                    setChapterDrawerTab('bookmarks');
                    setIsChapterDrawerOpen(true);
                  }}
                  onOpenChapters={() => {
                    setChapterDrawerTab('chapters');
                    setIsChapterDrawerOpen(true);
                  }}
                  onFindChapters={
                    !STORE_BUILD && activeSeries && !activeSeries.is_gallery && activeSeries.source_type !== 'uploaded'
                      ? () => void handleAutoScrapeSeries(activeSeries)
                      : undefined
                  }
                  findingChapters={activeScrapeJob?.status === 'running'}
                  readWithAi={canReadChapterWithAi
                    ? { start: () => void handleConvertCurrentChapterCloud(), converting: chapterConverting }
                    : undefined}
                  offlineDownload={offlineDownload}
                />

                {activeScrapeJob && activeScrapeJob.status === 'running' && !findingFirstChapter && (
                  <p role="status" className="text-sm font-bold tabular-nums">
                    {t('Loading {title}. Chapters found so far: {count}. Last one: {last}', {
                      title: activeSeries?.english_title ?? '',
                      count: activeScrapeJob.discoveredCount,
                      last: activeScrapeJob.latestTitle ?? '',
                    })}
                  </p>
                )}

                {chapterConverting && canReadChapterWithAi && <ConversionProgressBar progress={conversionProgress} canLeave />}
              </div>

              {/* Loading / Error / Paywalled / Vertical Panel Stream */}
              <ReaderTranslationVisibility scope={JSON.stringify([activeProfileId, chapterDataSlug, chapterData?.chapter_id, settings.readerLanguage, comicShowTranslation, settings.hideTranslationUntilTapped])}>
              {loading || findingFirstChapter ? (
                <LoadingPanels label={findingFirstChapter ? t('Looking for the chapters...') : t('Loading panels...')} />
              ) : error ? (
                <div
                  role="alert"
                  className="mx-4 sm:mx-6 my-8 p-6 rounded-2xl border space-y-4"
                  style={{
                    borderColor: 'var(--reader-border)',
                    backgroundColor: 'var(--reader-surface)',
                  }}
                >
                  <p className="text-base font-bold">{t('Could not load chapter data')}</p>
                  <p className="text-sm" style={{ color: 'var(--reader-text-muted)' }}>
                    {error}
                  </p>
                  {STORE_BUILD && activeSeries?.manifest_url.startsWith(DEVICE_PREFIX) &&
                    /404|not found|missing|does not exist/i.test(error) && currentChapterId &&
                    !allChapterSummaries.find((item) => item.chapter_id === currentChapterId)?.has_spaced_kana && (
                    <Button variant="primary"
                      type="button"

                      onClick={() => {
                        const summary = allChapterSummaries.find((item) => item.chapter_id === currentChapterId);
                        if (!summary) return;
                        setRelinkTarget({
                          title: relinkTitle(manifest, activeSeries),
                          chapterNumber: summary.chapter_number,
                          volume: chapterVolume(summary.chapter_id),
                        });
                        setIsUploadModalOpen(true);
                      }}
                    >
                      {t('Choose pages again')}
                    </Button>
                  )}
                  <Button variant="primary"
                    type="button"
                    onClick={() =>
                      void (activeSeries && linkFoundNothing
                        ? openLinkedSeries(activeSeries)
                        : fetchLibrary())
                    }
                  >
                    {t('Retry')}
                  </Button>
                </div>
              ) : chapterData?.requires_purchase ? (
                <div
                  className="mx-4 sm:mx-6 my-8 p-6 rounded-2xl border space-y-4"
                  style={{
                    borderColor: 'var(--reader-border)',
                    backgroundColor: 'var(--reader-surface)',
                  }}
                >
                  <p className="text-lg font-bold">{t('Locked by the publisher')}</p>
                  <p className="text-sm leading-relaxed" style={{ color: 'var(--reader-text-muted)' }}>
                    {t('You can read this chapter only on {sourceSite}. Choose another one from Chapters.', { sourceSite: activeSeries?.source_site ?? '' })}
                  </p>
                </div>
              ) : chapterData && comicViewMode === 'panel-lab' ? (
                <div className="flex-1 min-h-0 flex flex-col">
                <Suspense
                  fallback={
                    <div
                      role="status"
                      className="px-6 py-16 text-center text-sm font-semibold"
                      style={{ color: 'var(--reader-text-muted)' }}
                    >
                      {t('Loading Panel Lab...')}
                    </div>
                  }
                >
                  <PanelFocusLab
                    // Chapters of different comics can have the same ID and as many panels.
                    key={JSON.stringify([activeProfileId, chapterDataSlug])}
                    chapter={chapterData}
                    verticalReading={readingDirection === 'vertical'}
                    seriesSlug={chapterDataSlug}
                    settings={readerSettings}
                    bubbleCropEnabled={localBubbleCrop?.enabled === true}
                    savedBubbleCrop={localBubbleCrop?.preview}
                    onBubbleCropEnabledChange={changeBubbleCropEnabled}
                    onSaveBubbleCrop={saveBubbleCrop}
                    rememberedFit={comicFit}
                    onFitChange={setComicFitNow}
                    savedItemIds={savedItemIds}
                    bookmarkedPanelKeys={bookmarkedPanelKeys}
                    speakingId={speakingId}
                    speakingWordIndex={speakingWordIndex}
                    loadingSpeechId={loadingSpeechId}
                    splittingPanels={splittingPanels}
                    splitProgress={conversionProgress}
                    splitError={splitError && t(splitError)}
                    savedPanelId={autoBookmark?.chapterId === chapterData.chapter_id ? autoBookmark.panelId : undefined}
                    jumpTo={labJump}
                    onJumped={() => setLabJump(null)}
                    onPanelShown={handlePanelShown}
                    onSettingsChange={(change) => setSettings((prev) => ({ ...prev, ...change }))}
                    fullScreen={labFullScreen}
                    onFullScreenChange={setLabFullScreen}
                    onOpenChapters={() => {
                      setChapterDrawerTab('chapters');
                      setIsChapterDrawerOpen(true);
                    }}
                    onOpenDisplay={() => setOptionsOpen('quick-text')}
                    onOpenStream={() => {
                      setLabFullScreen(false);
                      usualViewModeRef.current = 'stream';
                      setReaderViewMode('stream');
                      setComicViewMode('stream');
                    }}
                    isSignedIn={Boolean(user)}
                    onRetryOcr={chapterConverting ? undefined : (scope, index) => void handleSplitCurrentChapterPanels(false, scope, index)}
                    onRequestSplitPanels={() => void handleSplitCurrentChapterPanels()}
                    onSpeakText={handleSpeak}
                    onToggleBookmark={handleTogglePanelBookmark}
                    onZoomPanel={(p, num) => setLightboxState({ panel: p, panelNumber: num })}
                    onInspectWord={handleInspectWord}
                    onInspectSentence={handleInspectSentence}
                    onEditDialogue={handleOpenEditDialogue}
                    onRevealTranslation={revealLineTranslation}
                    onAddDialogue={handleOpenAddDialogue}
                    hasPrevChapter={Boolean(prevChapter)}
                    hasNextChapter={Boolean(nextChapter)}
                    onPrevChapter={() => {
                      if (prevChapter) handleSelectChapter(prevChapter.chapter_id);
                    }}
                    onNextChapter={() => {
                      if (nextChapter) {
                        handleSelectChapter(nextChapter.chapter_id, currentChapterId);
                      } else if (currentChapterId) {
                        handleMarkChapterRead(currentChapterId);
                      }
                    }}
                  />
                </Suspense>
                </div>
              ) : chapterData && comicViewMode === 'whole-page' && wholePageStart?.available ? (
                <Suspense
                  fallback={
                    <div
                      role="status"
                      className="px-6 py-16 text-center text-sm font-semibold"
                      style={{ color: 'var(--reader-text-muted)' }}
                    >
                      {t('Loading page {pageNumber}...', { pageNumber: 1 })}
                    </div>
                  }
                >
                  <WholePageView
                    // Chapters of different comics can have the same ID and as many panels
                    key={`${chapterDataSlug}-${chapterData.chapter_id}`}
                    chapter={chapterData}
                    settings={readerSettings}
                    savedItemIds={savedItemIds}
                    bookmarkedPanelKeys={bookmarkedPanelKeys}
                    speakingId={speakingId}
                    speakingWordIndex={speakingWordIndex}
                    loadingSpeechId={loadingSpeechId}
                    initialPanelId={wholePageStart.panelId}
                    direction={wholePageStart.direction}
                    onSpeakText={handleSpeak}
                    onToggleBookmark={handleTogglePanelBookmark}
                    onInspectWord={handleInspectWord}
                    onInspectSentence={handleInspectSentence}
                    onEditDialogue={handleOpenEditDialogue}
                    onRevealTranslation={revealLineTranslation}
                    onPanelShown={handlePanelShown}
                    onPageUnavailable={leaveWholePage}
                  />
                </Suspense>
              ) : chapterData && comicViewMode === 'transcript' ? (
                <ChapterTranscript
                  key={`${chapterDataSlug}-${chapterData.chapter_id}`}
                  chapter={chapterData}
                  settings={readerSettings}
                  savedItemIds={savedItemIds}
                  onInspectWord={handleInspectWord}
                  onInspectSentence={handleInspectSentence}
                  onRevealTranslation={revealLineTranslation}
                  onJumpToPanel={(panel, lineNumber) => {
                    setHighlightedDialogue({ panelId: panel.panel_id, index: lineNumber });
                    usualViewModeRef.current = 'stream';
                    setReaderViewMode('stream');
                    setComicViewMode('stream');
                    window.requestAnimationFrame(() => {
                      window.requestAnimationFrame(() => scrollToPanelId(panel.panel_id));
                    });
                  }}
                />
              ) : chapterData ? (
                <PanelStream
                  ref={panelStreamRef}
                  settings={readerSettings}
                  onChange={changeReaderSettings}
                  onInteraction={() => { usedStreamRef.current = true; }}
                >
                  {(() => {
                    const renderPanel = (panel: PanelData, panelNumber: number) => (
                      <PanelStreamItem
                        key={panel.panel_id}
                        panel={panel}
                        panelNumber={panelNumber}
                        totalPanels={chapterData.panels.length}
                        settings={readerSettings}
                        savedItemIds={savedItemIds}
                        isBookmarked={bookmarkedPanelKeys.has(`${chapterData.chapter_id}::${panel.panel_id}`)}
                        isHighlighted={highlightedPanelId === panel.panel_id}
                        highlightedDialogueIndex={highlightedDialogue?.panelId === panel.panel_id ? highlightedDialogue.index : null}
                        speakingId={speakingId}
                        activeWordIndex={
                          speakingId && speakingId.startsWith(`panel-${panel.panel_id}-`)
                            ? speakingWordIndex
                            : null
                        }
                        loadingSpeechId={loadingSpeechId}
                        onSpeakText={handleSpeak}
                        onToggleBookmark={handleTogglePanelBookmark}
                        onZoomPanel={(p, num) => setLightboxState({ panel: p, panelNumber: num })}
                        onInspectWord={handleInspectWord}
                        onInspectSentence={handleInspectSentence}
                        onEditDialogue={handleOpenEditDialogue}
                        onRevealTranslation={revealLineTranslation}
                      />
                    );
                    if (readerSettings.pageLayout !== 'spread') {
                      return chapterData.panels.map((panel, index) => renderPanel(panel, index + 1));
                    }
                    const direction = readingDirection === 'ltr' || readingDirection === 'rtl' ? readingDirection : chapterData.panel_order ?? readerSettings.panelOrder;
                    const sizeOf = (panel: PanelData) =>
                      panel.img_width && panel.img_height
                        ? { width: panel.img_width, height: panel.img_height }
                        : undefined;
                    const pageDir = textDirection(menuCode);
                    return pageSpreads(chapterData.panels, direction, sizeOf).map((row) => {
                      if (row.length < 2) {
                        return row[0].panels.map(({ panel, panelNumber }) => renderPanel(panel, panelNumber));
                      }
                      return (
                        <PanelSpreadRow key={row.map((page) => page.panel.panel_id).join('--')}>
                          {row.map((page) => (
                            <div key={page.panel.panel_id} dir={pageDir} className="min-w-0 space-y-8">
                              {page.panels.map(({ panel, panelNumber }) => renderPanel(panel, panelNumber))}
                            </div>
                          ))}
                        </PanelSpreadRow>
                      );
                    });
                  })()}
                </PanelStream>
              ) : (
                <div
                  className="mx-4 sm:mx-6 my-8 p-6 rounded-2xl border space-y-4"
                  style={{
                    borderColor: 'var(--reader-border)',
                    backgroundColor: 'var(--reader-surface)',
                  }}
                >
                  <p className="text-lg font-bold">
                    {STORE_BUILD
                      ? t('Nothing to read here yet')
                      : t('No chapters yet')}
                  </p>
                  <p className="text-sm leading-relaxed" style={{ color: 'var(--reader-text-muted)' }}>
                    {STORE_BUILD
                      ? t('Add page images or a PDF in My comics to start reading.')
                      : t('Look for the free chapters on the publisher’s site, or add your own pages in My comics.')}
                  </p>
                  {!STORE_BUILD && activeSeries && (
                    <Button variant="primary"
                      type="button"
                      onClick={() => void handleAutoScrapeSeries(activeSeries)}
                    >
                      <RefreshCw aria-hidden="true" />
                      <span>{t('Look for chapters')}</span>
                    </Button>
                  )}
                </div>
              )}

              </ReaderTranslationVisibility>

              {/* Large Touch-Target Chapter Footer Navigation (Stream mode only; Panel Lab has its own bottom bar) */}
              {chapterData && effectiveViewMode === 'stream' && (
                <nav aria-label={t('Chapter navigation')} className="px-4 sm:px-6 py-10">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <Button variant="unstyled"
                      type="button"
                      disabled={!prevChapter}
                      onClick={() => prevChapter && handleSelectChapter(prevChapter.chapter_id)}
                      className="min-h-[56px] px-5 py-3 rounded-xl border font-bold text-base flex items-center justify-center gap-2 disabled:opacity-35 transition-opacity"
                      style={{
                        borderColor: 'var(--reader-border)',
                        backgroundColor: 'var(--reader-surface)',
                        color: 'var(--reader-text)',
                      }}
                    >
                      <ChevronLeft className="w-5 h-5 shrink-0 rtl:rotate-180" aria-hidden="true" />
                      <span className="truncate">
                        {prevChapter
                          ? t('Previous: {prevChapter}', { prevChapter: formatChapterOrderLabel(prevChapter) })
                          : t('Previous chapter')}
                      </span>
                    </Button>

                    <Button variant="unstyled"
                      type="button"
                      disabled={!nextChapter}
                      onClick={() => {
                        if (nextChapter) {
                          handleSelectChapter(nextChapter.chapter_id, currentChapterId);
                        } else if (currentChapterId) {
                          handleMarkChapterRead(currentChapterId);
                        }
                      }}
                      className="min-h-[56px] px-5 py-3 rounded-xl font-bold text-base flex items-center justify-center gap-2 disabled:opacity-35 transition-opacity"
                      style={{
                        backgroundColor: nextChapter
                          ? 'var(--reader-accent)'
                          : 'var(--reader-surface)',
                        color: nextChapter ? 'var(--reader-accent-fg)' : 'var(--reader-text)',
                      }}
                    >
                      <span className="truncate">
                        {nextChapter
                          ? t('Next: {nextChapter}', { nextChapter: formatChapterOrderLabel(nextChapter) })
                          : t('Last chapter')}
                      </span>
                      <ChevronRight className="w-5 h-5 shrink-0 rtl:rotate-180" aria-hidden="true" />
                    </Button>
                  </div>
                </nav>
              )}
            </div>

            {/* Desktop Sticky Accessibility Controls Sidebar */}
            {sidebarVisibility && <aside
              aria-label={t('Options beside the comic')}
              inert={labCoversScreen}
              className={`hidden ${sidebarVisibility} sticky top-20 rounded-2xl border p-[var(--ui-card-padding)] max-h-[calc(100dvh-6rem)] overflow-y-auto`}
              style={{
                borderColor: 'var(--reader-border)',
                backgroundColor: 'var(--reader-surface)',
              }}
            >
              <h2 className="text-base font-bold mb-5">{t('Options')}</h2>
              <AccessibilityControls
                settings={readerSettings}
                {...appOptions}
                comicLanguage={optionsLanguage}
                chapterLanguages={chapterLanguages.length > 0 ? chapterLanguages : undefined}
                previewLine={displayPreviewLine}
                onChange={changeReaderSettings}
                onPreviewVoice={handlePreviewVoice}
                onOpenAccountLegal={handleOpenAccountLegal}
              />
            </aside>}
          </div>
          </>
        )}
      </main>

      {/* Bottom navigation when the same links do not fit the header. */}
      <nav
        ref={trackTabBarHeight}
        inert={labCoversScreen}
        aria-label={t('Mobile navigation')}
        className={`${inlineNavigation ? 'hidden' : 'grid'} fixed bottom-0 inset-x-0 z-30 border-t grid-flow-col auto-cols-fr`}
        style={{
          backgroundColor: 'var(--reader-bg)',
          borderColor: 'var(--reader-border)',
          paddingBottom: 'env(safe-area-inset-bottom, 0px)',
        }}
      >
        {(
          [
            { id: 'reader', label: t('Reader'), name: t('Reader'), icon: BookOpen },
            // The short word keeps one line with very large text
            { id: 'gallery', label: t('Comics'), name: t('My comics'), icon: LayoutGrid },
            ...(!STORE_BUILD ? [{ id: 'library' as const, label: t('Library'), name: t('Library'), icon: BookMarked }] : []),
            { id: 'island', label: t('Island'), name: islandBadgeCount > 0 ? t('Island, {islandBadgeCount} saved', { islandBadgeCount }) : t('Island'), icon: Bookmark },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = activeView === tab.id;
          return (
            <Button variant="unstyled"
              key={tab.id}
              type="button"
              onClick={() => setActiveView(tab.id)}
              aria-label={tab.name}
              aria-current={active ? 'page' : undefined}
              className={`min-h-[var(--ui-nav-height)] py-1.5 flex flex-col items-center justify-center gap-1 border-t-2 transition-opacity ${
                active ? 'opacity-100' : 'opacity-85'
              }`}
              style={{
                borderTopColor: active ? 'var(--reader-accent)' : 'transparent',
                color: 'var(--reader-text)',
              }}
            >
              <Icon className="size-[var(--ui-control-icon-size)] shrink-0" aria-hidden="true" />
              <span className="min-w-0 max-w-full text-center text-sm font-bold leading-tight wrap-anywhere">
                {tab.label}
              </span>
            </Button>
          );
        })}
      </nav>

      {/* Modals & Drawers */}
      {reprocessUploaded && (
        <ReprocessUploadedSheet
          series={reprocessUploaded}
          options={reprocessUploadedOptions}
          onOptions={setReprocessUploadedOptions}
          busy={reprocessUploadedBusy}
          status={reprocessUploadedStatus}
          progress={reprocessUploadedProgress}
          error={reprocessUploadedError}
          onStartLocal={() => void handleReprocessUploadedLocal()}
          onStartAi={() => {
            const target = reprocessUploaded;
            setReprocessUploaded(null);
            if (target) {
              setReprocessingSeriesSlug(target.series_slug);
              void handleReprocessUploadedSeries(target);
            }
          }}
          onClose={() => setReprocessUploaded(null)}
        />
      )}
      <DisplayDrawer
        isOpen={optionsOpen !== null}
        startPage={optionsOpen && optionsOpen !== 'menu' ? optionsOpen : undefined}
        settings={readerSettings}
        {...appOptions}
        comicLanguage={optionsLanguage}
        chapterLanguages={chapterLanguages.length > 0 ? chapterLanguages : undefined}
        previewLine={displayPreviewLine}
        onChange={changeReaderSettings}
        onPreviewVoice={handlePreviewVoice}
        onOpenAccountLegal={handleOpenAccountLegal}
        onClose={() => setOptionsOpen(null)}
      />

      <ChapterDrawer
        isOpen={isChapterDrawerOpen}
        initialTab={chapterDrawerTab}
        activeSeries={activeSeries}
        chapters={allChapterSummaries}
        currentChapterId={currentChapterId}
        readChapters={activeReadChapters}
        bookmarks={activeSeriesBookmarks}
        autoBookmark={autoBookmark}
        onOpenAutoBookmark={() => {
          if (activeSeries && autoBookmark) handleJumpToBookmark({ ...autoBookmark, seriesSlug: activeSeries.series_slug });
        }}
        showOriginalJp={settings.showOriginalJp}
        scrapeJob={activeScrapeJob}
        updateState={updateState}
        onAutoScrapeSeries={(s) => void handleAutoScrapeSeries(s)}
        onCheckUpdates={() => void handleCheckUpdates()}
        onSelectChapter={(id) => handleSelectChapter(id)}
        onToggleChapterRead={handleToggleChapterRead}
        onJumpToBookmark={handleJumpToBookmark}
        onDeleteBookmark={handleDeleteBookmark}
        hasMoreChapters={Boolean(
          (activeSeries?.is_community || (user && profileReady)) && cloudChaptersHasMore
        )}
        loadingMoreChapters={loadingMoreCloudChapters}
        onLoadMoreChapters={() => void handleLoadMoreCloudChapters()}
        hasMoreBookmarks={Boolean(user && profileReady && activeBookmarksHasMore)}
        loadingMoreBookmarks={loadingMoreBookmarks}
        onLoadMoreBookmarks={() => void handleLoadMoreBookmarks()}
        onClose={() => setIsChapterDrawerOpen(false)}
      />

      {isUploadModalOpen && STORE_BUILD && (
        <Suspense fallback={null}>
          <AddComicModal
            key={user?.uid ?? GUEST_PROFILE_ID}
            profileUid={user?.uid ?? null}
            initialMethod={relinkTarget ? 'plain' : uploadMode === 'python-folder' ? 'processed' : 'plain'}
            relink={relinkTarget ?? undefined}
            profileId={activeProfileId}
            library={allSeries}
            onUpdateIdentification={handleUpdateIdentification}
            onSetPreferredEdition={handleSetPreferredEdition}
            isSignedIn={Boolean(user && profileReady)}
            readerLanguage={settings.readerLanguage}
            onSignIn={() => void handleGoogleSignIn()}
            onReadFromLink={handleReadFromLink}
            onSaved={handleComicSaved}
            onClose={() => {
              setIsUploadModalOpen(false);
              setRelinkTarget(null);
            }}
          />
        </Suspense>
      )}

      {isUploadModalOpen && !STORE_BUILD && (
        <Suspense fallback={null}>
          <UploadPipelineModal
            key={user?.uid ?? GUEST_PROFILE_ID}
            profileUid={user?.uid ?? null}
            initialMode={uploadMode}
            isSignedIn={Boolean(user && profileReady)}
            profileId={activeProfileId}
            library={allSeries}
            onUpdateIdentification={handleUpdateIdentification}
            onSetPreferredEdition={handleSetPreferredEdition}
            onDeviceSaved={handleComicSaved}
            readerLanguage={settings.readerLanguage}
            onSignIn={() => void handleGoogleSignIn()}
            onOpenPipelineGuide={() => {
              setIsUploadModalOpen(false);
              setActiveView('pipeline');
            }}
            onUploadComplete={handleUploadComplete}
            onClose={() => setIsUploadModalOpen(false)}
          />
        </Suspense>
      )}

      <InspectionModal
        target={inspectionTarget}
        isSaved={inspectionIsSaved}
        uid={user && profileReady ? user.uid : null}
        settings={settings}
        speakingId={speakingId}
        loadingSpeechId={loadingSpeechId}
        speechNotice={actionNotice?.failedConversion ? null : actionNotice}
        wordBoundaryEditor={inspectedDialogue && wordBoundaryLocation ? (
          <WordBoundaryEditor line={inspectedDialogue} onSave={handleSaveWordBoundaries} />
        ) : null}
        onSpeakText={handleSpeak}
        onRetryTranslation={(t) => void fetchTranslation(t, true)}
        onSignIn={() => void handleInspectionSignIn()}
        onOpenOptions={() => setOptionsOpen('text')}
        onChangeTranslationScale={(nextScale) =>
          setSettings((prev) => ({ ...prev, translationScale: nextScale }))
        }
        onToggleSave={handleToggleSaveInspection}
        onClose={() => {
          ++wordTranslateReqRef.current;
          setInspectionTarget(null);
          setActionNotice((current) => current?.failedConversion ? current : null);
        }}
      />

      {lightboxState && (
        <Suspense fallback={null}>
          <PanelLightbox
            panel={lightboxState.panel}
            panelNumber={lightboxState.panelNumber}
            settings={settings}
            onClose={() => setLightboxState(null)}
          />
        </Suspense>
      )}

      {accountMenuOpen && user && (
        <AccountMenu
          user={user}
          onOpenAccount={() => handleOpenAccountLegal('account')}
          onOpenPipelineGuide={() => setActiveView('pipeline')}
          onOpenAdmin={isAdmin ? () => setActiveView('admin') : undefined}
          onSignOut={() => void handleSignOut()}
          onClose={() => setAccountMenuOpen(false)}
        />
      )}

      {accountLegalModalState.open && (
        <Suspense fallback={null}>
          <AccountLegalModal
            initialTab={accountLegalModalState.tab}
            user={user}
            activeProfileId={activeProfileId}
            onSignIn={() => void handleGoogleSignIn()}
            onClearLocalProfileData={handleClearLocalProfileData}
            onDeleteAccountAndCloudData={handleDeleteAccountAndCloudData}
            onClose={() => setAccountLegalModalState((prev) => ({ ...prev, open: false }))}
          />
        </Suspense>
      )}

      {reportingSeries && (
        <Suspense fallback={null}>
          <ReportContentModal
            series={reportingSeries}
            isSignedIn={Boolean(user && profileReady)}
            onSignIn={() => void handleGoogleSignIn()}
            onSubmitReport={handleSubmitCommunityReport}
            onClose={() => setReportingSeries(null)}
          />
        </Suspense>
      )}

      {dialogueEditor && (
        <DialogueEditorDialog
          key={`${dialogueEditor.mode}-${dialogueEditor.panelId}-${dialogueEditor.lineIndex ?? 'new'}`}
          target={dialogueEditor}
          onSave={(values) => void handleSaveDialogueEditor(values)}
          onClose={() => setDialogueEditor(null)}
        />
      )}

      <Tooltips />
    </div>
    </OfflineImages.Provider>
  );
}
