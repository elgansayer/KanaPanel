import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
  SlidersHorizontal,
  Terminal,
} from 'lucide-react';
import { auth, signInWithGoogle, signOutUser } from './firebase';
import {
  deleteCloudBookmark,
  deleteCloudIslandItem,
  ensureUserProfile,
  loadSharedSeriesChapters,
  publishChaptersToGallery,
  publishSeriesToGallery,
  saveSeriesProgressCloud,
  saveUserSettingsCloud,
  subscribeSharedSeriesGallery,
  subscribeUserBookmarks,
  subscribeUserIsland,
  subscribeUserProgress,
  upsertCloudBookmark,
  upsertCloudIslandItem,
} from './services/firestoreService';
import type {
  BatchConvertStatus,
  ChapterData,
  ChapterSummary,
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
import {
  playJapaneseSpeech,
  prepareJapaneseSpeechText,
  stopJapaneseSpeech,
} from './utils/japaneseAudio';
import {
  resolveDialogueRomaji,
  resolveDialogueTranslation,
  type ResolvedWordToken,
} from './utils/japaneseLanguage';
import {
  formatChapterOrderLabel,
  mergeChaptersLists,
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
  sanitizeReadChapters,
  sanitizeSettings,
  SETTINGS_STORAGE_KEY,
  THEME_OPTIONS,
  toggleChapterRead,
  upsertBookmark,
  upsertIslandItem,
} from './utils/readerState';
import { AccessibilityControls } from './components/AccessibilityControls';
import { ChapterDrawer } from './components/ChapterDrawer';
import { DisplayDrawer } from './components/DisplayDrawer';
import { InspectionModal, type InspectionTarget } from './components/InspectionModal';
import { LanguageIslandView } from './components/LanguageIslandView';
import { MangaGalleryView } from './components/MangaGalleryView';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PanelLightbox } from './components/PanelLightbox';
import { PanelStreamItem } from './components/PanelStreamItem';
import { PipelineGuideView } from './components/PipelineGuideView';
import {
  UploadPipelineModal,
  type UploadedPipelineResult,
} from './components/UploadPipelineModal';

type ActiveView = 'reader' | 'gallery' | 'island' | 'pipeline';

function loadInitialSettings(): ReaderSettings {
  try {
    const raw = window.localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    return sanitizeSettings(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

function loadSavedProgress() {
  try {
    const raw = window.localStorage.getItem(PROGRESS_STORAGE_KEY);
    if (!raw) return null;
    return sanitizeProgress(JSON.parse(raw));
  } catch {
    return null;
  }
}

function loadLocalReadMap(): Record<string, SeriesProgressRecord> {
  try {
    const raw = window.localStorage.getItem(READ_CHAPTERS_STORAGE_KEY);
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
        };
      }
    }
    return out;
  } catch {
    return {};
  }
}

function loadSavedIsland(): LanguageIslandItem[] {
  try {
    const raw = window.localStorage.getItem(ISLAND_STORAGE_KEY);
    if (!raw) return [];
    return sanitizeIslandItems(JSON.parse(raw));
  } catch {
    return [];
  }
}

function loadSavedBookmarks(): MangaBookmark[] {
  try {
    const raw = window.localStorage.getItem(BOOKMARKS_STORAGE_KEY);
    if (!raw) return [];
    return sanitizeBookmarks(JSON.parse(raw));
  } catch {
    return [];
  }
}

