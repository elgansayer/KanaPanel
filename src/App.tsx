import { ConversionProgressBar } from './components/ConversionProgressBar';
import { notifyInBackground, runConversion, type ConversionProgress } from './utils/conversionClient';
import React, { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  Bookmark,
  BookOpen,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Circle,
  LayoutGrid,
  LogIn,
  RefreshCw,
  Scissors,
  SlidersHorizontal,
  Terminal,
  X,
} from 'lucide-react';
import { EmptyLibrary } from './components/EmptyLibrary';
import type { UploadMode } from './components/UploadPipelineModal';
import {
  auth,
  deleteCurrentAuthUser,
  getFirebaseAuthHeaders,
  signInWithGoogle,
  signOutUser,
} from './firebase';
import { formatGoogleSignInError } from './utils/authHelpers';
import {
  checkCloudIslandItemExists,
  checkIsFirestoreAdmin,
  deleteAllUserCloudData,
  deleteCloudBookmark,
  deleteCloudIslandItem,
  deleteCommunitySeriesAndChapters,
  deleteUserSeriesAndShares,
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
  loadUserIslandPage,
  loadUserProgressPage,
  loadUserReadableChapters,
  loadUserSeriesChaptersPage,
  loadUserSeriesPage,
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
  collectMissingChapterWords,
  harvestChapterWordGlosses,
  harvestIslandWordGlosses,
  normalizeWordCacheKey,
  type CachedWordTranslation,
} from './utils/cacheKeys';
import {
  bulkSeedWordTranslations,
  clearProfileCaches,
  clearSeriesCaches,
  getCachedChapter,
  getCachedChapterSync,
  getCachedManifest,
  getCachedManifestSync,
  getCachedWordTranslation,
  hasCachedWordTranslation,
  loadBootSnapshot,
  saveBootSnapshot,
  setCachedChapter,
  setCachedManifest,
  setCachedWordTranslation,
} from './utils/clientCache';
import {
  clearProfileStorage,
  getLastActiveProfileId,
  GUEST_PROFILE_ID,
  normalizeProfileId,
  readScopedStorage,
  resolveApiUrl,
  setLastActiveProfileId,
  writeScopedStorage,
} from './utils/profileStorage';
import {
  canStorePanelsDoc,
  hasSettingsChanged,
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
  PanelData,
  ReaderSettings,
  ScrapeJobStatus,
  SeriesEntry,
  SeriesManifest,
  SeriesProgressRecord,
  SeriesUpdateResult,
  VoiceId,
} from './types/reader';
import { deleteComic, deleteProfileComics, type SavedComic } from './native/comicStore';
import { DEVICE_PREFIX, resolveMediaUrl } from './native/devicePaths';
import { endImageSession, startImageSession } from './native/imageSession';
import { applySystemBars, isNativeApp, onNativeBack } from './native/platform';
import { STORE_BUILD } from './native/storeBuild';
import { deleteAllUploadedComicFiles, deleteUploadedComicFiles } from './utils/uploadedFiles';
import {
  playJapaneseSpeech,
  prepareJapaneseSpeechText,
  stopJapaneseSpeech,
} from './utils/japaneseAudio';
import type { SyncTokenInput } from './utils/speechSync';
import {
  lookupWordGloss,
  resolveDialogueRomaji,
  resolveDialogueTranslation,
  type ResolvedWordToken,
} from './utils/japaneseLanguage';
import {
  formatChapterOrderLabel,
  mergeChaptersLists,
  isNewerChapter,
  normalizeChapterData,
} from './utils/ordering';
import {
  BOOKMARKS_STORAGE_KEY,
  CUSTOM_SERIES_STORAGE_KEY,
  DEFAULT_SETTINGS,
  getAdjacentChapters,
  getFontCssFamily,
  getSeriesBookmarks,
  ISLAND_STORAGE_KEY,
  isChapterRead,
  LETTER_SPACING_VALUES,
  makeBookmarkId,
  makeIslandItemId,
  markChapterRead,
  PROGRESS_STORAGE_KEY,
  READ_CHAPTERS_STORAGE_KEY,
  removeBookmark,
  removeIslandItem,
  sanitizeBookmarks,
  sanitizeIslandItems,
  sanitizeProgress,
  sanitizePanelPlace,
  sanitizeReadChapters,
  sanitizeSettings,
  SETTINGS_STORAGE_KEY,
  THEME_OPTIONS,
  toggleChapterRead,
  upsertBookmark,
  upsertIslandItem,
  validateMangaSeriesInput,
} from './utils/readerState';
import { AccessibilityControls } from './components/AccessibilityControls';
import { ChapterDrawer } from './components/ChapterDrawer';
import { DisplayDrawer } from './components/DisplayDrawer';
import { InspectionModal, type InspectionTarget } from './components/InspectionModal';
import type { FilterMode } from './components/LanguageIslandView';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PanelStreamItem } from './components/PanelStreamItem';
import type { AccountLegalTab } from './components/AccountLegalModal';
import type { UploadedPipelineResult } from './components/UploadPipelineModal';

const AccountLegalModal = lazy(() =>
  import('./components/AccountLegalModal').then((m) => ({ default: m.AccountLegalModal }))
);
const LanguageIslandView = lazy(() =>
  import('./components/LanguageIslandView').then((m) => ({ default: m.LanguageIslandView }))
);
const MangaGalleryView = lazy(() =>
  import('./components/MangaGalleryView').then((m) => ({ default: m.MangaGalleryView }))
);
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

const inFlightChapterFetches = new Map<string, Promise<ChapterData>>();
const inFlightWordLookups = new Map<string, Promise<CachedWordTranslation>>();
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

function prefetchChapterImages(chapter: ChapterData, limit = 2): void {
  if (typeof window === 'undefined') return;
  const panels = chapter.panels || [];
  for (let i = 0; i < Math.min(limit, panels.length); i += 1) {
    const url = panels[i]?.image_url;
    if (!url || prefetchedImageUrls.has(url)) continue;
    prefetchedImageUrls.add(url);
    const img = new Image();
    img.decoding = 'async';
    img.src = resolveMediaUrl(url);
  }
}

type ActiveView = 'reader' | 'gallery' | 'island' | 'pipeline';
type ReaderViewMode = 'stream' | 'panel-lab';

const NO_PROGRESS: ConversionProgress = { done: 0, total: 0 };
const READER_VIEW_STORAGE_KEY = 'kanapanel.reader_view.v1';

const PROFILE_STORAGE_KEYS = [
  SETTINGS_STORAGE_KEY,
  PROGRESS_STORAGE_KEY,
  READ_CHAPTERS_STORAGE_KEY,
  ISLAND_STORAGE_KEY,
  BOOKMARKS_STORAGE_KEY,
  CUSTOM_SERIES_STORAGE_KEY,
] as const;