function loadCustomSeries(): SeriesEntry[] {
  try {
    const raw = window.localStorage.getItem(CUSTOM_SERIES_STORAGE_KEY);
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

export default function App() {
  const [settings, setSettings] = useState<ReaderSettings>(loadInitialSettings);
  const [activeView, setActiveView] = useState<ActiveView>('reader');

  // Firebase Auth & Cloud Sync State
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [profileReady, setProfileReady] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [librarySeries, setLibrarySeries] = useState<SeriesEntry[]>([]);
  const [sharedSeries, setSharedSeries] = useState<SeriesEntry[]>([]);
  const [customSeries, setCustomSeries] = useState<SeriesEntry[]>(loadCustomSeries);
  const [activeSeriesSlug, setActiveSeriesSlug] = useState<string>('');

  const [manifest, setManifest] = useState<SeriesManifest | null>(null);
  const [sharedChapters, setSharedChapters] = useState<ChapterSummary[]>([]);
  const [scrapedChapters, setScrapedChapters] = useState<ChapterSummary[]>([]);
  const [currentChapterId, setCurrentChapterId] = useState<string>('');
  const [chapterData, setChapterData] = useState<ChapterData | null>(null);
  const [customChapters, setCustomChapters] = useState<Record<string, ChapterData>>({});

  const [localIslandItems, setLocalIslandItems] = useState<LanguageIslandItem[]>(loadSavedIsland);
  const [cloudIslandItems, setCloudIslandItems] = useState<LanguageIslandItem[]>([]);
  const [localBookmarks, setLocalBookmarks] = useState<MangaBookmark[]>(loadSavedBookmarks);
  const [cloudBookmarks, setCloudBookmarks] = useState<MangaBookmark[]>([]);
  const [localProgressMap, setLocalProgressMap] =
    useState<Record<string, SeriesProgressRecord>>(loadLocalReadMap);
  const [cloudProgressMap, setCloudProgressMap] = useState<Record<string, SeriesProgressRecord>>({});

  const [scrapeJobs, setScrapeJobs] = useState<Record<string, ScrapeJobStatus>>({});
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
  const [inspectionTarget, setInspectionTarget] = useState<InspectionTarget | null>(null);
  const wordTranslationCacheRef = useRef<Map<string, { translation: string; kanji: string }>>(
    new Map()
  );
  const wordTranslateReqRef = useRef(0);
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const [loadingSpeechId, setLoadingSpeechId] = useState<string | null>(null);

  const [updateState, setUpdateState] = useState<{
    checking: boolean;
    result: SeriesUpdateResult | null;
    error: string | null;
  }>({ checking: false, result: null, error: null });

  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const [isDisplayDrawerOpen, setIsDisplayDrawerOpen] = useState(false);
  const [isChapterDrawerOpen, setIsChapterDrawerOpen] = useState(false);
  const [chapterDrawerTab, setChapterDrawerTab] = useState<'chapters' | 'bookmarks'>('chapters');
  const [isUploadModalOpen, setIsUploadModalOpen] = useState(false);
  const [highlightedPanelId, setHighlightedPanelId] = useState<string | null>(null);
  const [lightboxState, setLightboxState] = useState<{
    panel: PanelData;
    panelNumber: number;
  } | null>(null);

  const pendingScrollRestoreRef = useRef<number | null>(null);
  const pendingChapterRestoreRef = useRef<string | null>(null);
  const pendingBookmarkTargetRef = useRef<{
    seriesSlug: string;
    chapterId: string;
    panelId: string;
  } | null>(null);
  const highlightTimerRef = useRef<number | null>(null);
  const pollTimersRef = useRef<Record<string, number>>({});
  const settingsSyncTimerRef = useRef<number | null>(null);
  const cloudScrollTimerRef = useRef<number | null>(null);
  const initialSettingsLoadedRef = useRef(false);

  const islandItems = user && profileReady ? cloudIslandItems : localIslandItems;
  const bookmarks = user && profileReady ? cloudBookmarks : localBookmarks;
  const progressBySeries = user && profileReady ? cloudProgressMap : localProgressMap;

  // Merge bundled library, shared Firestore gallery, and local custom series
  const allSeries = useMemo(() => {
    const map = new Map<string, SeriesEntry>();
    for (const s of librarySeries) {
      map.set(s.series_slug, s);
    }
    for (const s of sharedSeries) {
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
        });
      }
    }
    for (const s of customSeries) {
      const prev = map.get(s.series_slug);
      if (!prev) {
        map.set(s.series_slug, s);
      } else {
        map.set(s.series_slug, {
          ...prev,
          cover_image_url: prev.cover_image_url || s.cover_image_url,
          chapter_count: Math.max(prev.chapter_count || 0, s.chapter_count || 0),
        });
      }
    }
    return Array.from(map.values());
  }, [librarySeries, sharedSeries, customSeries]);

  const activeSeries = useMemo(
    () => allSeries.find((s) => s.series_slug === activeSeriesSlug) ?? allSeries[0] ?? null,
    [allSeries, activeSeriesSlug]
  );

  const activeReadChapters = useMemo(
    () => (activeSeries ? progressBySeries[activeSeries.series_slug]?.readChapters ?? [] : []),
    [activeSeries, progressBySeries]
  );

  const savedItemIds = useMemo(() => new Set(islandItems.map((i) => i.id)), [islandItems]);

  const activeSeriesBookmarks = useMemo(
    () => (activeSeries ? getSeriesBookmarks(bookmarks, activeSeries.series_slug) : []),
    [bookmarks, activeSeries]
  );

  const latestActiveBookmark = activeSeriesBookmarks[0] ?? null;

  const bookmarkedPanelKeys = useMemo(
    () => new Set(activeSeriesBookmarks.map((bm) => `${bm.chapterId}::${bm.panelId}`)),
    [activeSeriesBookmarks]
  );

  // 1. Firebase Auth listener + ensureUserProfile gate
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (firebaseUser) => {
      setUser(firebaseUser);
      setAuthReady(true);
      setAuthError(null);
      if (!firebaseUser) {
        setProfileReady(false);
        setCloudIslandItems([]);
        setCloudBookmarks([]);
        setCloudProgressMap({});
        return;
      }

      setProfileReady(false);
      void ensureUserProfile(firebaseUser, loadInitialSettings())
        .then((cloudSettings) => {
          initialSettingsLoadedRef.current = true;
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

  // 2. Subscribe to user's private Language Island, Bookmarks & Reading Progress once profile is ready
  useEffect(() => {
    if (!authReady || !user || !profileReady) return;
    const unsubIsland = subscribeUserIsland(user.uid, (items) => {
      setCloudIslandItems(items);
    });
    const unsubBookmarks = subscribeUserBookmarks(user.uid, (items) => {
      setCloudBookmarks(items);
    });
    const unsubProgress = subscribeUserProgress(user.uid, (records) => {
      setCloudProgressMap(records);
    });
    return () => {
      unsubIsland();
      unsubBookmarks();
      unsubProgress();
    };
  }, [authReady, user, profileReady]);

  // 3. Subscribe to shared public Manga Gallery in Firestore
  useEffect(() => {
    const unsub = subscribeSharedSeriesGallery((items) => {
      setSharedSeries(items);
    });
    return unsub;
  }, []);

  // Cleanup scrape polling timers on unmount
  useEffect(() => {
    const timers = pollTimersRef.current;
    return () => {
      Object.values(timers).forEach((id) => window.clearInterval(id));
    };
  }, []);

  // Persist settings locally & debounce sync to Firestore when signed in
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', settings.theme);
    const activeTheme = THEME_OPTIONS.find((t) => t.id === settings.theme);
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme && activeTheme) {
      metaTheme.setAttribute('content', activeTheme.themeColor);
    }
    try {
      window.localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
    } catch {
      // Ignore storage quota errors
    }

    if (user && profileReady) {
      if (initialSettingsLoadedRef.current) {
        initialSettingsLoadedRef.current = false;
        return;
      }
      if (settingsSyncTimerRef.current !== null) {
        window.clearTimeout(settingsSyncTimerRef.current);
      }
      settingsSyncTimerRef.current = window.setTimeout(() => {
        void saveUserSettingsCloud(user, settings).catch(() => {});
      }, 1200);
    }
  }, [settings, user, profileReady]);

  // Persist guest Language Island locally
  useEffect(() => {
    try {
      window.localStorage.setItem(ISLAND_STORAGE_KEY, JSON.stringify(localIslandItems));
    } catch {
      // Ignore storage errors
    }
  }, [localIslandItems]);

  // Persist guest per-manga bookmarks locally
  useEffect(() => {
    try {
      window.localStorage.setItem(BOOKMARKS_STORAGE_KEY, JSON.stringify(localBookmarks));
    } catch {
      // Ignore storage errors
    }
  }, [localBookmarks]);

  // Persist guest read chapters map locally
  useEffect(() => {
    try {
      window.localStorage.setItem(READ_CHAPTERS_STORAGE_KEY, JSON.stringify(localProgressMap));
    } catch {
      // Ignore storage errors
    }
  }, [localProgressMap]);

  // Persist custom manga series locally
  useEffect(() => {
    try {
      window.localStorage.setItem(CUSTOM_SERIES_STORAGE_KEY, JSON.stringify(customSeries));
    } catch {
      // Ignore storage errors
    }
  }, [customSeries]);

  // Load bundled library.json
  const fetchLibrary = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/data/processed/library.json');
      let seriesEntries: SeriesEntry[] = [];
      let defaultSlug = 'one-punch-man';

      if (res.ok) {
        const catalog = (await res.json()) as LibraryCatalog;
        seriesEntries = (catalog.series || []).map((s) => ({
          ...s,
          english_title: s.english_title || s.series_title,
          cover_image_url: s.cover_image_url || '',
        }));
        defaultSlug = catalog.default_series || seriesEntries[0]?.series_slug || 'one-punch-man';
      } else {
        seriesEntries = [
          {
            series_slug: 'one-punch-man',
            english_title: 'One-Punch Man',
            series_title: 'ワンパンマン',
            series_title_kana: 'ワンパンマン',
            cover_image_url: '/src/assets/images/panel_ch1_01_1797338643173.jpg',
            source_site: 'tonarinoyj.jp',
            start_url: 'https://tonarinoyj.jp/episode/13932016480028985383',
            manifest_url: '/data/processed/manifest.json',
            chapter_count: 2,
            source_type: 'bundled',
          },
        ];
      }

      setLibrarySeries(seriesEntries);

      const saved = loadSavedProgress();
      const storedCustom = loadCustomSeries();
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
      setError(err instanceof Error ? err.message : 'Unable to load manga library.');
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchLibrary();
  }, [fetchLibrary]);

  // Load manifest + scraped manifest + Firestore shared chapters whenever activeSeries changes
  useEffect(() => {
    if (!activeSeries) return;

    let cancelled = false;
    setLoading(true);
    setError(null);
    setUpdateState({ checking: false, result: null, error: null });

    const loadAllSources = async () => {
      const slug = activeSeries.series_slug;

      const manifestPromise = activeSeries.manifest_url
        ? fetch(activeSeries.manifest_url)
            .then((r) => (r.ok ? (r.json() as Promise<SeriesManifest>) : null))
            .catch(() => null)
        : Promise.resolve(null);

      const scrapedPromise = fetch(`/api/series/scrape-status/${encodeURIComponent(slug)}`)
        .then((r) => (r.ok ? (r.json() as Promise<ScrapeJobStatus>) : null))
        .catch(() => null);

      const isInFirestoreGallery = sharedSeries.some((s) => s.series_slug === slug);
      const sharedPromise = isInFirestoreGallery
        ? loadSharedSeriesChapters(slug).catch(() => [])
        : Promise.resolve([]);

      const [manifestData, scrapedData, sharedChs] = await Promise.all([
        manifestPromise,
        scrapedPromise,
        sharedPromise,
      ]);

      if (cancelled) return;

      const fallbackManifest: SeriesManifest = manifestData ?? {
        series_slug: slug,
        english_title: activeSeries.english_title,
        series_title: activeSeries.series_title,
        series_title_kana: activeSeries.series_title_kana,
        cover_image_url: activeSeries.cover_image_url,
        source_url: activeSeries.start_url,
        chapters: [],
      };

      setManifest(fallbackManifest);
      setSharedChapters(sharedChs);

      if (scrapedData && scrapedData.chapters.length > 0) {
        setScrapedChapters(scrapedData.chapters);
        setScrapeJobs((prev) => ({ ...prev, [slug]: scrapedData }));
      } else {
        setScrapedChapters([]);
      }

      const merged = mergeChaptersLists([
        fallbackManifest.chapters || [],
        sharedChs,
        scrapedData?.chapters ?? [],
      ]);

      if (merged.length === 0) {
        setCurrentChapterId('');
        setChapterData(null);
        setLoading(false);
        return;
      }

      const cloudLastId = progressBySeries[slug]?.lastChapterId;
      const restoredId = pendingChapterRestoreRef.current || cloudLastId;
      pendingChapterRestoreRef.current = null;

      if (restoredId && merged.some((c) => c.chapter_id === restoredId)) {
        setCurrentChapterId(restoredId);
      } else {
        setCurrentChapterId(merged[0].chapter_id);
      }
    };

    void loadAllSources();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeSeries?.series_slug]);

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

    return mergeChaptersLists([
      manifest?.chapters ?? [],
      sharedChapters,
      activeScrapeJob?.chapters ?? scrapedChapters,
      customList,
    ]);
  }, [manifest, sharedChapters, activeScrapeJob, scrapedChapters, customChapters]);

  // Fetch chapter panels whenever currentChapterId changes
  useEffect(() => {
    if (!currentChapterId) return;

    if (customChapters[currentChapterId]) {
      setChapterData(normalizeChapterData(customChapters[currentChapterId]));
      setLoading(false);
      setError(null);
      return;
    }

    const summary = allChapterSummaries.find((c) => c.chapter_id === currentChapterId);
    if (!summary) return;

    // If Firestore chapter has inline processed panels, render immediately!
    if (summary.panels && summary.panels.length > 0) {
      setChapterData(
        normalizeChapterData({
          chapter_id: summary.chapter_id,
          chapter_number: summary.chapter_number,
          title: summary.title,
          title_kana: summary.title_kana,
          source_uri: summary.source_uri,
          panels: summary.panels,
        })
      );
      setLoading(false);
      setError(null);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);

    const fetchUrl =
      summary.data_url ||
      (summary.source_uri
        ? `/api/gigaviewer/episode?url=${encodeURIComponent(summary.source_uri)}&chapterId=${encodeURIComponent(summary.chapter_id)}&chapterNumber=${summary.chapter_number}`
        : '');

    if (!fetchUrl) {
      setError('Chapter data URL is missing.');
      setLoading(false);
      return;
    }

    fetch(fetchUrl)
      .then((res) => {
        if (!res.ok) throw new Error(`Failed to load ${summary.title} (${res.status})`);
        return res.json() as Promise<ChapterData>;
      })
      .then((data) => {
        if (cancelled) return;
        setChapterData(normalizeChapterData(data));
        setLoading(false);

        if (pendingBookmarkTargetRef.current) {
          pendingScrollRestoreRef.current = null;
        } else if (pendingScrollRestoreRef.current !== null) {
          const targetY = pendingScrollRestoreRef.current;
          pendingScrollRestoreRef.current = null;
          window.requestAnimationFrame(() => {
            window.scrollTo({ top: targetY, behavior: 'auto' });
          });
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : 'Unable to load chapter panels.');
        setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [currentChapterId, allChapterSummaries, customChapters]);

  // Persist reading progress locally & debounce sync to Firestore (>= 2s)
  const persistProgressRecord = useCallback(
    (seriesSlug: string, nextRecord: SeriesProgressRecord, syncCloudImmediately = false) => {
      setLocalProgressMap((prev) => ({ ...prev, [seriesSlug]: nextRecord }));
      try {
        window.localStorage.setItem(
          PROGRESS_STORAGE_KEY,
          JSON.stringify({
            seriesSlug,
            chapterId: nextRecord.lastChapterId,
            scrollY: nextRecord.scrollY,
            readChapters: nextRecord.readChapters,
            updatedAt: Date.now(),
          })
        );
      } catch {
        // Ignore storage errors
      }

      if (user && profileReady) {
        if (syncCloudImmediately) {
          if (cloudScrollTimerRef.current !== null) {
            window.clearTimeout(cloudScrollTimerRef.current);
            cloudScrollTimerRef.current = null;
          }
          void saveSeriesProgressCloud(user.uid, nextRecord).catch(() => {});
        } else {
          if (cloudScrollTimerRef.current !== null) {
            window.clearTimeout(cloudScrollTimerRef.current);
          }
          cloudScrollTimerRef.current = window.setTimeout(() => {
            cloudScrollTimerRef.current = null;
            void saveSeriesProgressCloud(user.uid, nextRecord).catch(() => {});
          }, 2200);
        }
      }
    },
    [user, profileReady]
  );

  // Track scroll position for reading progress
  useEffect(() => {
    if (activeView !== 'reader' || !activeSeries || !currentChapterId || !chapterData) return;

    const slug = activeSeries.series_slug;
    let timer: number | null = null;
    const onScroll = () => {
      if (timer !== null) return;
      timer = window.setTimeout(() => {
        timer = null;
        const currentRead = progressBySeries[slug]?.readChapters ?? [];
        persistProgressRecord(
          slug,
          {
            seriesSlug: slug,
            lastChapterId: currentChapterId,
            scrollY: Math.round(window.scrollY),
            readChapters: currentRead,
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
  }, [activeView, activeSeries, currentChapterId, chapterData, progressBySeries, persistProgressRecord]);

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
      voiceOverride?: VoiceId;
      rateOverride?: number;
    }) => {
      if (speakingId === params.id || loadingSpeechId === params.id) {
        stopJapaneseSpeech();
        setSpeakingId(null);
        setLoadingSpeechId(null);
        return;
      }

      const speechText = prepareJapaneseSpeechText(params.kana, params.originalJp);
      if (!speechText) return;

      setSpeakingId(null);
      setLoadingSpeechId(params.id);

      void playJapaneseSpeech({
        id: params.id,
        text: speechText,
        voice: params.voiceOverride ?? settings.ttsVoice,
        rate: params.rateOverride ?? settings.ttsRate,
        kind: params.kind,
        onStart: () => {
          setLoadingSpeechId((cur) => (cur === params.id ? null : cur));
          setSpeakingId(params.id);
        },
        onEnd: () => {
          setLoadingSpeechId((cur) => (cur === params.id ? null : cur));
          setSpeakingId((cur) => (cur === params.id ? null : cur));
        },
        onError: () => {
          setLoadingSpeechId((cur) => (cur === params.id ? null : cur));
          setSpeakingId((cur) => (cur === params.id ? null : cur));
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
  }, []);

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
          void deleteCloudBookmark(user.uid, id);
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
        void upsertCloudBookmark(user.uid, { ...nextRecord, id, savedAt: Date.now() });
        return;
      }

      setLocalBookmarks((prev) => upsertBookmark(prev, nextRecord));
    },
    [activeSeries, chapterData, bookmarks, user, profileReady, settings.showOriginalJp]
  );

  const handleDeleteBookmark = useCallback(
    (id: string) => {
      if (user && profileReady) {
        void deleteCloudBookmark(user.uid, id);
        return;
      }
      setLocalBookmarks((prev) => removeBookmark(prev, id));
    },
    [user, profileReady]
  );

  const handleJumpToBookmark = useCallback(
    (bookmark: MangaBookmark) => {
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
        const res = await fetch('/api/series/auto-scrape', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            seriesSlug: slug,
            englishTitle: series.english_title,
            startUrl: series.start_url,
            maxChapters: 1000,
          }),
        });
        const initial = (await res.json()) as ScrapeJobStatus & { error?: string };
        if (!res.ok) {
          setScrapeJobs((prev) => ({
            ...prev,
            [slug]: {
              seriesSlug: slug,
              status: 'error',
              discoveredCount: 0,
              maxChapters: 350,
              error: initial.error || 'Could not start auto-scrape.',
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
            const statusRes = await fetch(`/api/series/scrape-status/${encodeURIComponent(slug)}`);
            if (!statusRes.ok) return;
            const statusData = (await statusRes.json()) as ScrapeJobStatus;
            setScrapeJobs((prev) => ({ ...prev, [slug]: statusData }));

            if (statusData.chapters.length > 0 && activeSeriesSlug === slug) {
              setScrapedChapters(statusData.chapters);
            }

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
                  await publishSeriesToGallery(user, updatedSeries);
                  await publishChaptersToGallery(user, slug, statusData.chapters);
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
    [activeSeriesSlug, user, profileReady]
  );

  const handleConvertAllCloud = useCallback(
    async (runCloudOcr = true) => {
      try {
        const res = await fetch('/api/series/convert-all', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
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
          setBatchConvertState((prev) => ({
            ...prev,
            status: 'error',
            error: initial.error || 'Could not start cloud batch conversion.',
          }));
          return;
        }
        setBatchConvertState(initial);

        if (pollTimersRef.current.__batch_all__) {
          window.clearInterval(pollTimersRef.current.__batch_all__);
        }

        const pollBatch = async () => {
          try {
            const stRes = await fetch('/api/series/convert-all-status');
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

  const handleConvertCurrentChapterCloud = useCallback(async () => {
    if (!activeSeries || !chapterData?.source_uri) return;
    setChapterConverting(true);
    setChapterConvertError(null);
    try {
      const res = await fetch('/api/series/convert-chapter', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          seriesSlug: activeSeries.series_slug,
          chapterId: chapterData.chapter_id,
          chapterNumber: chapterData.chapter_number,
          episodeUrl: chapterData.source_uri,
        }),
      });
      const payload = await res.json();
      if (!res.ok) {
        setChapterConvertError(payload.error || 'Cloud spaced-kana conversion failed.');
        return;
      }
      const converted = normalizeChapterData(payload as ChapterData);
      setChapterData(converted);
      setCustomChapters((prev) => ({ ...prev, [converted.chapter_id]: converted }));
      if (user && profileReady) {
        try {
          await publishSeriesToGallery(user, {
            ...activeSeries,
            chapter_count: Math.max(activeSeries.chapter_count, allChapterSummaries.length),
          });
          await publishChaptersToGallery(user, activeSeries.series_slug, [
            {
              chapter_id: converted.chapter_id,
              chapter_number: converted.chapter_number,
              title: converted.title,
              title_kana: converted.title_kana,
              panel_count: converted.panels.length,
              data_url: `/data/processed/${activeSeries.series_slug}/${converted.chapter_id}/data.json`,
              source_uri: converted.source_uri,
              has_spaced_kana: true,
              fullPanels: converted.panels,
            },
          ]);
        } catch {
          // Non-fatal
        }
      }
    } catch (err) {
      setChapterConvertError(err instanceof Error ? err.message : 'Cloud conversion failed.');
    } finally {
      setChapterConverting(false);
    }
  }, [activeSeries, chapterData, user, profileReady, allChapterSummaries.length]);

  const handleAddAndAutoScrape = useCallback(
    async (series: SeriesEntry) => {
      setCustomSeries((prev) => [
        ...prev.filter((s) => s.series_slug !== series.series_slug),
        series,
      ]);
      if (user && profileReady) {
        try {
          await publishSeriesToGallery(user, series);
        } catch {
          // Will retry after auto-scrape
        }
      }
      await handleAutoScrapeSeries(series);
    },
    [user, profileReady, handleAutoScrapeSeries]
  );

  const handleUploadComplete = useCallback(
    async (result: UploadedPipelineResult) => {
      setCustomSeries((prev) => [
        ...prev.filter((s) => s.series_slug !== result.series.series_slug),
        result.series,
      ]);

      const nextCustomChapters: Record<string, ChapterData> = {};
      for (const ch of result.chapters) {
        nextCustomChapters[ch.chapter_id] = ch;
      }
      setCustomChapters((prev) => ({ ...prev, ...nextCustomChapters }));

      if (user && profileReady) {
        await publishSeriesToGallery(user, result.series);
        await publishChaptersToGallery(
          user,
          result.series.series_slug,
          result.chapters.map((ch) => ({
            chapter_id: ch.chapter_id,
            chapter_number: ch.chapter_number,
            title: ch.title,
            title_kana: ch.title_kana,
            panel_count: ch.panels.length,
            data_url: ch.data_url,
            source_uri: ch.source_uri,
            has_spaced_kana: true,
            fullPanels: ch.panels,
          }))
        );
      }

      setActiveSeriesSlug(result.series.series_slug);
      setManifest(result.manifest);
      if (result.chapters[0]) {
        setCurrentChapterId(result.chapters[0].chapter_id);
      }
      setActiveView('reader');
      window.scrollTo({ top: 0, behavior: 'auto' });
    },
    [user, profileReady]
  );

  const handleImportLocalChapter = useCallback((imported: ChapterData) => {
    setCustomChapters((prev) => ({ ...prev, [imported.chapter_id]: imported }));
    pendingScrollRestoreRef.current = null;
    setActiveView('reader');
    setCurrentChapterId(imported.chapter_id);
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  const handleCheckUpdates = useCallback(async () => {
    if (!activeSeries) return;
    setUpdateState({ checking: true, result: null, error: null });
    try {
      const res = await fetch('/api/series/check-updates', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          seriesSlug: activeSeries.series_slug,
          startUrl: activeSeries.start_url,
          lastEpisodeUrl:
            activeSeries.last_episode_url || chapterData?.source_uri || activeSeries.start_url,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setUpdateState({
          checking: false,
          result: null,
          error: data.error || 'Update check failed.',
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
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Google sign-in was cancelled or failed.');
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

  const activeSeriesTitle = activeSeries
    ? !settings.showOriginalJp && activeSeries.series_title_kana
      ? activeSeries.series_title_kana
      : activeSeries.series_title
    : 'ワンパンマン';

  const activeChapterTitle = chapterData
    ? !settings.showOriginalJp && chapterData.title_kana
      ? chapterData.title_kana
      : chapterData.title
    : activeSeries && allChapterSummaries.length === 0
    ? activeSeries.english_title
    : 'Loading chapter...';

  const fetchWordTranslation = useCallback(async (target: InspectionTarget) => {
    const reqId = ++wordTranslateReqRef.current;
    const cacheKey = `${target.kana}|${target.contextSentenceJp || target.contextSentenceKana || ''}`;

    setInspectionTarget((prev) =>
      prev && prev.kind === 'word' && prev.kana === target.kana
        ? { ...prev, translating: true, translationError: undefined }
        : prev
    );

    try {
      const res = await fetch('/api/translate/word', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          word: target.kana,
          sentenceKana: target.contextSentenceKana || '',
          sentenceJp: target.contextSentenceJp || '',
          sentenceTranslation: target.contextSentenceTranslation || '',
        }),
      });
      const data = (await res.json()) as { translation?: string; kanji?: string; error?: string };
      if (!res.ok || !data.translation) {
        throw new Error(data.error || 'Could not translate word.');
      }

      const resolved = {
        translation: data.translation.trim(),
        kanji: (data.kanji || '').trim(),
      };
      wordTranslationCacheRef.current.set(cacheKey, resolved);

      if (wordTranslateReqRef.current !== reqId) return;
      setInspectionTarget((prev) => {
        if (!prev || prev.kind !== 'word' || prev.kana !== target.kana) return prev;
        return {
          ...prev,
          translation: resolved.translation,
          originalJp: resolved.kanji || prev.originalJp,
          translating: false,
          translationError: undefined,
        };
      });
    } catch {
      if (wordTranslateReqRef.current !== reqId) return;
      setInspectionTarget((prev) => {
        if (!prev || prev.kind !== 'word' || prev.kana !== target.kana) return prev;
        return {
          ...prev,
          translating: false,
          translationError: 'Translation unavailable right now.',
        };
      });
    }
  }, []);

  const handleInspectWord = useCallback(
    (token: ResolvedWordToken, dialogue: DialogueEntry) => {
      const sentenceKey = `${token.kana}|${dialogue.original_jp || dialogue.spaced_kana}`;
      const cached = wordTranslationCacheRef.current.get(sentenceKey);
      const knownTranslation = cached?.translation || token.gloss || '';
      const knownKanji = cached?.kanji || token.surface || token.kana;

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
    [activeSeries, activeSeriesTitle, activeChapterTitle, fetchWordTranslation]
  );

  const handleInspectSentence = useCallback(
    (dialogue: DialogueEntry) => {
      setInspectionTarget({
        kind: 'sentence',
        kana: dialogue.spaced_kana,
        originalJp: dialogue.original_jp,
        romaji: resolveDialogueRomaji(dialogue),
        translation: resolveDialogueTranslation(dialogue),
        seriesTitle: activeSeries?.english_title || activeSeriesTitle,
        chapterTitle: activeChapterTitle,
      });
    },
    [activeSeries, activeSeriesTitle, activeChapterTitle]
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
          void deleteCloudIslandItem(user.uid, id);
        } else {
          void upsertCloudIslandItem(user.uid, { ...cleanItem, id, savedAt: Date.now() });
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
    [savedItemIds, user, profileReady]
  );

  const handleRemoveIslandItem = useCallback(
    (id: string) => {
      if (user && profileReady) {
        void deleteCloudIslandItem(user.uid, id);
        return;
      }
      setLocalIslandItems((prev) => removeIslandItem(prev, id));
    },
    [user, profileReady]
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
        className="sticky top-0 z-30 h-14 border-b px-3 sm:px-6 flex items-center justify-between gap-3 sm:gap-6 max-w-full"
        style={{
          backgroundColor: 'var(--reader-bg)',
          borderColor: 'var(--reader-border)',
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
            Gallery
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
            {islandItems.length > 0 ? `Island (${islandItems.length})` : 'Island'}
          </button>

          <button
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
          </button>
        </nav>

        {/* Zone 3: Account + Display Action */}
        <div className="shrink-0 flex items-center gap-2">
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

      {/* Main Content (with bottom safe padding for fixed mobile tab bar) */}
      <main className="flex-1 w-full max-w-full min-w-0 pb-20 sm:pb-0">
        {activeView === 'gallery' ? (
          <MangaGalleryView
            user={user}
            authReady={authReady}
            authError={authError}
            seriesList={allSeries}
            activeSeriesSlug={activeSeries?.series_slug ?? ''}
            progressBySeries={progressBySeries}
            bookmarks={bookmarks}
            scrapeJobs={scrapeJobs}
            batchConvertState={batchConvertState}
            showOriginalJp={settings.showOriginalJp}
            onSignIn={() => void handleGoogleSignIn()}
            onSignOut={() => void handleSignOut()}
            onSelectSeries={handleSelectSeries}
            onJumpToBookmark={handleJumpToBookmark}
            onAddAndAutoScrape={handleAddAndAutoScrape}
            onAutoScrapeSeries={handleAutoScrapeSeries}
            onConvertAllCloud={handleConvertAllCloud}
            onOpenUploadModal={() => setIsUploadModalOpen(true)}
          />
        ) : activeView === 'pipeline' ? (
          <PipelineGuideView onOpenUploadModal={() => setIsUploadModalOpen(true)} />
        ) : activeView === 'island' ? (
          <LanguageIslandView
            items={islandItems}
            settings={settings}
            speakingId={speakingId}
            loadingSpeechId={loadingSpeechId}
            onSpeakText={handleSpeakJapanese}
            onRemoveItem={handleRemoveIslandItem}
            onBackToReader={() => setActiveView('reader')}
          />
        ) : (
          <div className="w-full lg:max-w-6xl lg:mx-auto lg:px-6 lg:py-8 lg:grid lg:grid-cols-[minmax(0,1fr)_340px] lg:gap-10 items-start">
            {/* Primary Vertical Graphic-Novel Stream */}
            <div className="w-full min-w-0">
              {/* Chapter Title & Quick Controls Bar */}
              <div
                className="px-4 sm:px-6 py-5 border-b space-y-4"
                style={{ borderColor: 'var(--reader-border)' }}
              >
                <div className="space-y-1">
                  <div
                    className="text-xs font-semibold flex flex-wrap items-center gap-2 tabular-nums"
                    style={{ color: 'var(--reader-text-muted)' }}
                  >
                    <span>{activeSeries?.english_title || 'One-Punch Man'}</span>
                    <span aria-hidden="true">·</span>
                    <span lang="ja">{activeSeriesTitle}</span>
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

                  {activeSeries && (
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
                          ? `Scraping (${activeScrapeJob.discoveredCount})...`
                          : 'Auto-Scrape All'}
                      </span>
                    </button>
                  )}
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
                    Crawling {activeSeries?.english_title}: {activeScrapeJob.discoveredCount} episode(s) discovered so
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
                          ? 'Converting all pages to Spaced Kana in Cloud...'
                          : 'Convert Chapter to Spaced Kana (Cloud)'}
                      </span>
                    </button>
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
                    Ready to fetch {activeSeries?.english_title || activeSeriesTitle}
                  </p>
                  <p className="text-sm leading-relaxed" style={{ color: 'var(--reader-text-muted)' }}>
                    Start the live backend auto-scraper to pull every public episode directly, or upload processed
                    Python spaced-kana output from your computer.
                  </p>
                  <div className="flex flex-wrap gap-2.5">
                    {activeSeries && (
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
                        <span>Auto-Scrape All Episodes</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setIsUploadModalOpen(true)}
                      className="min-h-[48px] px-5 rounded-xl border font-bold text-sm"
                      style={{
                        borderColor: 'var(--reader-border)',
                        backgroundColor: 'var(--reader-bg)',
                        color: 'var(--reader-text)',
                      }}
                    >
                      Upload Python Results
                    </button>
                  </div>
                </div>
              )}

              {/* Large Touch-Target Chapter Footer Navigation */}
              {chapterData && (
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
                    <span>Browse Manga Gallery</span>
                  </button>
                </nav>
              )}
            </div>

            {/* Desktop Sticky Accessibility Controls Sidebar */}
            <aside
              aria-label="Reading display settings"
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
              />
            </aside>
          </div>
        )}
      </main>

      {/* Fixed Thumb-Zone Mobile Bottom Tab Bar (< 640px) */}
      <nav
        aria-label="Mobile navigation"
        className="sm:hidden fixed bottom-0 inset-x-0 z-30 border-t grid grid-cols-4"
        style={{
          backgroundColor: 'var(--reader-bg)',
          borderColor: 'var(--reader-border)',
          paddingBottom: 'env(safe-area-inset-bottom, 0px)',
        }}
      >
        {(
          [
            { id: 'reader', label: 'Reader', icon: BookOpen },
            { id: 'gallery', label: 'Gallery', icon: LayoutGrid },
            {
              id: 'island',
              label: islandItems.length > 0 ? `Island (${islandItems.length})` : 'Island',
              icon: Bookmark,
            },
            { id: 'pipeline', label: 'Pipeline', icon: Terminal },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = activeView === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveView(tab.id)}
              aria-current={active ? 'page' : undefined}
              className={`min-h-[56px] py-1.5 px-1 flex flex-col items-center justify-center gap-1 border-t-2 transition-opacity ${
                active ? 'opacity-100' : 'opacity-65'
              }`}
              style={{
                borderTopColor: active ? 'var(--reader-accent)' : 'transparent',
                color: 'var(--reader-text)',
              }}
            >
              <Icon className="w-5 h-5 shrink-0" aria-hidden="true" />
              <span className="text-[11px] font-bold leading-none truncate max-w-full">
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
        onOpenUploadModal={() => setIsUploadModalOpen(true)}
        onClose={() => setIsChapterDrawerOpen(false)}
      />

      <UploadPipelineModal
        isOpen={isUploadModalOpen}
        isSignedIn={Boolean(user && profileReady)}
        onUploadComplete={handleUploadComplete}
        onClose={() => setIsUploadModalOpen(false)}
      />

      <InspectionModal
        target={inspectionTarget}
        isSaved={inspectionIsSaved}
        settings={settings}
        speakingId={speakingId}
        loadingSpeechId={loadingSpeechId}
        onSpeakText={handleSpeakJapanese}
        onRetryTranslation={(t) => void fetchWordTranslation(t)}
        onChangeTranslationScale={(nextScale) =>
          setSettings((prev) => ({ ...prev, translationScale: nextScale }))
        }
        onToggleSave={handleToggleSaveInspection}
        onClose={() => setInspectionTarget(null)}
      />

      <PanelLightbox
        panel={lightboxState?.panel ?? null}
        panelNumber={lightboxState?.panelNumber ?? 1}
        settings={settings}
        onClose={() => setLightboxState(null)}
      />

      <OfflineIndicator />
    </div>
  );
}