function loadInitialSettings(profileId: string): ReaderSettings {
  try {
    const raw = readScopedStorage(window.localStorage, SETTINGS_STORAGE_KEY, profileId);
    if (!raw) return { ...DEFAULT_SETTINGS };
    return sanitizeSettings(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

function loadSavedProgress(profileId: string) {
  try {
    const raw = readScopedStorage(window.localStorage, PROGRESS_STORAGE_KEY, profileId);
    if (!raw) return null;
    return sanitizeProgress(JSON.parse(raw));
  } catch {
    return null;
  }
}

function loadLocalReadMap(profileId: string): Record<string, SeriesProgressRecord> {
  try {
    const raw = readScopedStorage(window.localStorage, READ_CHAPTERS_STORAGE_KEY, profileId);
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

function loadSavedBookmarks(profileId: string): MangaBookmark[] {
  try {
    const raw = readScopedStorage(window.localStorage, BOOKMARKS_STORAGE_KEY, profileId);
    if (!raw) return [];
    return sanitizeBookmarks(JSON.parse(raw));
  } catch {
    return [];
  }
}

function loadCustomSeries(profileId: string): SeriesEntry[] {
  try {
    const raw = readScopedStorage(window.localStorage, CUSTOM_SERIES_STORAGE_KEY, profileId);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return (parsed as SeriesEntry[]).map((s) => ({
      ...s,
      english_title: s.english_title || s.series_title,
      cover_image_url: s.cover_image_url || '',
    }));
  } catch {
    return [];
  }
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

const NO_CHAPTERS: Record<string, ChapterData> = {};

export default function App() {
  // Determine initial profile ID synchronously so repeat cold starts load ONLY that profile's snapshot
  const initialProfileIdRef = useRef<string>(
    typeof window !== 'undefined' ? getLastActiveProfileId(window.localStorage) : GUEST_PROFILE_ID
  );
  const initialBootRef = useRef(loadBootSnapshot(initialProfileIdRef.current));
  const boot = initialBootRef.current;

  const [activeProfileId, setActiveProfileId] = useState<string>(initialProfileIdRef.current);
  const hydratedProfileIdRef = useRef<string>(initialProfileIdRef.current);

  const [settings, setSettings] = useState<ReaderSettings>(() =>
    loadInitialSettings(initialProfileIdRef.current)
  );
  const [activeView, setActiveView] = useState<ActiveView>('reader');

  // Firebase Auth & Cloud Sync State
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [profileReady, setProfileReady] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<{
    message: string;
    requiresAuth?: boolean;
  } | null>(null);

  // False until the first library request ends, so an empty list is not mistaken for "no comics"
  const [libraryReady, setLibraryReady] = useState(false);
  const [librarySeries, setLibrarySeries] = useState<SeriesEntry[]>(
    () => boot?.library?.series ?? []
  );
  const [cloudSeries, setCloudSeries] = useState<SeriesEntry[]>([]);
  const [cloudSeriesCursor, setCloudSeriesCursor] = useState<PageCursor>(null);
  const [cloudSeriesHasMore, setCloudSeriesHasMore] = useState(false);
  const [loadingMoreCloudSeries, setLoadingMoreCloudSeries] = useState(false);
  const [communitySeries, setCommunitySeries] = useState<SeriesEntry[]>([]);
  const [communitySeriesCursor, setCommunitySeriesCursor] = useState<PageCursor>(null);
  const [communitySeriesHasMore, setCommunitySeriesHasMore] = useState(false);
  const [loadingMoreCommunitySeries, setLoadingMoreCommunitySeries] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const adminCheckedUidRef = useRef<string | null>(null);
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
  const [chapterConvertError, setChapterConvertError] = useState<string | null>(null);
  const [readerViewMode, setReaderViewMode] = useState<ReaderViewMode>(() => {
    try {
      return window.localStorage.getItem(READER_VIEW_STORAGE_KEY) === 'panel-lab' ? 'panel-lab' : 'stream';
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
  const [splittingPanels, setSplittingPanels] = useState(false);
  const [conversionProgress, setConversionProgress] = useState<ConversionProgress>(NO_PROGRESS);
  const [labFullScreen, setLabFullScreen] = useState(false);
  /** Panel that Panel Lab should open next. Only a bookmark sets this. */
  const [labJump, setLabJump] = useState<{ panelId: string } | null>(null);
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

  const [isDisplayDrawerOpen, setIsDisplayDrawerOpen] = useState(false);
  const [isChapterDrawerOpen, setIsChapterDrawerOpen] = useState(false);
  const [chapterDrawerTab, setChapterDrawerTab] = useState<'chapters' | 'bookmarks'>('chapters');
  const [isUploadModalOpen, setIsUploadModalOpen] = useState(false);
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
  } | null>(null);
  const highlightTimerRef = useRef<number | null>(null);
  const pollTimersRef = useRef<Record<string, number>>({});
  const settingsSyncTimerRef = useRef<number | null>(null);
  const cloudScrollTimerRef = useRef<number | null>(null);
  const lastCloudSettingsRef = useRef<ReaderSettings | null>(null);
  const lastCloudProgressRef = useRef<Record<string, SeriesProgressRecord>>({});
  const checkedCloudIslandIdsRef = useRef<Set<string>>(new Set());
  const loadedProgressSlugsRef = useRef<Set<string>>(new Set());
  const loadedBookmarkSlugsRef = useRef<Set<string>>(new Set());
  const galleryCloudLoadedRef = useRef(false);
  /** The account's comics have been asked for, so an empty list means there are none. */
  const [cloudLibraryChecked, setCloudLibraryChecked] = useState(false);
  /** Goes up when the reader comes back to the app, to look for comics added on another device. */
  const [libraryVisit, setLibraryVisit] = useState(0);
  const communityGalleryLoadedRef = useRef(false);
  const cloudChapterPanelsCacheRef = useRef<Map<string, StoredChapterPanels>>(new Map());
  const bootstrappedSlugRef = useRef<string | null>(null);
  const warmedWordChaptersRef = useRef<Set<string>>(new Set());

  const islandItems = user && profileReady ? cloudIslandItems : localIslandItems;
  const bookmarks = user && profileReady ? cloudBookmarks : localBookmarks;
  const progressBySeries = user && profileReady ? cloudProgressMap : localProgressMap;
  const islandBadgeCount =
    user && profileReady && cloudIslandCounts ? cloudIslandCounts.all : islandItems.length;

  // Merge bundled library, everyone's community uploads, private user-synced cloud series, and local custom series
  const allSeries = useMemo(() => {
    const map = new Map<string, SeriesEntry>();
    const communityManifestUrls = new Set<string>();

    for (const s of librarySeries) {
      map.set(s.series_slug, s);
    }
    for (const s of communitySeries) {
      if (s.manifest_url) communityManifestUrls.add(s.manifest_url);
      map.set(s.series_slug, { ...s, is_community: true });
    }
    for (const s of cloudSeries) {
      // Skip duplicate private copy if already represented by the uploader's published community entry
      if (s.manifest_url && communityManifestUrls.has(s.manifest_url) && !map.has(s.series_slug)) {
        continue;
      }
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
          cover_image_url: prev.cover_image_url || s.cover_image_url,
          chapter_count: Math.max(prev.chapter_count || 0, s.chapter_count || 0),
          original_author: prev.original_author || s.original_author,
          source_publisher: prev.source_publisher || s.source_publisher,
          source_attribution: prev.source_attribution || s.source_attribution,
        });
      }
    }
    return Array.from(map.values());
  }, [librarySeries, communitySeries, cloudSeries, customSeries]);

  const activeSeries = useMemo(
    () =>
      allSeries.find((s) => s.series_slug === activeSeriesSlug) ??
      // Never open another reader's shared comic unasked
      allSeries.find((s) => !s.is_community) ??
      null,
    [allSeries, activeSeriesSlug]
  );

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

  const latestActiveBookmark = activeSeriesBookmarks[0] ?? null;

  const bookmarkedPanelKeys = useMemo(
    () => new Set(activeSeriesBookmarks.map((bm) => `${bm.chapterId}::${bm.panelId}`)),
    [activeSeriesBookmarks]
  );

  // 1. Firebase Auth listener + strict per-profile isolation & ensureUserProfile gate
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (firebaseUser) => {
      const nextProfileId = normalizeProfileId(firebaseUser?.uid);
      const profileSwitched = hydratedProfileIdRef.current !== nextProfileId;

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
        setCloudSeries([]);
        setCloudSeriesCursor(null);
        setCloudSeriesHasMore(false);
        setCloudChapterList({ slug: '', items: [] });
        setCloudChaptersCursor(null);
        setCloudChaptersHasMore(false);
        lastCloudSettingsRef.current = null;
        lastCloudProgressRef.current = {};
        checkedCloudIslandIdsRef.current.clear();
        loadedProgressSlugsRef.current.clear();
        loadedBookmarkSlugsRef.current.clear();
        galleryCloudLoadedRef.current = false;
        setCloudLibraryChecked(false);
        cloudChapterPanelsCacheRef.current.clear();
      }

      if (profileSwitched) {
        hydratedProfileIdRef.current = nextProfileId;
        setActiveProfileId(nextProfileId);
        setCustomChaptersBySeries({});
        setSettings(loadInitialSettings(nextProfileId));
        setLocalIslandItems(loadSavedIsland(nextProfileId));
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

      if (!firebaseUser) {
        adminCheckedUidRef.current = null;
        setIsAdmin(false);
        setOpenReports([]);
        setOpenReportsCursor(null);
        setOpenReportsHasMore(false);
        return;
      }

      adminCheckedUidRef.current = null;
      setIsAdmin(false);
      setProfileReady(false);
      void ensureUserProfile(firebaseUser, loadInitialSettings(nextProfileId))
        .then((cloudSettings) => {
          lastCloudSettingsRef.current = cloudSettings;
          setSettings(cloudSettings);
          setProfileReady(true);
        })
        .catch((err) => {
          setAuthError(err instanceof Error ? err.message : 'Unable to initialize cloud profile.');
          setProfileReady(false);
        });
    });
    return unsub;
  }, []);

  // 1b. Handle Stripe Checkout redirect return (?billing=success&session_id=...) and legal deep-links (?open=...)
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
        message: 'Checkout cancelled — no charge was made. You can still upload unlimited Python comics for free.',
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
            error?: string;
          };
          if (res.ok && data.ok) {
            setActionNotice({
              message: data.alreadyProcessed
                ? 'Your Cloud AI credit pack is already active on your account. Thank you for helping cover server costs!'
                : `Thank you for helping cover server costs! Added +${data.creditsAdded ?? 0} Cloud AI comic uploads to your account.`,
            });
          } else {
            setActionNotice({
              message: data.error || 'Could not confirm your credit pack yet. Refresh shortly.',
            });
          }
        } catch {
          setActionNotice({
            message: 'Network error verifying checkout session. Your webhook will still credit your account.',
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
    let hiddenAt = Date.now();
    const onChange = () => {
      if (document.hidden) hiddenAt = Date.now();
      else if (Date.now() - hiddenAt > 30_000) {
        galleryCloudLoadedRef.current = false;
        setLibraryVisit((n) => n + 1);
      }
    };
    document.addEventListener('visibilitychange', onChange);
    return () => document.removeEventListener('visibilitychange', onChange);
  }, []);

  // 4. Account comics: read when the library opens, or at once when there is nothing else to read.
  // The phone app has no other list of them, so it always asks.
  const needsCloudLibrary = activeView === 'gallery' || (libraryReady && (STORE_BUILD || !activeSeries));
  useEffect(() => {
    if (!needsCloudLibrary || !authReady || !user || !profileReady || galleryCloudLoadedRef.current) {
      return;
    }
    let cancelled = false;
    let done = false;
    galleryCloudLoadedRef.current = true;

    void Promise.all([
      // Without permission to load images the comics would open empty
      Promise.resolve(!STORE_BUILD || startImageSession(user)).then((ready) => {
        if (!ready) throw new Error('Images in the account cannot be loaded now.');
        return loadUserSeriesPage(user.uid);
      }),
      loadUserProgressPage(user.uid),
      loadRecentBookmarksPage(user.uid),
    ])
      .then(([seriesPage, progressPage, bookmarksPage]) => {
        if (cancelled) return;
        setCloudSeries(seriesPage.items);
        setCloudSeriesCursor(seriesPage.nextCursor);
        setCloudSeriesHasMore(seriesPage.hasMore);

        setCloudProgressMap((prev) => {
          const next = { ...prev };
          for (const rec of progressPage.items) {
            next[rec.seriesSlug] = rec;
            loadedProgressSlugsRef.current.add(rec.seriesSlug);
            lastCloudProgressRef.current[rec.seriesSlug] = rec;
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
  }, [needsCloudLibrary, libraryVisit, authReady, user, profileReady]);

  // 4b. Public Community Gallery query — runs when Gallery opens (or for guests too!) so everyone sees everyone's uploads
  useEffect(() => {
    if (STORE_BUILD || activeView !== 'gallery' || communityGalleryLoadedRef.current) return;
    let cancelled = false;
    communityGalleryLoadedRef.current = true;
    void loadCommunitySeriesPage()
      .then((page) => {
        if (cancelled) return;
        setCommunitySeries(page.items);
        setCommunitySeriesCursor(page.nextCursor);
        setCommunitySeriesHasMore(page.hasMore);
      })
      .catch(() => {
        communityGalleryLoadedRef.current = false;
      });
    return () => {
      cancelled = true;
    };
  }, [activeView]);

  // 4c. Lazy Admin Check + Paginated Moderation Queue — runs ONLY when Gallery opens (saves 1 read on reader-only sessions)
  useEffect(() => {
    if (STORE_BUILD || activeView !== 'gallery' || !user || !profileReady) return;
    if (adminCheckedUidRef.current === user.uid) return;
    let cancelled = false;
    adminCheckedUidRef.current = user.uid;
    void checkIsFirestoreAdmin(user.uid)
      .then((adminFlag) => {
        if (!cancelled) setIsAdmin(adminFlag);
      })
      .catch(() => {
        if (!cancelled) setIsAdmin(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeView, user, profileReady]);

  useEffect(() => {
    if (activeView !== 'gallery' || !isAdmin || !user || !profileReady) return;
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

  // Persist settings scoped to activeProfileId & debounce sync to Firestore when signed in
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', settings.theme);
    const activeTheme = THEME_OPTIONS.find((t) => t.id === settings.theme);
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme && activeTheme) {
      metaTheme.setAttribute('content', activeTheme.themeColor);
    }
    if (hydratedProfileIdRef.current === activeProfileId) {
      writeScopedStorage(
        window.localStorage,
        SETTINGS_STORAGE_KEY,
        activeProfileId,
        JSON.stringify(settings)
      );
    }

    if (user && profileReady) {
      if (!hasSettingsChanged(lastCloudSettingsRef.current, settings)) {
        return;
      }
      if (settingsSyncTimerRef.current !== null) {
        window.clearTimeout(settingsSyncTimerRef.current);
      }
      const nextSnapshot = { ...settings };
      settingsSyncTimerRef.current = window.setTimeout(() => {
        settingsSyncTimerRef.current = null;
        if (!hasSettingsChanged(lastCloudSettingsRef.current, nextSnapshot)) return;
        void saveUserSettingsCloud(user, nextSnapshot)
          .then(() => {
            lastCloudSettingsRef.current = nextSnapshot;
          })
          .catch(() => {});
      }, 1500);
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

  // Harvest known translations from saved Language Island words into the persistent word cache
  useEffect(() => {
    if (islandItems.length > 0) {
      bulkSeedWordTranslations(harvestIslandWordGlosses(islandItems));
    }
  }, [islandItems]);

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
            bulkSeedWordTranslations(harvestChapterWordGlosses(normalized));
            setChapterData(normalized);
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

      const storedCustom = loadCustomSeries(profileId);
      const combined = [
        ...seriesEntries,
        ...storedCustom.filter((c) => !seriesEntries.some((s) => s.series_slug === c.series_slug)),
      ];

      if (saved && combined.some((s) => s.series_slug === saved.seriesSlug)) {
        pendingChapterRestoreRef.current = saved.chapterId;
        pendingScrollRestoreRef.current = saved.scrollY;
        setActiveSeriesSlug(saved.seriesSlug);
      } else {
        setActiveSeriesSlug(defaultSlug);
      }
    } catch (err) {
      if (!hadInstantBoot) {
        setError(err instanceof Error ? err.message : 'Unable to load manga library.');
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
    applySystemBars(settings.theme);
  }, [settings.theme]);

  /** Nothing else can be seen or used while Panel Lab covers the screen. */
  const labCoversScreen =
    labFullScreen && activeView === 'reader' && readerViewMode === 'panel-lab' && !loading && !error && chapterData !== null;

  // There, a notice lies over the picture, so it goes away by itself.
  useEffect(() => {
    if (!labCoversScreen || !actionNotice) return;
    const timer = window.setTimeout(() => setActionNotice(null), 8000);
    return () => window.clearTimeout(timer);
  }, [actionNotice, labCoversScreen]);

  useEffect(
    () =>
      onNativeBack(() => {
        if (labCoversScreen) {
          // Panel Lab closes its text first, then leaves full screen
          window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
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

    const loadAllSources = async () => {
      // Hydrate from IndexedDB immediately if available while network revalidates
      if (!syncCachedManifest) {
        const idbCached = await getCachedManifest(slug, activeProfileId);
        if (!cancelled && idbCached) {
          if (idbCached.manifest) setManifest({ ...idbCached.manifest, series_slug: slug });
          if (idbCached.scrapeStatus?.chapters?.length) {
            setScrapeJobs((prev) => ({ ...prev, [slug]: idbCached.scrapeStatus! }));
          }
        }
      }

      const manifestPromise =
        alreadyBootstrapped && manifest?.series_slug === slug
          ? Promise.resolve(manifest)
          : activeSeries.manifest_url && (!STORE_BUILD || activeSeries.manifest_url.startsWith(DEVICE_PREFIX))
          ? fetch(resolveApiUrl(activeSeries.manifest_url))
              .then((r) => (r.ok ? (r.json() as Promise<SeriesManifest>) : null))
              .catch(() => null)
          : Promise.resolve(null);

      const scrapedPromise =
        STORE_BUILD
          ? Promise.resolve(null)
          : alreadyBootstrapped && scrapeJobs[slug]
          ? Promise.resolve(scrapeJobs[slug])
          : fetch(resolveApiUrl(`/api/series/scrape-status/${encodeURIComponent(slug)}`))
              .then((r) => (r.ok ? (r.json() as Promise<ScrapeJobStatus>) : null))
              .catch(() => null);

      // Load lightweight paginated chapter summaries (community or private user series)
      const cloudChaptersPromise = activeSeries.is_community
        ? loadCommunitySeriesChaptersPage(slug).catch(() => ({
            items: [] as ChapterSummary[],
            nextCursor: null as PageCursor,
            hasMore: false,
          }))
        : isSignedInReady && user && STORE_BUILD
        ? loadUserReadableChapters(user.uid, slug)
            .catch(() => [] as ChapterSummary[])
            .then((items) => ({ items, nextCursor: null as PageCursor, hasMore: false }))
        : isSignedInReady && user
        ? loadUserSeriesChaptersPage(user.uid, slug).catch(() => ({
            items: [] as ChapterSummary[],
            nextCursor: null as PageCursor,
            hasMore: false,
          }))
        : Promise.resolve({
            items: [] as ChapterSummary[],
            nextCursor: null as PageCursor,
            hasMore: false,
          });

      // Single-doc progress read ONLY for the active manga (if not already loaded)
      const progressPromise =
        isSignedInReady && user && !loadedProgressSlugsRef.current.has(slug)
          ? loadSeriesProgressDoc(user.uid, slug).catch(() => null)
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

      setCachedManifest(slug, fallbackManifest, scrapedData, activeProfileId);
      setManifest(fallbackManifest);
      setCloudChapterList({ slug, items: cloudChPage.items });
      setCloudChaptersCursor(cloudChPage.nextCursor);
      setCloudChaptersHasMore(cloudChPage.hasMore);

      let resolvedCloudLastId = progressBySeries[slug]?.lastChapterId;
      if (progressDoc !== undefined && isSignedInReady) {
        loadedProgressSlugsRef.current.add(slug);
        if (progressDoc) {
          lastCloudProgressRef.current[slug] = progressDoc;
          // This device may have read on without a connection, or another device may have read further
          const here = loadSavedProgress(activeProfileId);
          const local = here?.seriesSlug === slug ? here : null;
          const place =
            local && local.updatedAt > (progressDoc.updatedAt ?? 0)
              ? {
                  ...progressDoc,
                  lastChapterId: local.chapterId,
                  scrollY: local.scrollY,
                  panelId: local.panelId,
                  panelNumber: local.panelNumber,
                }
              : progressDoc;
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
        fallbackManifest.chapters || [],
        cloudChPage.items,
        scrapedData?.chapters ?? [],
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
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeSeries?.series_slug, user?.uid, profileReady]);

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
    ]);
  }, [activeSeries?.series_slug, manifest, cloudChapterList, activeScrapeJob, customChapters]);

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
        if (STORE_BUILD) return null;
        const url = chapterFetchUrl(slug, summary);
        if (!url) return null;
        const res = await fetch(url, { cache: 'no-cache' });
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

        const res = await fetch(fetchUrl);
        if (!res.ok) throw new Error(`Failed to load ${summary.title} (${res.status})`);
        const data = (await res.json()) as ChapterData;
        const normalized = normalizeChapterData(data);
        setCachedChapter(slug, normalized, profileId);
        bulkSeedWordTranslations(harvestChapterWordGlosses(normalized));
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

    if (customChapters[currentChapterId]) {
      const normalized = normalizeChapterData(customChapters[currentChapterId]);
      setChapterData(normalized);
      bulkSeedWordTranslations(harvestChapterWordGlosses(normalized));
      setLoading(false);
      setError(null);
      return;
    }

    const summary = allChapterSummaries.find((c) => c.chapter_id === currentChapterId);
    if (!summary) return;

    // 1. If chapter already has inline panels in memory, render immediately
    if (summary.panels && summary.panels.length > 0) {
      const normalized = normalizeChapterData({
        chapter_id: summary.chapter_id,
        chapter_number: summary.chapter_number,
        title: summary.title,
        title_kana: summary.title_kana,
        source_uri: summary.source_uri,
        panels: summary.panels,
      });
      setCachedChapter(slug, normalized, activeProfileId);
      bulkSeedWordTranslations(harvestChapterWordGlosses(normalized));
      setChapterData(normalized);
      setLoading(false);
      setError(null);
      return;
    }

    // 2. Synchronous in-memory chapter LRU cache hit (0ms — zero spinner!)
    const syncCached = getCachedChapterSync(slug, summary.chapter_id, activeProfileId);
    if (syncCached && (!summary.has_spaced_kana || !syncCached.is_live_scraped)) {
      setChapterData(syncCached);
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
      setChapterData(normalized);
      setLoading(false);
      bulkSeedWordTranslations(harvestChapterWordGlosses(normalized));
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
      // 3. Persistent IndexedDB chapter cache hit (survives reloads & restarts, 0 network calls!)
      const idbCached = await getCachedChapter(slug, summary.chapter_id, activeProfileId);
      if (cancelled) return;
      if (idbCached && (!summary.has_spaced_kana || !idbCached.is_live_scraped)) {
        applyLoadedChapter(normalizeChapterData(idbCached));
        return;
      }

      // Only show loading state when we genuinely have to hit the network/Firestore
      setLoading(true);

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
        if (cancelled) return;
        setError(err instanceof Error ? err.message : 'Unable to load chapter panels.');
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
      const latest = await loadLatestChapter(activeSeries, summary);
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

  // Background idle prefetching:
  // (a) Warm local word cache from server's persistent dictionary for any unglossed words in this chapter (0 Gemini calls)
  // (b) Quietly prefetch the NEXT chapter JSON + first 2 panel images so "Next Chapter" opens instantaneously
  useEffect(() => {
    if (!chapterData || !activeSeries) return;
    const slug = activeSeries.series_slug;
    const chapterKey = `${slug}::${chapterData.chapter_id}`;

    let cancelled = false;

    const runIdleTasks = () => {
      if (cancelled) return;

      // (a) Single batch server cache lookup for signed-in users only (login-only translations)
      if (user && !warmedWordChaptersRef.current.has(chapterKey)) {
        warmedWordChaptersRef.current.add(chapterKey);
        const missingWords = collectMissingChapterWords(
          chapterData,
          (normKey, raw) =>
            hasCachedWordTranslation(normKey) || Boolean(lookupWordGloss(raw).gloss)
        );
        if (missingWords.length > 0) {
          void getFirebaseAuthHeaders()
            .then((authHeaders) => {
              if (!authHeaders.Authorization) return null;
              return fetch(resolveApiUrl('/api/translate/words/cache-lookup'), {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', ...authHeaders },
                body: JSON.stringify({ words: missingWords }),
              });
            })
            .then((r) => (r && r.ok ? (r.json() as Promise<{ hits?: Record<string, CachedWordTranslation> }>) : null))
            .then((payload) => {
              if (!payload?.hits) return;
              const entries = Object.entries(payload.hits).map(([key, entry]) => ({ key, entry }));
              if (entries.length > 0) {
                bulkSeedWordTranslations(entries);
              }
            })
            .catch(() => {});
        }
      }

      // (b) Prefetch the next chapter JSON into memory + IndexedDB and warm its first 2 panel images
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
  const savePendingPlaceRef = useRef<(() => void) | null>(null);
  useEffect(() => {
    const saveNow = () => {
      if (!document.hidden || !savePendingPlaceRef.current) return;
      if (cloudScrollTimerRef.current !== null) window.clearTimeout(cloudScrollTimerRef.current);
      savePendingPlaceRef.current();
    };
    document.addEventListener('visibilitychange', saveNow);
    return () => document.removeEventListener('visibilitychange', saveNow);
  }, []);

  // Persist reading progress per profile & debounce sync to Firestore (>= 3s, skipping no-ops & small jitter)
  const persistProgressRecord = useCallback(
    (seriesSlug: string, nextRecord: SeriesProgressRecord, syncCloudImmediately = false) => {
      setLocalProgressMap((prev) => ({ ...prev, [seriesSlug]: nextRecord }));
      writeScopedStorage(
        window.localStorage,
        PROGRESS_STORAGE_KEY,
        activeProfileId,
        JSON.stringify({
          seriesSlug,
          chapterId: nextRecord.lastChapterId,
          scrollY: nextRecord.scrollY,
          panelId: nextRecord.panelId,
          panelNumber: nextRecord.panelNumber,
          readChapters: nextRecord.readChapters,
          updatedAt: Date.now(),
        })
      );

      if (user && profileReady) {
        setCloudProgressMap((prev) => ({ ...prev, [seriesSlug]: nextRecord }));

        if (!shouldSyncProgressToCloud(lastCloudProgressRef.current[seriesSlug], nextRecord, syncCloudImmediately)) {
          return;
        }

        if (syncCloudImmediately) {
          if (cloudScrollTimerRef.current !== null) {
            window.clearTimeout(cloudScrollTimerRef.current);
            cloudScrollTimerRef.current = null;
          }
          savePendingPlaceRef.current = null;
          void saveSeriesProgressCloud(user.uid, nextRecord)
            .then(() => {
              lastCloudProgressRef.current[seriesSlug] = nextRecord;
            })
            .catch(() => {});
        } else {
          if (cloudScrollTimerRef.current !== null) {
            window.clearTimeout(cloudScrollTimerRef.current);
          }
          const savePlace = () => {
            cloudScrollTimerRef.current = null;
            savePendingPlaceRef.current = null;
            if (!shouldSyncProgressToCloud(lastCloudProgressRef.current[seriesSlug], nextRecord, false)) {
              return;
            }
            void saveSeriesProgressCloud(user.uid, nextRecord)
              .then(() => {
                lastCloudProgressRef.current[seriesSlug] = nextRecord;
              })
              .catch(() => {});
          };
          savePendingPlaceRef.current = savePlace;
          cloudScrollTimerRef.current = window.setTimeout(savePlace, 3000);
        }
      }
    },
    [user, profileReady, activeProfileId]
  );

  // Track scroll position for reading progress
  useEffect(() => {
    // Panel Lab reports its own panel
    if (activeView !== 'reader' || readerViewMode === 'panel-lab') return;
    if (!activeSeries || !currentChapterId || !chapterData) return;

    const slug = activeSeries.series_slug;
    let timer: number | null = null;
    const onScroll = () => {
      if (timer !== null) return;
      timer = window.setTimeout(() => {
        timer = null;
        const currentRead = progressBySeries[slug]?.readChapters ?? [];
        const shown = Array.from(document.querySelectorAll<HTMLElement>('article[data-panel-id]')).findIndex(
          (el) => el.getBoundingClientRect().bottom > window.innerHeight / 3
        );
        persistProgressRecord(
          slug,
          {
            seriesSlug: slug,
            lastChapterId: currentChapterId,
            scrollY: Math.round(window.scrollY),
            readChapters: currentRead,
            panelId: chapterData.panels[shown]?.panel_id,
            panelNumber: shown + 1,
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
  }, [activeView, readerViewMode, activeSeries, currentChapterId, chapterData, progressBySeries, persistProgressRecord]);

  /** Automatic bookmark while reading in Panel Lab. */
  const handlePanelShown = useCallback(
    (panel: PanelData, panelNumber: number) => {
      if (!activeSeries || !chapterData) return;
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
    [activeSeries, chapterData, progressBySeries, persistProgressRecord]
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
    if (!activeSeries || !cloudChaptersCursor || loadingMoreCloudChapters) return;
    if (!activeSeries.is_community && (!user || !profileReady)) return;
    setLoadingMoreCloudChapters(true);
    try {
      const page = activeSeries.is_community
        ? await loadCommunitySeriesChaptersPage(activeSeries.series_slug, {
            cursor: cloudChaptersCursor,
          })
        : await loadUserSeriesChaptersPage(user!.uid, activeSeries.series_slug, {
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
  }, [user, profileReady, activeSeries, cloudChaptersCursor, loadingMoreCloudChapters]);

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

  const handleSpeakJapanese = useCallback(
    (params: {
      id: string;
      kana: string;
      originalJp?: string;
      kind: 'word' | 'sentence';
      syncTokens?: SyncTokenInput[];
      voiceOverride?: VoiceId;
      rateOverride?: number;
    }) => {
      if (speakingId === params.id || loadingSpeechId === params.id) {
        stopJapaneseSpeech();
        setSpeakingId(null);
        setSpeakingWordIndex(null);
        setLoadingSpeechId(null);
        return;
      }

      const speechText = prepareJapaneseSpeechText(params.kana, params.originalJp);
      if (!speechText) return;

      setActionNotice(null);
      setSpeakingId(null);
      setSpeakingWordIndex(null);
      setLoadingSpeechId(params.id);

      void playJapaneseSpeech({
        id: params.id,
        text: speechText,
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
      handleSpeakJapanese({
        id: `preview-${voice}`,
        kana: 'こんにちは！ いっしょ に まんが を よみましょう。',
        originalJp: 'こんにちは！一緒に漫画を読みましょう。',
        kind: 'sentence',
        voiceOverride: voice,
        rateOverride: rate,
      });
    },
    [handleSpeakJapanese]
  );

  const scrollToPanelId = useCallback((panelId: string) => {
    if (readerViewMode === 'panel-lab') {
      setLabJump({ panelId });
      return;
    }
    const escaped =
      typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
        ? CSS.escape(panelId)
        : panelId.replace(/"/g, '\\"');
    const targetEl = document.querySelector<HTMLElement>(`article[data-panel-id="${escaped}"]`);
    if (targetEl) {
      targetEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
    setHighlightedPanelId(panelId);
    if (highlightTimerRef.current !== null) {
      window.clearTimeout(highlightTimerRef.current);
    }
    highlightTimerRef.current = window.setTimeout(() => {
      setHighlightedPanelId((cur) => (cur === panelId ? null : cur));
      highlightTimerRef.current = null;
    }, 2400);
  }, [readerViewMode]);

  // Automatically jump to a pending bookmark panel once the target series + chapter finishes rendering
  useEffect(() => {
    const pending = pendingBookmarkTargetRef.current;
    if (!pending || activeView !== 'reader' || loading || !chapterData || !activeSeries) return;
    if (pending.seriesSlug !== activeSeries.series_slug || pending.chapterId !== chapterData.chapter_id) {
      return;
    }
    pendingBookmarkTargetRef.current = null;
    pendingScrollRestoreRef.current = null;
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        scrollToPanelId(pending.panelId);
      });
    });
  }, [activeView, loading, chapterData, activeSeries, scrollToPanelId]);

  useEffect(() => {
    return () => {
      stopJapaneseSpeech();
      if (highlightTimerRef.current !== null) {
        window.clearTimeout(highlightTimerRef.current);
      }
    };
  }, []);

  const handleSelectSeries = useCallback((slug: string) => {
    stopJapaneseSpeech();
    setSpeakingId(null);
    setLoadingSpeechId(null);
    pendingScrollRestoreRef.current = null;
    pendingChapterRestoreRef.current = null;
    pendingBookmarkTargetRef.current = null;
    setActiveView('reader');
    setActiveSeriesSlug(slug);
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  const handleSelectChapter = useCallback(
    (chapterId: string, markPreviousId?: string) => {
      stopJapaneseSpeech();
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
          return;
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
        return;
      }
      setLocalBookmarks((prev) => removeBookmark(prev, id));
    },
    [user, profileReady]
  );

  const handleJumpToBookmark = useCallback(
    (bookmark: Pick<MangaBookmark, 'seriesSlug' | 'chapterId' | 'panelId'>) => {
      stopJapaneseSpeech();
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
            scrollToPanelId(bookmark.panelId);
          });
        } else {
          pendingBookmarkTargetRef.current = {
            seriesSlug: bookmark.seriesSlug,
            chapterId: bookmark.chapterId,
            panelId: bookmark.panelId,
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
          const errMsg = initial.error || 'Could not start auto-scrape.';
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

        const poll = async () => {
          try {
            const statusRes = await fetch(
              resolveApiUrl(`/api/series/scrape-status/${encodeURIComponent(slug)}`)
            );
            if (!statusRes.ok) return;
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
                  await publishUserSeriesAndChaptersAtomic(
                    user.uid,
                    updatedSeries,
                    statusData.chapters,
                    existingChIds
                  );
                  setCloudSeries((prev) => [
                    ...prev.filter((s) => s.series_slug !== slug),
                    updatedSeries,
                  ]);
                } catch {
                  // Non-fatal if user lacks verified email or quota hit
                }
              }
            }
          } catch {
            // Keep polling briefly on transient hiccup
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
            error: err instanceof Error ? err.message : 'Auto-scrape request failed.',
            chapters: [],
          },
        }));
      }
    },
    [user, profileReady, cloudChapterList]
  );

  const handleConvertAllCloud = useCallback(
    async (runCloudOcr = true) => {
      try {
        const authHeaders = await getFirebaseAuthHeaders();
        const res = await fetch(resolveApiUrl('/api/series/convert-all'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...authHeaders },
          body: JSON.stringify({
            runCloudOcr,
            ocrChaptersPerSeries: runCloudOcr ? 1000 : 0,
            series: allSeries.map((s) => ({
              seriesSlug: s.series_slug,
              englishTitle: s.english_title,
              startUrl: s.start_url,
            })),
          }),
        });
        const initial = (await res.json()) as BatchConvertStatus & { error?: string };
        if (!res.ok) {
          const errMsg = initial.error || 'Could not start cloud batch conversion.';
          if (res.status === 401 || res.status === 403) {
            setActionNotice({ message: errMsg, requiresAuth: res.status === 401 });
          }
          setBatchConvertState((prev) => ({
            ...prev,
            status: 'error',
            error: errMsg,
          }));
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
          error: err instanceof Error ? err.message : 'Batch conversion failed.',
        }));
      }
    },
    [allSeries, fetchLibrary]
  );

  /** Saves a chapter to the signed-in account so other devices get it. Returns false if that failed. */
  const saveChapterToAccount = useCallback(
    async (chapter: ChapterData, dataUrl: string): Promise<boolean> => {
      if (!activeSeries || activeSeries.is_community || !user || !profileReady) return true;
      if (!dataUrl && !canStorePanelsDoc(chapter.panels)) return false;
      const updatedSeries: SeriesEntry = {
        ...activeSeries,
        chapter_count: Math.max(activeSeries.chapter_count, allChapterSummaries.length),
      };
      try {
        await publishUserSeriesAndChaptersAtomic(user.uid, updatedSeries, [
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
        ]);
      } catch (err) {
        console.warn('Could not save the chapter to the account:', err);
        return false;
      }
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
  const announce = useCallback(async (title: string, body: string) => {
    if (!(await notifyInBackground(title, body))) setActionNotice({ message: `${title}. ${body}` });
  }, []);

  const handleConvertCurrentChapterCloud = useCallback(async () => {
    if (!activeSeries || !chapterData?.source_uri) return;
    setChapterConverting(true);
    setChapterConvertError(null);
    try {
      const res = await runConversion(
        '/api/series/convert-chapter',
        {
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            seriesSlug: activeSeries.series_slug,
            chapterId: chapterData.chapter_id,
            chapterNumber: chapterData.chapter_number,
            episodeUrl: chapterData.source_uri,
          }),
        },
        setConversionProgress
      );
      const payload = await res.json();
      if (!res.ok) {
        const errMsg = payload.error || 'Cloud spaced-kana conversion failed.';
        if (res.status === 401 || res.status === 429) {
          setActionNotice({ message: errMsg, requiresAuth: res.status === 401 });
        }
        setChapterConvertError(errMsg);
        void notifyInBackground('Conversion stopped', errMsg);
        return;
      }
      const converted = normalizeChapterData(payload as ChapterData);
      setChapterData(converted);
      void announce('Ready to read', `${converted.title} is converted.`);
      addCustomChapters(activeSeries.series_slug, [converted]);
      setCachedChapter(activeSeries.series_slug, converted, activeProfileId);
      await saveChapterToAccount(
        converted,
        `/data/processed/${activeSeries.series_slug}/${converted.chapter_id}/data.json`
      );
    } catch (err) {
      setChapterConvertError(err instanceof Error ? err.message : 'Cloud conversion failed.');
    } finally {
      setChapterConverting(false);
    }
  }, [activeSeries, chapterData, activeProfileId, addCustomChapters, announce, saveChapterToAccount]);

  useEffect(() => {
    setSplitError(null);
  }, [activeSeriesSlug, currentChapterId]);

  const handleSplitCurrentChapterPanels = useCallback(async () => {
    if (!chapterData || chapterData.panels.length === 0) return;
    setSplittingPanels(true);
    setSplitError(null);
    try {
      const slug = activeSeries?.series_slug || activeSeriesSlug || 'chapter';
      const res = await runConversion(
        '/api/panels/split-chapter',
        {
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            seriesSlug: slug,
            chapterId: chapterData.chapter_id,
            chapterTitle: chapterData.title,
            panels: chapterData.panels,
            useAi: Boolean(user),
          }),
        },
        setConversionProgress
      );
      const payload = (await res.json()) as {
        panels?: PanelData[];
        panelSplitMode?: ChapterData['panel_split_mode'];
        aiFailedPages?: number;
        updatedAt?: number;
        /** Why the pages were cut without AI, if they were. */
        notice?: string;
        error?: string;
      };
      if (!res.ok) {
        const errMsg = payload.error || 'Could not cut manga pages into panels.';
        if (res.status === 401 || res.status === 429) {
          setActionNotice({ message: errMsg, requiresAuth: res.status === 401 });
        }
        setSplitError(errMsg);
        return;
      }
      if (!Array.isArray(payload.panels) || payload.panels.length === 0) {
        setSplitError('No panels were returned for this chapter.');
        return;
      }
      const nextChapter = normalizeChapterData({
        ...chapterData,
        panels: payload.panels,
        panel_split_mode: payload.panelSplitMode ?? chapterData.panel_split_mode,
        updated_at: payload.updatedAt,
      });
      if (payload.notice) {
        setSplitError(payload.notice);
      } else if (payload.aiFailedPages) {
        setSplitError(`Text on ${payload.aiFailedPages} page(s) could not be read. Try again in a few minutes.`);
      }
      setChapterData(nextChapter);
      void announce('Panels are ready', `${nextChapter.title}: ${nextChapter.panels.length} panels.`);
      addCustomChapters(slug, [nextChapter]);
      setCachedChapter(slug, nextChapter, activeProfileId);
      const dataUrl = allChapterSummaries.find((c) => c.chapter_id === nextChapter.chapter_id)?.data_url ?? '';
      if (!(await saveChapterToAccount(nextChapter, dataUrl))) {
        setSplitError('Panels are cut on this device, but could not be saved to your account.');
      }
    } catch (err) {
      setSplitError(err instanceof Error ? err.message : 'Panel splitting request failed.');
    } finally {
      setSplittingPanels(false);
    }
  }, [chapterData, user, activeSeries, activeSeriesSlug, activeProfileId, allChapterSummaries, addCustomChapters, announce, saveChapterToAccount]);

  const handleReadFromLink = useCallback(
    async (url: string, englishTitle: string) => {
      const res = await fetch(resolveApiUrl('/api/series/lookup'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(await getFirebaseAuthHeaders()) },
        body: JSON.stringify({ url }),
      });
      const found = (await res.json()) as {
        title?: string;
        author?: string;
        publisher?: string;
        coverImageUrl?: string;
        error?: string;
      };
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
      const { series } = validated;

      setCustomSeries((prev) => [...prev.filter((s) => s.series_slug !== series.series_slug), series]);
      if (user && profileReady) {
        try {
          await publishUserSeriesAndChaptersAtomic(user.uid, series, []);
          setCloudSeries((prev) => [
            ...prev.filter((s) => s.series_slug !== series.series_slug),
            { ...series, created_by_uid: user.uid },
          ]);
        } catch {
          // Saved again when the episode list is ready
        }
      }
      linkToConvertRef.current = series.series_slug;
      await handleAutoScrapeSeries(series);
      setChapterData(null);
      setLoading(true);
      handleSelectSeries(series.series_slug);
    },
    [user, profileReady, handleAutoScrapeSeries, handleSelectSeries]
  );

  // A new link opens on its first episode as soon as that is found, and is then made readable.
  useEffect(() => {
    const slug = activeSeries?.series_slug;
    if (!slug || linkToConvertRef.current !== slug) return;
    const first = allChapterSummaries[0];
    if (!first) return;
    if (currentChapterId !== first.chapter_id) {
      setCurrentChapterId(first.chapter_id);
      return;
    }
    if (!chapterData || chapterData.source_uri !== first.source_uri) return;
    linkToConvertRef.current = null;
    if (chapterData.is_live_scraped && !chapterData.requires_purchase) {
      void handleConvertCurrentChapterCloud();
    }
  }, [activeSeries, allChapterSummaries, currentChapterId, chapterData, handleConvertCurrentChapterCloud]);

  const handleUploadComplete = useCallback(
    async (result: UploadedPipelineResult) => {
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

      let finalActiveSlug = result.series.series_slug;

      if (user && profileReady) {
        // Save to user's private profile library
        await publishUserSeriesAndChaptersAtomic(user.uid, result.series, publishInputs);
        for (const ch of result.chapters) {
          cloudChapterPanelsCacheRef.current.set(
            `${result.series.series_slug}::${ch.chapter_id}`,
            { panels: ch.panels, updatedAt: ch.updated_at ?? 0 }
          );
        }
        setCloudSeries((prev) => [
          ...prev.filter((s) => s.series_slug !== result.series.series_slug),
          result.series,
        ]);

        // Also publish to the public Community Gallery if toggled on
        if (result.shareToCommunity) {
          try {
            const communityEntry = await publishCommunitySeriesAndChaptersAtomic(
              user,
              result.series,
              publishInputs
            );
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
            setActionNotice({
              message:
                err instanceof Error
                  ? `Saved to your profile, but community publish failed: ${err.message}`
                  : 'Saved to your profile, but community publish failed.',
            });
          }
        }
      } else {
        setCustomSeries((prev) => [
          ...prev.filter((s) => s.series_slug !== result.series.series_slug),
          result.series,
        ]);
      }

      addCustomChapters(finalActiveSlug, result.chapters);
      setActiveSeriesSlug(finalActiveSlug);
      setManifest({ ...result.manifest, series_slug: finalActiveSlug });
      if (result.chapters[0]) {
        setCurrentChapterId(result.chapters[0].chapter_id);
      }
      setActiveView('reader');
      window.scrollTo({ top: 0, behavior: 'auto' });
    },
    [user, profileReady]
  );

  const handleComicSaved = useCallback(
    ({ series, manifest: savedManifest, chapter }: SavedComic) => {
      setCustomSeries((prev) => [...prev.filter((s) => s.series_slug !== series.series_slug), series]);
      setCachedManifest(series.series_slug, savedManifest, null, activeProfileId);
      setCachedChapter(series.series_slug, chapter, activeProfileId);
      pendingChapterRestoreRef.current = chapter.chapter_id;
      setActiveSeriesSlug(series.series_slug);
      setManifest(savedManifest);
      setCurrentChapterId(chapter.chapter_id);
      setIsUploadModalOpen(false);
      setActiveView('reader');
      window.scrollTo({ top: 0, behavior: 'auto' });
    },
    [activeProfileId]
  );

  const handleDeleteComic = useCallback(
    async (slug: string) => {
      await deleteComic(activeProfileId, slug);
      setCustomSeries((prev) => prev.filter((s) => s.series_slug !== slug));
      setActiveSeriesSlug((cur) => (cur === slug ? librarySeries[0]?.series_slug ?? '' : cur));
    },
    [activeProfileId, librarySeries]
  );

  const handleImportLocalChapter = useCallback((imported: ChapterData) => {
    addCustomChapters(activeSeries?.series_slug ?? '', [imported]);
    pendingScrollRestoreRef.current = null;
    setActiveView('reader');
    setCurrentChapterId(imported.chapter_id);
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [activeSeries?.series_slug, addCustomChapters]);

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
        const errMsg = data.error || 'Update check failed.';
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
        error: 'Network unavailable — offline mode active.',
      });
    }
  }, [activeSeries, chapterData]);

  const handleGoogleSignIn = useCallback(async () => {
    setAuthError(null);
    try {
      await signInWithGoogle();
      setActionNotice(null);
    } catch (err) {
      const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
      const friendlyMessage = formatGoogleSignInError(err, ua);
      setAuthError(friendlyMessage);
      setActionNotice({
        message: friendlyMessage,
        requiresAuth: true,
      });
    }
  }, []);

  const handleSignOut = useCallback(async () => {
    setAuthError(null);
    try {
      await signOutUser();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Unable to sign out.');
    }
  }, []);

  const handleOpenAccountLegal = useCallback((tab: AccountLegalTab = 'account') => {
    setAccountLegalModalState({ open: true, tab });
  }, []);

  const handleClearLocalProfileData = useCallback(async () => {
    const profileToClear = activeProfileId;
    clearProfileStorage(window.localStorage, profileToClear, PROFILE_STORAGE_KEYS);
    await clearProfileCaches(profileToClear);
    if (isNativeApp) await deleteProfileComics(profileToClear);
    setCustomSeries([]);
    setCustomChaptersBySeries({});
    if (!user) {
      setSettings({ ...DEFAULT_SETTINGS });
      setLocalIslandItems([]);
      setLocalBookmarks([]);
      setLocalProgressMap({});
    }
  }, [activeProfileId, user]);

  const handleDeleteAccountAndCloudData = useCallback(async () => {
    if (!user) return;
    const uid = user.uid;
    // 1. Delete uploaded comics and all user-owned Firestore documents while still authenticated
    await deleteAllUploadedComicFiles();
    await deleteAllUserCloudData(uid);
    // 2. Wipe all device-local profile storage & IndexedDB caches for this UID
    clearProfileStorage(window.localStorage, uid, PROFILE_STORAGE_KEYS);
    await clearProfileCaches(uid);
    if (isNativeApp) await deleteProfileComics(uid);
    // 3. Permanently delete the Firebase Auth account (reauthenticates if session is stale)
    await deleteCurrentAuthUser();
    // 4. Switch active profile cleanly to Guest
    setLastActiveProfileId(window.localStorage, GUEST_PROFILE_ID);
  }, [user]);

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
        await clearSeriesCaches(slug, activeProfileId);
        setActiveSeriesSlug((cur) => (cur === slug ? librarySeries[0]?.series_slug ?? '' : cur));
        setActionNotice({ message: `Deleted ${series.english_title}.` });
      } catch (err) {
        setActionNotice({
          message: err instanceof Error ? err.message : 'This comic could not be deleted. Please try again.',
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
        setActionNotice({ message: 'Removed community upload from the gallery.' });
      } catch (err) {
        setActionNotice({
          message:
            err instanceof Error ? err.message : 'Unable to delete this community upload.',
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
            ? `Removed "${report.seriesTitle}" and resolved report.`
            : action === 'dismiss'
            ? 'Report dismissed.'
            : 'Report resolved.',
      });
    },
    []
  );

  const activeSeriesTitle = activeSeries
    ? !settings.showOriginalJp && activeSeries.series_title_kana
      ? activeSeries.series_title_kana
      : activeSeries.series_title
    : '';

  const activeChapterTitle = chapterData
    ? !settings.showOriginalJp && chapterData.title_kana
      ? chapterData.title_kana
      : chapterData.title
    : activeSeries && allChapterSummaries.length === 0
    ? activeSeries.english_title
    : 'Loading chapter...';

  const fetchWordTranslation = useCallback(async (target: InspectionTarget) => {
    const reqId = ++wordTranslateReqRef.current;
    const normWord = normalizeWordCacheKey(target.kana);

    const authHeaders = await getFirebaseAuthHeaders();
    if (!authHeaders.Authorization) {
      setInspectionTarget((prev) =>
        prev && prev.kind === 'word' && prev.kana === target.kana
          ? {
              ...prev,
              translating: false,
              translation: '',
              translationError: 'Sign in with Google to translate words.',
              translationRequiresAuth: true,
            }
          : prev
      );
      return;
    }

    // Double-check persistent word-level cache first (sentence-independent: identical words never translate twice)
    const cachedHit = getCachedWordTranslation(target.kana);
    if (cachedHit) {
      setInspectionTarget((prev) => {
        if (!prev || prev.kind !== 'word' || prev.kana !== target.kana) return prev;
        return {
          ...prev,
          translation: cachedHit.translation,
          originalJp: cachedHit.kanji || prev.originalJp,
          translating: false,
          translationError: undefined,
          translationRequiresAuth: false,
        };
      });
      return;
    }

    setInspectionTarget((prev) =>
      prev && prev.kind === 'word' && prev.kana === target.kana
        ? { ...prev, translating: true, translationError: undefined, translationRequiresAuth: false }
        : prev
    );

    try {
      const flightKey = `${normWord || target.kana}|auth`;
      type WordLookupOutcome =
        | { status: 'ok'; data: CachedWordTranslation }
        | { status: 'auth_required'; message: string }
        | { status: 'error'; message: string };

      const outcome = await coalesceInFlight(
        inFlightWordLookups as unknown as Map<string, Promise<WordLookupOutcome>>,
        flightKey,
        async (): Promise<WordLookupOutcome> => {
          const res = await fetch(resolveApiUrl('/api/translate/word'), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...authHeaders },
            body: JSON.stringify({
              word: target.kana,
              sentenceKana: target.contextSentenceKana || '',
              sentenceJp: target.contextSentenceJp || '',
              sentenceTranslation: target.contextSentenceTranslation || '',
            }),
          });
          const data = (await res.json()) as {
            translation?: string;
            kanji?: string;
            error?: string;
            code?: string;
          };
          if (res.status === 401 || data.code === 'AUTH_REQUIRED') {
            return {
              status: 'auth_required',
              message: data.error || 'Sign in with Google to translate uncached words.',
            };
          }
          if (!res.ok || !data.translation) {
            return {
              status: 'error',
              message: data.error || 'Translation unavailable right now.',
            };
          }

          const built: CachedWordTranslation = {
            translation: data.translation.trim(),
            kanji: (data.kanji || '').trim(),
          };
          setCachedWordTranslation(target.kana, built);
          return { status: 'ok', data: built };
        }
      );

      if (wordTranslateReqRef.current !== reqId) return;
      if (outcome.status === 'ok') {
        setInspectionTarget((prev) => {
          if (!prev || prev.kind !== 'word' || prev.kana !== target.kana) return prev;
          return {
            ...prev,
            translation: outcome.data.translation,
            originalJp: outcome.data.kanji || prev.originalJp,
            translating: false,
            translationError: undefined,
            translationRequiresAuth: false,
          };
        });
      } else if (outcome.status === 'auth_required') {
        setInspectionTarget((prev) => {
          if (!prev || prev.kind !== 'word' || prev.kana !== target.kana) return prev;
          return {
            ...prev,
            translating: false,
            translationError: outcome.message,
            translationRequiresAuth: true,
          };
        });
      } else {
        setInspectionTarget((prev) => {
          if (!prev || prev.kind !== 'word' || prev.kana !== target.kana) return prev;
          return {
            ...prev,
            translating: false,
            translationError: outcome.message,
            translationRequiresAuth: false,
          };
        });
      }
    } catch {
      if (wordTranslateReqRef.current !== reqId) return;
      setInspectionTarget((prev) => {
        if (!prev || prev.kind !== 'word' || prev.kana !== target.kana) return prev;
        return {
          ...prev,
          translating: false,
          translationError: 'Translation unavailable right now.',
          translationRequiresAuth: false,
        };
      });
    }
  }, []);

  // Automatically clear sign-in notices and retry/reveal pending translations once the user signs in
  useEffect(() => {
    if (!user) return;
    setActionNotice(null);
    if (inspectionTarget?.translationRequiresAuth) {
      if (inspectionTarget.kind === 'word') {
        const cached = getCachedWordTranslation(inspectionTarget.kana);
        const dictHit = lookupWordGloss(inspectionTarget.kana);
        const resolved = cached?.translation || dictHit.gloss || '';
        if (resolved) {
          setInspectionTarget((prev) =>
            prev && prev.kind === 'word' && prev.kana === inspectionTarget.kana
              ? {
                  ...prev,
                  translation: resolved,
                  originalJp: cached?.kanji || dictHit.kanji || prev.originalJp,
                  translating: false,
                  translationError: undefined,
                  translationRequiresAuth: false,
                }
              : prev
          );
        } else {
          void fetchWordTranslation(inspectionTarget);
        }
      } else if (inspectionTarget.kind === 'sentence') {
        setInspectionTarget((prev) =>
          prev && prev.kind === 'sentence' && prev.kana === inspectionTarget.kana
            ? {
                ...prev,
                translation: prev.contextSentenceTranslation || prev.translation,
                translationError: undefined,
                translationRequiresAuth: false,
              }
            : prev
        );
      }
    }
  }, [user, inspectionTarget, fetchWordTranslation]);

  // On-demand single-doc saved check when inspecting a word/sentence (avoids loading all Island docs)
  const checkIslandSavedOnDemand = useCallback(
    (kind: 'word' | 'sentence', kana: string) => {
      if (!user || !profileReady) return;
      const id = makeIslandItemId(kind, kana);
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
    (token: ResolvedWordToken, dialogue: DialogueEntry) => {
      if (!user && !STORE_BUILD) {
        setInspectionTarget({
          kind: 'word',
          kana: token.kana,
          originalJp: token.surface || token.kana,
          romaji: token.romaji,
          translation: '',
          seriesTitle: activeSeries?.english_title || activeSeriesTitle,
          chapterTitle: activeChapterTitle,
          translating: false,
          translationError: 'Sign in with Google to translate words.',
          translationRequiresAuth: true,
          contextSentenceKana: dialogue.spaced_kana,
          contextSentenceJp: dialogue.original_jp,
          contextSentenceTranslation: resolveDialogueTranslation(dialogue),
        });
        return;
      }

      checkIslandSavedOnDemand('word', token.kana);
      // Look up by normalized word ONLY (independent of sentence) so identical words never translate twice
      const cached = getCachedWordTranslation(token.kana);
      const knownTranslation = cached?.translation || token.gloss || '';
      const knownKanji = cached?.kanji || token.surface || token.kana;

      if (!cached && token.gloss) {
        setCachedWordTranslation(token.kana, {
          translation: token.gloss,
          kanji: token.surface || '',
        });
      }

      const nextTarget: InspectionTarget = {
        kind: 'word',
        kana: token.kana,
        originalJp: knownKanji,
        romaji: token.romaji,
        translation: knownTranslation,
        seriesTitle: activeSeries?.english_title || activeSeriesTitle,
        chapterTitle: activeChapterTitle,
        translating: !knownTranslation,
        contextSentenceKana: dialogue.spaced_kana,
        contextSentenceJp: dialogue.original_jp,
        contextSentenceTranslation: resolveDialogueTranslation(dialogue),
      };

      setInspectionTarget(nextTarget);
      if (!knownTranslation) {
        void fetchWordTranslation(nextTarget);
      }
    },
    [user, activeSeries, activeSeriesTitle, activeChapterTitle, fetchWordTranslation, checkIslandSavedOnDemand]
  );

  const handleInspectSentence = useCallback(
    (dialogue: DialogueEntry) => {
      const sentenceTranslation = resolveDialogueTranslation(dialogue);
      if (!user && !STORE_BUILD) {
        setInspectionTarget({
          kind: 'sentence',
          kana: dialogue.spaced_kana,
          originalJp: dialogue.original_jp,
          romaji: resolveDialogueRomaji(dialogue),
          translation: '',
          seriesTitle: activeSeries?.english_title || activeSeriesTitle,
          chapterTitle: activeChapterTitle,
          translationError: 'Sign in with Google to view sentence translations.',
          translationRequiresAuth: true,
          contextSentenceTranslation: sentenceTranslation,
        });
        return;
      }

      checkIslandSavedOnDemand('sentence', dialogue.spaced_kana);
      setInspectionTarget({
        kind: 'sentence',
        kana: dialogue.spaced_kana,
        originalJp: dialogue.original_jp,
        romaji: resolveDialogueRomaji(dialogue),
        translation: sentenceTranslation,
        seriesTitle: activeSeries?.english_title || activeSeriesTitle,
        chapterTitle: activeChapterTitle,
      });
    },
    [user, activeSeries, activeSeriesTitle, activeChapterTitle, checkIslandSavedOnDemand]
  );

  const handleToggleSaveInspection = useCallback(
    (target: InspectionTarget) => {
      const id = makeIslandItemId(target.kind, target.kana);
      const alreadySaved = savedItemIds.has(id);
      const cleanItem = {
        kind: target.kind,
        kana: target.kana,
        originalJp: target.originalJp,
        romaji: target.romaji,
        translation: target.translation || '',
        seriesTitle: target.seriesTitle,
        chapterTitle: target.chapterTitle,
      };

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
          void upsertCloudIslandItem(user.uid, { ...cleanItem, id, savedAt }).catch(() => {});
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
        return;
      }
      setLocalIslandItems((prev) => removeIslandItem(prev, id));
    },
    [user, profileReady, cloudIslandItems]
  );

  const inspectionIsSaved = inspectionTarget
    ? savedItemIds.has(makeIslandItemId(inspectionTarget.kind, inspectionTarget.kana))
    : false;

  const currentChapterIsRead = currentChapterId
    ? isChapterRead(activeReadChapters, currentChapterId)
    : false;

  return (
    <div
      className="min-h-dvh flex flex-col"
      style={{
        backgroundColor: 'var(--reader-bg)',
        color: 'var(--reader-text)',
      }}
    >
      {/* Breathable Top Bar: Mobile shows Brand + Account + Display; Desktop shows full top nav */}
      <header
        inert={labCoversScreen}
        className="sticky top-0 z-30 min-h-14 border-b px-3 sm:px-6 flex flex-wrap items-center justify-between gap-x-3 sm:gap-x-6 max-w-full"
        style={{
          backgroundColor: 'var(--reader-bg)',
          borderColor: 'var(--reader-border)',
          paddingTop: 'env(safe-area-inset-top, 0px)',
        }}
      >
        {/* Zone 1: Brand Title */}
        <button
          type="button"
          onClick={() => {
            setActiveView('reader');
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          className="text-base sm:text-lg font-bold tracking-tight whitespace-nowrap shrink-0 text-left min-h-[44px] flex items-center"
        >
          KanaPanel
        </button>

        {/* Zone 2: Desktop single-line text navigation links (Mobile uses dedicated thumb-zone bottom bar) */}
        <nav
          aria-label="Primary navigation"
          className="hidden sm:flex items-center gap-5 text-sm font-semibold"
        >
          <button
            type="button"
            onClick={() => setActiveView('reader')}
            aria-current={activeView === 'reader' ? 'page' : undefined}
            className={`min-h-[44px] whitespace-nowrap shrink-0 border-b-2 transition-colors ${
              activeView === 'reader' ? 'opacity-100' : 'opacity-75 hover:opacity-100 border-transparent'
            }`}
            style={{
              borderBottomColor: activeView === 'reader' ? 'var(--reader-accent)' : 'transparent',
            }}
          >
            Reader
          </button>

          <button
            type="button"
            onClick={() => setActiveView('gallery')}
            aria-current={activeView === 'gallery' ? 'page' : undefined}
            className={`min-h-[44px] whitespace-nowrap shrink-0 border-b-2 transition-colors ${
              activeView === 'gallery' ? 'opacity-100' : 'opacity-75 hover:opacity-100 border-transparent'
            }`}
            style={{
              borderBottomColor: activeView === 'gallery' ? 'var(--reader-accent)' : 'transparent',
            }}
          >
            {STORE_BUILD ? 'My comics' : 'Gallery'}
          </button>

          <button
            type="button"
            onClick={() => setActiveView('island')}
            aria-current={activeView === 'island' ? 'page' : undefined}
            className={`min-h-[44px] whitespace-nowrap shrink-0 border-b-2 transition-colors tabular-nums ${
              activeView === 'island' ? 'opacity-100' : 'opacity-75 hover:opacity-100 border-transparent'
            }`}
            style={{
              borderBottomColor: activeView === 'island' ? 'var(--reader-accent)' : 'transparent',
            }}
          >
            {islandBadgeCount > 0 ? `Island (${islandBadgeCount})` : 'Island'}
          </button>

          {!STORE_BUILD && (<button
            type="button"
            onClick={() => setActiveView('pipeline')}
            aria-current={activeView === 'pipeline' ? 'page' : undefined}
            className={`min-h-[44px] whitespace-nowrap shrink-0 border-b-2 transition-colors ${
              activeView === 'pipeline' ? 'opacity-100' : 'opacity-75 hover:opacity-100 border-transparent'
            }`}
            style={{
              borderBottomColor: activeView === 'pipeline' ? 'var(--reader-accent)' : 'transparent',
            }}
          >
            Pipeline
          </button>)}
        </nav>

        {/* Zone 3: Account + Display Action */}
        <div className="flex flex-wrap items-center gap-2 max-w-full">
          {user ? (
            <button
              type="button"
              onClick={() => setActiveView('gallery')}
              aria-label={`Signed in as ${user.displayName || 'user'}`}
              className="min-h-[44px] min-w-[44px] px-2 sm:px-2.5 rounded-xl border flex items-center justify-center gap-1.5 shrink-0"
              style={{
                borderColor: 'var(--reader-border)',
                backgroundColor: 'var(--reader-surface)',
              }}
            >
              {user.photoURL ? (
                <img
                  src={user.photoURL}
                  alt=""
                  className="w-6 h-6 rounded-full object-cover shrink-0"
                />
              ) : (
                <span className="text-xs font-bold">{(user.displayName || 'U').slice(0, 1)}</span>
              )}
              <span className="hidden md:inline text-xs font-bold truncate max-w-[90px]">
                {user.displayName?.split(' ')[0] || 'Account'}
              </span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void handleGoogleSignIn()}
              aria-label="Sign in with Google"
              className="min-h-[44px] px-3 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
              style={{
                borderColor: 'var(--reader-border)',
                backgroundColor: 'var(--reader-surface)',
                color: 'var(--reader-text)',
              }}
            >
              <LogIn className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Sign In</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setIsDisplayDrawerOpen(true)}
            aria-label="Open display and accessibility controls"
            className="min-h-[44px] px-3 sm:px-3.5 rounded-xl text-xs sm:text-sm font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-opacity hover:opacity-90"
            style={{
              backgroundColor: 'var(--reader-accent)',
              color: 'var(--reader-accent-fg)',
            }}
          >
            <SlidersHorizontal className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Display</span>
          </button>
        </div>
      </header>

      {/* Non-intrusive Action / Sign-In Notice Banner (for uncached audio, OCR, upload, or rate limits) */}
      {actionNotice && !inspectionTarget && (
        <div
          role="status"
          data-testid="action-notice-banner"
          className={`border-b px-4 sm:px-6 py-3 ${labCoversScreen ? 'fixed top-0 inset-x-0 z-50' : ''}`}
          style={{
            backgroundColor: 'var(--reader-surface)',
            borderColor: 'var(--reader-border)',
          }}
        >
          <div className="max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs sm:text-sm font-semibold leading-snug">
              {actionNotice.message}
            </p>
            <div className="flex items-center gap-2 shrink-0">
              {actionNotice.requiresAuth && !user && (
                <button
                  type="button"
                  data-testid="action-notice-signin-btn"
                  onClick={() => void handleGoogleSignIn()}
                  className="min-h-[40px] px-3.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap"
                  style={{
                    backgroundColor: 'var(--reader-accent)',
                    color: 'var(--reader-accent-fg)',
                  }}
                >
                  <LogIn className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Sign in with Google</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setActionNotice(null)}
                aria-label="Dismiss notice"
                className="min-h-[40px] min-w-[40px] rounded-xl border flex items-center justify-center"
                style={{ borderColor: 'var(--reader-border)' }}
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Content (with bottom safe padding for fixed mobile tab bar) */}
      <main className="flex-1 w-full max-w-full min-w-0 pb-20 sm:pb-0">
        {activeView === 'gallery' ? (
          <Suspense
            fallback={
              <div className="py-20 text-center text-sm" style={{ color: 'var(--reader-text-muted)' }}>
                Loading gallery...
              </div>
            }
          >
            {STORE_BUILD ? (
              <StoreLibraryView
                user={user}
                authReady={authReady}
                authError={authError}
                seriesList={allSeries}
                activeSeriesSlug={activeSeries?.series_slug ?? ''}
                onSignIn={() => void handleGoogleSignIn()}
                onOpenAccount={() => handleOpenAccountLegal('account')}
                onAddComic={() => openUploadModal()}
                onSelectSeries={handleSelectSeries}
                onDeleteComic={handleDeleteComic}
              />
            ) : (
            <MangaGalleryView
              user={user}
              isAdmin={isAdmin}
              authReady={authReady}
              authError={authError}
              seriesList={allSeries}
              activeSeriesSlug={activeSeries?.series_slug ?? ''}
              progressBySeries={progressBySeries}
              bookmarks={bookmarks}
              scrapeJobs={scrapeJobs}
              batchConvertState={batchConvertState}
              showOriginalJp={settings.showOriginalJp}
              openReports={openReports}
              onSignIn={() => void handleGoogleSignIn()}
              onSignOut={() => void handleSignOut()}
              onSelectSeries={handleSelectSeries}
              onJumpToBookmark={handleJumpToBookmark}
              onReadFromLink={handleReadFromLink}
              onDeleteOwnSeries={handleDeleteOwnSeries}
              onAutoScrapeSeries={handleAutoScrapeSeries}
              onConvertAllCloud={handleConvertAllCloud}
              onOpenUploadModal={() => openUploadModal()}
              onOpenAccountLegal={handleOpenAccountLegal}
              onReportCommunitySeries={(series) => setReportingSeries(series)}
              onDeleteCommunitySeries={handleDeleteCommunitySeries}
              onResolveModerationReport={handleResolveModerationReport}
              hasMoreCloudSeries={Boolean(user && profileReady && cloudSeriesHasMore)}
              loadingMoreCloudSeries={loadingMoreCloudSeries}
              onLoadMoreCloudSeries={() => void handleLoadMoreCloudSeries()}
              hasMoreCommunitySeries={communitySeriesHasMore}
              loadingMoreCommunitySeries={loadingMoreCommunitySeries}
              onLoadMoreCommunitySeries={() => void handleLoadMoreCommunitySeries()}
              hasMoreReports={Boolean(isAdmin && user && profileReady && openReportsHasMore)}
              loadingMoreReports={loadingMoreReports}
              onLoadMoreReports={() => void handleLoadMoreReports()}
            />
            )}
          </Suspense>
        ) : activeView === 'pipeline' ? (
          <Suspense
            fallback={
              <div className="py-20 text-center text-sm" style={{ color: 'var(--reader-text-muted)' }}>
                Loading pipeline guide...
              </div>
            }
          >
            <PipelineGuideView onOpenUploadModal={() => openUploadModal()} />
          </Suspense>
        ) : activeView === 'island' ? (
          <Suspense
            fallback={
              <div className="py-20 text-center text-sm" style={{ color: 'var(--reader-text-muted)' }}>
                Loading Language Island...
              </div>
            }
          >
            <LanguageIslandView
              items={islandItems}
              settings={settings}
              speakingId={speakingId}
              loadingSpeechId={loadingSpeechId}
              serverCounts={user && profileReady ? cloudIslandCounts : null}
              activeFilter={islandFilter}
              onFilterChange={setIslandFilter}
              loadingItems={Boolean(user && profileReady && loadingCloudIsland)}
              hasMore={Boolean(user && profileReady && cloudIslandHasMore)}
              loadingMore={loadingMoreCloudIsland}
              onLoadMore={() => void handleLoadMoreIsland()}
              onSpeakText={handleSpeakJapanese}
              onRemoveItem={handleRemoveIslandItem}
              onBackToReader={() => setActiveView('reader')}
            />
          </Suspense>
        ) : !activeSeries && !chapterData && !error && (!authReady || (user && !cloudLibraryChecked)) ? (
          <p role="status" className="py-20 text-center text-lg font-semibold">
            Opening your comics...
          </p>
        ) : !activeSeries && !chapterData && !loading && !error ? (
          <EmptyLibrary
            onSignIn={STORE_BUILD && !user ? () => void handleGoogleSignIn() : undefined}
            onReadLink={STORE_BUILD ? undefined : () => setActiveView('gallery')}
            onUploadPages={() => openUploadModal()}
            onUploadProcessed={() => openUploadModal('python-folder')}
          />
        ) : (
          <div className="w-full lg:max-w-6xl lg:mx-auto lg:px-6 lg:py-8 lg:grid lg:grid-cols-[minmax(0,1fr)_340px] lg:gap-10 items-start">
            {/* Primary Vertical Graphic-Novel Stream */}
            <div className="w-full min-w-0">
              {/* Chapter Title & Quick Controls Bar */}
              <div
                inert={labCoversScreen}
                className="px-4 sm:px-6 py-5 border-b space-y-4"
                style={{ borderColor: 'var(--reader-border)' }}
              >
                <div className="space-y-1">
                  <div
                    className="text-xs font-semibold flex flex-wrap items-center gap-2 tabular-nums"
                    style={{ color: 'var(--reader-text-muted)' }}
                  >
                    <span>{activeSeries?.english_title || 'Manga Library'}</span>
                    {activeSeriesTitle && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span lang="ja">{activeSeriesTitle}</span>
                      </>
                    )}
                    <span aria-hidden="true">·</span>
                    <span>
                      {chapterData
                        ? `${chapterData.panels.length} ${chapterData.is_live_scraped ? 'pages' : 'panels'}`
                        : `${allChapterSummaries.length} ch`}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {activeReadChapters.length}/{allChapterSummaries.length} read
                    </span>
                  </div>

                  <h1
                    lang="ja"
                    data-testid="chapter-title"
                    className="reader-dialogue text-2xl sm:text-3xl font-bold leading-snug"
                    style={{
                      textWrap: 'balance',
                      fontFamily: getFontCssFamily(settings.fontFamily),
                      letterSpacing: LETTER_SPACING_VALUES[settings.letterSpacing],
                    }}
                  >
                    {activeChapterTitle}
                  </h1>
                  {activeSeries && (activeSeries.original_author || activeSeries.source_type === 'scraped') && (
                    <p data-testid="reader-credit" className="text-base font-semibold leading-relaxed">
                      {activeSeries.original_author && <>By {activeSeries.original_author}. </>}
                      {activeSeries.source_type === 'scraped' &&
                        (chapterData?.source_uri || activeSeries.start_url).startsWith('https://') && (
                          <a
                            href={chapterData?.source_uri || activeSeries.start_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="underline underline-offset-4"
                          >
                            Read the original on {activeSeries.source_publisher || activeSeries.source_site}
                          </a>
                        )}
                    </p>
                  )}
                </div>

                {/* Large touch-friendly inline quick controls (clean 2-col grid on mobile) */}
                <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 sm:gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      setChapterDrawerTab('chapters');
                      setIsChapterDrawerOpen(true);
                    }}
                    className="min-h-[48px] px-3 sm:px-4 rounded-xl border text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 whitespace-nowrap"
                    style={{
                      borderColor: 'var(--reader-border)',
                      backgroundColor: 'var(--reader-surface)',
                      color: 'var(--reader-text)',
                    }}
                  >
                    <BookOpen className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span className="truncate">Chapters ({allChapterSummaries.length})</span>
                  </button>

                  {currentChapterId && (
                    <button
                      type="button"
                      onClick={() => handleToggleChapterRead(currentChapterId)}
                      aria-pressed={currentChapterIsRead}
                      data-testid="toggle-chapter-read-btn"
                      className="min-h-[48px] px-3 sm:px-4 rounded-xl border text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 whitespace-nowrap"
                      style={{
                        borderColor: currentChapterIsRead
                          ? 'var(--reader-accent)'
                          : 'var(--reader-border)',
                        backgroundColor: currentChapterIsRead
                          ? 'var(--reader-accent)'
                          : 'var(--reader-surface)',
                        color: currentChapterIsRead
                          ? 'var(--reader-accent-fg)'
                          : 'var(--reader-text)',
                      }}
                    >
                      {currentChapterIsRead ? (
                        <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                      ) : (
                        <Circle className="w-4 h-4 shrink-0" aria-hidden="true" />
                      )}
                      <span>{currentChapterIsRead ? 'Read' : 'Mark Read'}</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() =>
                      setSettings((prev) => ({
                        ...prev,
                        showOriginalJp: !prev.showOriginalJp,
                      }))
                    }
                    className="min-h-[48px] px-3 sm:px-4 rounded-xl border text-xs sm:text-sm font-bold whitespace-nowrap"
                    style={{
                      borderColor: 'var(--reader-border)',
                      backgroundColor: settings.showOriginalJp
                        ? 'var(--reader-accent)'
                        : 'var(--reader-surface)',
                      color: settings.showOriginalJp
                        ? 'var(--reader-accent-fg)'
                        : 'var(--reader-text)',
                    }}
                  >
                    {settings.showOriginalJp ? 'Original JP' : 'Spaced Kana'}
                  </button>

                  {!STORE_BUILD && activeSeries && activeSeries.source_type !== 'uploaded' && (
                    <button
                      type="button"
                      disabled={activeScrapeJob?.status === 'running'}
                      onClick={() => void handleAutoScrapeSeries(activeSeries)}
                      data-testid="reader-auto-scrape-btn"
                      className="min-h-[48px] px-3 sm:px-4 rounded-xl border text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 whitespace-nowrap disabled:opacity-55"
                      style={{
                        borderColor: 'var(--reader-border)',
                        backgroundColor: 'var(--reader-surface)',
                        color: 'var(--reader-text)',
                      }}
                    >
                      <RefreshCw
                        className={`w-4 h-4 shrink-0 ${
                          activeScrapeJob?.status === 'running' ? 'animate-spin' : ''
                        }`}
                        aria-hidden="true"
                      />
                      <span className="truncate">
                        {activeScrapeJob?.status === 'running'
                          ? `Loading (${activeScrapeJob.discoveredCount})...`
                          : 'Refresh episodes'}
                      </span>
                    </button>
                  )}

                  {/* Isolated Reader Mode Toggle: Classic Vertical Stream vs Experimental Panel Lab */}
                  <div
                    role="group"
                    aria-label="Reader layout mode"
                    className="col-span-2 sm:col-span-1 inline-flex items-center p-1 rounded-xl border min-h-[48px]"
                    style={{
                      borderColor: 'var(--reader-border)',
                      backgroundColor: 'var(--reader-surface)',
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => setReaderViewMode('stream')}
                      aria-pressed={readerViewMode === 'stream'}
                      data-testid="reader-mode-stream"
                      className="flex-1 sm:flex-none min-h-[40px] px-3 rounded-lg text-xs sm:text-sm font-bold whitespace-nowrap transition-colors"
                      style={{
                        backgroundColor:
                          readerViewMode === 'stream' ? 'var(--reader-accent)' : 'transparent',
                        color:
                          readerViewMode === 'stream'
                            ? 'var(--reader-accent-fg)'
                            : 'var(--reader-text)',
                      }}
                    >
                      Stream
                    </button>
                    <button
                      type="button"
                      onClick={() => setReaderViewMode('panel-lab')}
                      aria-pressed={readerViewMode === 'panel-lab'}
                      data-testid="reader-mode-panel-lab"
                      className="flex-1 sm:flex-none min-h-[40px] px-3 rounded-lg text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors"
                      style={{
                        backgroundColor:
                          readerViewMode === 'panel-lab' ? 'var(--reader-accent)' : 'transparent',
                        color:
                          readerViewMode === 'panel-lab'
                            ? 'var(--reader-accent-fg)'
                            : 'var(--reader-text)',
                      }}
                    >
                      <Scissors className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>Panel Lab</span>
                    </button>
                  </div>
                </div>

                {/* Per-Manga Resume Bookmark Bar (visible whenever active manga has saved bookmarks) */}
                {latestActiveBookmark && (
                  <div
                    data-testid="resume-bookmark-bar"
                    className="rounded-xl border px-3 py-2 flex flex-wrap items-center justify-between gap-2"
                    style={{
                      borderColor: 'var(--reader-border)',
                      backgroundColor: 'var(--reader-surface)',
                    }}
                  >
                    <div className="flex items-center gap-2 min-w-0 text-xs font-bold tabular-nums">
                      <Bookmark className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span className="truncate">
                        Bookmark: Ch. {latestActiveBookmark.chapterNumber} · Panel {latestActiveBookmark.panelNumber}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleJumpToBookmark(latestActiveBookmark)}
                        data-testid="resume-bookmark-jump-btn"
                        className="min-h-[44px] px-3.5 rounded-lg text-xs font-bold whitespace-nowrap"
                        style={{
                          backgroundColor: 'var(--reader-accent)',
                          color: 'var(--reader-accent-fg)',
                        }}
                      >
                        Jump
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setChapterDrawerTab('bookmarks');
                          setIsChapterDrawerOpen(true);
                        }}
                        data-testid="open-bookmarks-drawer-btn"
                        className="min-h-[44px] px-3 rounded-lg border text-xs font-bold whitespace-nowrap tabular-nums"
                        style={{
                          borderColor: 'var(--reader-border)',
                          backgroundColor: 'var(--reader-bg)',
                          color: 'var(--reader-text)',
                        }}
                      >
                        All ({activeSeriesBookmarks.length})
                      </button>
                    </div>
                  </div>
                )}

                {activeScrapeJob && activeScrapeJob.status === 'running' && (
                  <p role="status" className="text-xs font-bold tabular-nums">
                    Loading {activeSeries?.english_title}: {activeScrapeJob.discoveredCount} episode(s) found so
                    far ({activeScrapeJob.latestTitle})...
                  </p>
                )}

                {chapterData?.is_live_scraped && !chapterData.requires_purchase && chapterData.source_uri && (
                  <div className="pt-1 space-y-2">
                    <button
                      type="button"
                      disabled={chapterConverting}
                      onClick={() => void handleConvertCurrentChapterCloud()}
                      data-testid="convert-chapter-cloud-btn"
                      className="min-h-[48px] px-4 rounded-xl font-bold text-sm inline-flex items-center gap-2 disabled:opacity-55"
                      style={{
                        backgroundColor: 'var(--reader-accent)',
                        color: 'var(--reader-accent-fg)',
                      }}
                    >
                      <RefreshCw
                        className={`w-4 h-4 shrink-0 ${chapterConverting ? 'animate-spin' : ''}`}
                        aria-hidden="true"
                      />
                      <span>
                        {chapterConverting
                          ? 'Converting...'
                          : 'Convert Chapter to Spaced Kana'}
                      </span>
                    </button>
                    {chapterConverting && <ConversionProgressBar progress={conversionProgress} />}
                    {chapterConvertError && (
                      <p role="alert" className="text-xs font-bold">
                        {chapterConvertError}
                      </p>
                    )}
                  </div>
                )}
              </div>

              {/* Loading / Error / Paywalled / Vertical Panel Stream */}
              {loading ? (
                <div
                  role="status"
                  className="px-6 py-16 text-center space-y-3"
                  style={{ color: 'var(--reader-text-muted)' }}
                >
                  <p className="text-lg font-semibold">Loading panels...</p>
                </div>
              ) : error ? (
                <div
                  role="alert"
                  className="mx-4 sm:mx-6 my-8 p-6 rounded-2xl border space-y-4"
                  style={{
                    borderColor: 'var(--reader-border)',
                    backgroundColor: 'var(--reader-surface)',
                  }}
                >
                  <p className="text-base font-bold">Could not load chapter data</p>
                  <p className="text-sm" style={{ color: 'var(--reader-text-muted)' }}>
                    {error}
                  </p>
                  <button
                    type="button"
                    onClick={() => void fetchLibrary()}
                    className="min-h-[48px] px-5 rounded-xl font-bold text-sm"
                    style={{
                      backgroundColor: 'var(--reader-accent)',
                      color: 'var(--reader-accent-fg)',
                    }}
                  >
                    Retry
                  </button>
                </div>
              ) : chapterData?.requires_purchase ? (
                <div
                  className="mx-4 sm:mx-6 my-8 p-6 rounded-2xl border space-y-4"
                  style={{
                    borderColor: 'var(--reader-border)',
                    backgroundColor: 'var(--reader-surface)',
                  }}
                >
                  <p className="text-lg font-bold">Publisher Locked Chapter</p>
                  <p className="text-sm leading-relaxed" style={{ color: 'var(--reader-text-muted)' }}>
                    This episode requires a publisher pass/coin unlock on {activeSeries?.source_site}, so its pages
                    cannot be downloaded publicly. Select another free/public chapter from Chapters.
                  </p>
                </div>
              ) : chapterData && readerViewMode === 'panel-lab' ? (
                <Suspense
                  fallback={
                    <div
                      role="status"
                      className="px-6 py-16 text-center text-sm font-semibold"
                      style={{ color: 'var(--reader-text-muted)' }}
                    >
                      Loading Panel Lab...
                    </div>
                  }
                >
                  <PanelFocusLab
                    chapter={chapterData}
                    settings={settings}
                    savedItemIds={savedItemIds}
                    bookmarkedPanelKeys={bookmarkedPanelKeys}
                    speakingId={speakingId}
                    speakingWordIndex={speakingWordIndex}
                    loadingSpeechId={loadingSpeechId}
                    splittingPanels={splittingPanels}
                    splitProgress={conversionProgress}
                    splitError={splitError}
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
                    onOpenStream={() => {
                      setLabFullScreen(false);
                      setReaderViewMode('stream');
                    }}
                    isSignedIn={Boolean(user)}
                    onRequestSplitPanels={() => void handleSplitCurrentChapterPanels()}
                    onSpeakText={handleSpeakJapanese}
                    onToggleBookmark={handleTogglePanelBookmark}
                    onZoomPanel={(p, num) => setLightboxState({ panel: p, panelNumber: num })}
                    onInspectWord={handleInspectWord}
                    onInspectSentence={handleInspectSentence}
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
              ) : chapterData ? (
                <div data-testid="panel-stream" className="w-full space-y-8 sm:space-y-10">
                  {chapterData.panels.map((panel, index) => (
                    <PanelStreamItem
                      key={panel.panel_id}
                      panel={panel}
                      panelNumber={index + 1}
                      totalPanels={chapterData.panels.length}
                      settings={settings}
                      savedItemIds={savedItemIds}
                      isBookmarked={bookmarkedPanelKeys.has(`${chapterData.chapter_id}::${panel.panel_id}`)}
                      isHighlighted={highlightedPanelId === panel.panel_id}
                      speakingId={speakingId}
                      activeWordIndex={
                        speakingId && speakingId.startsWith(`panel-${panel.panel_id}-`)
                          ? speakingWordIndex
                          : null
                      }
                      loadingSpeechId={loadingSpeechId}
                      onSpeakText={handleSpeakJapanese}
                      onToggleBookmark={handleTogglePanelBookmark}
                      onZoomPanel={(p, num) => setLightboxState({ panel: p, panelNumber: num })}
                      onInspectWord={handleInspectWord}
                      onInspectSentence={handleInspectSentence}
                    />
                  ))}
                </div>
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
                      ? 'Nothing to read here yet'
                      : `Ready to fetch ${activeSeries?.english_title || activeSeriesTitle}`}
                  </p>
                  <p className="text-sm leading-relaxed" style={{ color: 'var(--reader-text-muted)' }}>
                    {STORE_BUILD
                      ? 'Add page images or a PDF to start reading.'
                      : 'Load the free episodes from the publisher, or upload your own PDF or page images.'}
                  </p>
                  <div className="flex flex-wrap gap-2.5">
                    {!STORE_BUILD && activeSeries && (
                      <button
                        type="button"
                        onClick={() => void handleAutoScrapeSeries(activeSeries)}
                        className="min-h-[48px] px-5 rounded-xl font-bold text-sm inline-flex items-center gap-2"
                        style={{
                          backgroundColor: 'var(--reader-accent)',
                          color: 'var(--reader-accent-fg)',
                        }}
                      >
                        <RefreshCw className="w-4 h-4" aria-hidden="true" />
                        <span>Load episodes</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => openUploadModal()}
                      className="min-h-[48px] px-5 rounded-xl border font-bold text-sm"
                      style={{
                        borderColor: 'var(--reader-border)',
                        backgroundColor: 'var(--reader-bg)',
                        color: 'var(--reader-text)',
                      }}
                    >
                      {STORE_BUILD ? 'Add a comic' : 'Upload PDF / Python'}
                    </button>
                  </div>
                </div>
              )}

              {/* Large Touch-Target Chapter Footer Navigation (Stream mode only; Panel Lab has its own bottom bar) */}
              {chapterData && readerViewMode === 'stream' && (
                <nav aria-label="Chapter navigation" className="px-4 sm:px-6 py-10 space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <button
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
                      <ChevronLeft className="w-5 h-5 shrink-0" aria-hidden="true" />
                      <span className="truncate">
                        {prevChapter
                          ? `Previous: ${formatChapterOrderLabel(prevChapter)}`
                          : 'Previous Chapter'}
                      </span>
                    </button>

                    <button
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
                          ? `Next: ${formatChapterOrderLabel(nextChapter)}`
                          : 'End of Chapters'}
                      </span>
                      <ChevronRight className="w-5 h-5 shrink-0" aria-hidden="true" />
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => setActiveView('gallery')}
                    className="w-full min-h-[52px] px-5 py-3 rounded-xl border font-semibold text-base flex items-center justify-center gap-2"
                    style={{
                      borderColor: 'var(--reader-border)',
                      backgroundColor: 'var(--reader-bg)',
                      color: 'var(--reader-text)',
                    }}
                  >
                    <BookOpen className="w-5 h-5 shrink-0" aria-hidden="true" />
                    <span>{STORE_BUILD ? 'My comics' : 'Browse Manga Gallery'}</span>
                  </button>
                </nav>
              )}
            </div>

            {/* Desktop Sticky Accessibility Controls Sidebar */}
            <aside
              aria-label="Reading display settings"
              inert={labCoversScreen}
              className="hidden lg:block sticky top-20 rounded-2xl border p-5 max-h-[calc(100vh-6rem)] overflow-y-auto"
              style={{
                borderColor: 'var(--reader-border)',
                backgroundColor: 'var(--reader-surface)',
              }}
            >
              <h2 className="text-base font-bold mb-5">Display &amp; Accessibility</h2>
              <AccessibilityControls
                settings={settings}
                onChange={setSettings}
                onPreviewVoice={handlePreviewVoice}
                onOpenAccountLegal={handleOpenAccountLegal}
              />
            </aside>
          </div>
        )}
      </main>

      {/* Fixed Thumb-Zone Mobile Bottom Tab Bar (< 640px) */}
      <nav
        ref={trackTabBarHeight}
        inert={labCoversScreen}
        aria-label="Mobile navigation"
        className="sm:hidden fixed bottom-0 inset-x-0 z-30 border-t grid grid-flow-col auto-cols-fr"
        style={{
          backgroundColor: 'var(--reader-bg)',
          borderColor: 'var(--reader-border)',
          paddingBottom: 'env(safe-area-inset-bottom, 0px)',
        }}
      >
        {(
          [
            { id: 'reader', label: 'Reader', icon: BookOpen },
            { id: 'gallery', label: STORE_BUILD ? 'My comics' : 'Gallery', icon: LayoutGrid },
            {
              id: 'island',
              label: islandBadgeCount > 0 ? `Island (${islandBadgeCount})` : 'Island',
              icon: Bookmark,
            },
            { id: 'pipeline', label: 'Pipeline', icon: Terminal },
          ] as const
        ).filter((tab) => !(STORE_BUILD && tab.id === 'pipeline')).map((tab) => {
          const Icon = tab.icon;
          const active = activeView === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveView(tab.id)}
              aria-current={active ? 'page' : undefined}
              className={`min-h-[56px] py-1.5 px-1 flex flex-col items-center justify-center gap-1 border-t-2 transition-opacity ${
                active ? 'opacity-100' : 'opacity-85'
              }`}
              style={{
                borderTopColor: active ? 'var(--reader-accent)' : 'transparent',
                color: 'var(--reader-text)',
              }}
            >
              <Icon className="w-5 h-5 shrink-0" aria-hidden="true" />
              <span className="text-[11px] font-bold leading-tight text-center max-w-full">
                {tab.label}
              </span>
            </button>
          );
        })}
      </nav>

      {/* Modals & Drawers */}
      <DisplayDrawer
        isOpen={isDisplayDrawerOpen}
        settings={settings}
        onChange={setSettings}
        onPreviewVoice={handlePreviewVoice}
        onOpenAccountLegal={handleOpenAccountLegal}
        onClose={() => setIsDisplayDrawerOpen(false)}
      />

      <ChapterDrawer
        isOpen={isChapterDrawerOpen}
        initialTab={chapterDrawerTab}
        seriesList={allSeries}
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
        onSelectSeries={handleSelectSeries}
        onAutoScrapeSeries={(s) => void handleAutoScrapeSeries(s)}
        onCheckUpdates={() => void handleCheckUpdates()}
        onSelectChapter={(id) => handleSelectChapter(id)}
        onToggleChapterRead={handleToggleChapterRead}
        onJumpToBookmark={handleJumpToBookmark}
        onDeleteBookmark={handleDeleteBookmark}
        onImportLocalChapter={handleImportLocalChapter}
        onOpenGallery={() => setActiveView('gallery')}
        onOpenUploadModal={() => openUploadModal()}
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
            initialMethod={uploadMode === 'python-folder' ? 'processed' : 'plain'}
            profileId={activeProfileId}
            isSignedIn={Boolean(user && profileReady)}
            onSignIn={() => void handleGoogleSignIn()}
            onSaved={handleComicSaved}
            onClose={() => setIsUploadModalOpen(false)}
          />
        </Suspense>
      )}

      {isUploadModalOpen && !STORE_BUILD && (
        <Suspense fallback={null}>
          <UploadPipelineModal
            isOpen={isUploadModalOpen}
            initialMode={uploadMode}
            isSignedIn={Boolean(user && profileReady)}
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
        settings={settings}
        speakingId={speakingId}
        loadingSpeechId={loadingSpeechId}
        speechNotice={actionNotice}
        onSpeakText={handleSpeakJapanese}
        onRetryTranslation={(t) => void fetchWordTranslation(t)}
        onSignIn={() => void handleGoogleSignIn()}
        onChangeTranslationScale={(nextScale) =>
          setSettings((prev) => ({ ...prev, translationScale: nextScale }))
        }
        onToggleSave={handleToggleSaveInspection}
        onClose={() => {
          setInspectionTarget(null);
          setActionNotice(null);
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

      {accountLegalModalState.open && (
        <Suspense fallback={null}>
          <AccountLegalModal
            isOpen={accountLegalModalState.open}
            initialTab={accountLegalModalState.tab}
            user={user}
            activeProfileId={activeProfileId}
            onSignIn={() => void handleGoogleSignIn()}
            onSignOut={() => void handleSignOut()}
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

      <OfflineIndicator />
    </div>
  );
}
