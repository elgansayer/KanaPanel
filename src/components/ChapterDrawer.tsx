import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bookmark,
  BookOpen,
  Check,
  CheckCircle2,
  Circle,
  Copy,
  FolderUp,
  RefreshCw,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type {
  ChapterData,
  ChapterSummary,
  MangaBookmark,
  ScrapeJobStatus,
  SeriesEntry,
  SeriesUpdateResult,
} from '../types/reader';
import { formatChapterOrderLabel } from '../utils/ordering';
import { resolveMediaUrl } from '../native/devicePaths';
import { STORE_BUILD } from '../native/storeBuild';
import { validateChapterJson } from '../utils/readerState';

interface ChapterDrawerProps {
  isOpen: boolean;
  initialTab?: 'chapters' | 'bookmarks';
  seriesList: SeriesEntry[];
  activeSeries: SeriesEntry | null;
  chapters: ChapterSummary[];
  currentChapterId: string;
  readChapters: string[];
  bookmarks: MangaBookmark[];
  /** Saved without asking: the panel last read in this comic. */
  autoBookmark: { chapterId: string; panelNumber: number } | null;
  onOpenAutoBookmark: () => void;
  showOriginalJp: boolean;
  scrapeJob?: ScrapeJobStatus;
  updateState: {
    checking: boolean;
    result: SeriesUpdateResult | null;
    error: string | null;
  };
  onSelectSeries: (seriesSlug: string) => void;
  onAutoScrapeSeries: (series: SeriesEntry) => void;
  onCheckUpdates: () => void;
  onSelectChapter: (chapterId: string) => void;
  onToggleChapterRead: (chapterId: string) => void;
  onJumpToBookmark: (bookmark: MangaBookmark) => void;
  onDeleteBookmark: (id: string) => void;
  onImportLocalChapter: (chapter: ChapterData) => void;
  onOpenGallery: () => void;
  onOpenUploadModal: () => void;
  onClose: () => void;
  hasMoreChapters?: boolean;
  loadingMoreChapters?: boolean;
  onLoadMoreChapters?: () => void;
  hasMoreBookmarks?: boolean;
  loadingMoreBookmarks?: boolean;
  onLoadMoreBookmarks?: () => void;
}

export const ChapterDrawer: React.FC<ChapterDrawerProps> = ({
  isOpen,
  initialTab = 'chapters',
  seriesList,
  activeSeries,
  chapters,
  currentChapterId,
  readChapters,
  bookmarks,
  autoBookmark,
  onOpenAutoBookmark,
  showOriginalJp,
  scrapeJob,
  updateState,
  onSelectSeries,
  onAutoScrapeSeries,
  onCheckUpdates,
  onSelectChapter,
  onToggleChapterRead,
  onJumpToBookmark,
  onDeleteBookmark,
  onImportLocalChapter,
  onOpenGallery,
  onOpenUploadModal,
  onClose,
  hasMoreChapters = false,
  loadingMoreChapters = false,
  onLoadMoreChapters,
  hasMoreBookmarks = false,
  loadingMoreBookmarks = false,
  onLoadMoreBookmarks,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [chapterQuery, setChapterQuery] = useState('');
  const [readFilter, setReadFilter] = useState<'all' | 'unread' | 'read'>('all');
  const [drawerTab, setDrawerTab] = useState<'chapters' | 'bookmarks'>(initialTab);
  const [copiedCmd, setCopiedCmd] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setDrawerTab(initialTab);
    }
  }, [isOpen, initialTab]);

  const readSet = useMemo(() => new Set(readChapters), [readChapters]);

  const filteredChapters = useMemo(() => {
    const q = chapterQuery.trim().toLowerCase();
    return chapters.filter((ch) => {
      const isRead = readSet.has(ch.chapter_id);
      if (readFilter === 'unread' && isRead) return false;
      if (readFilter === 'read' && !isRead) return false;
      if (!q) return true;
      const orderLabel = formatChapterOrderLabel(ch).toLowerCase();
      return (
        String(ch.chapter_number).includes(q) ||
        orderLabel.includes(q) ||
        ch.title.toLowerCase().includes(q) ||
        (ch.title_kana ?? '').toLowerCase().includes(q)
      );
    });
  }, [chapters, chapterQuery, readFilter, readSet]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const isScraping = scrapeJob?.status === 'running';

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    setImportError(null);
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const result = validateChapterJson(parsed);
      if (result.ok === false) {
        setImportError(result.error);
        return;
      }
      onImportLocalChapter(result.data);
      onClose();
    } catch {
      setImportError('Could not parse JSON file. Select a chapter data.json created by process.py.');
    } finally {
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const handleCopyCommand = async (cmd: string) => {
    try {
      await navigator.clipboard.writeText(cmd);
      setCopiedCmd(true);
      window.setTimeout(() => setCopiedCmd(false), 2000);
    } catch {
      // Clipboard unavailable
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="chapter-drawer-title"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 p-0 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="w-full sm:max-w-xl max-h-[92dvh] sm:max-h-[88vh] rounded-t-3xl sm:rounded-2xl border flex flex-col overflow-hidden"
        style={{
          backgroundColor: 'var(--reader-bg)',
          color: 'var(--reader-text)',
          borderColor: 'var(--reader-border)',
        }}
      >
        <div
          className="flex items-center justify-between gap-3 px-4 sm:px-5 py-3 sm:py-4 border-b shrink-0"
          style={{ borderColor: 'var(--reader-border)' }}
        >
          <div className="min-w-0">
            <h2 id="chapter-drawer-title" className="text-base sm:text-lg font-bold truncate">
              {activeSeries ? activeSeries.english_title : 'Chapters'}
            </h2>
            <p className="text-xs truncate mt-0.5" style={{ color: 'var(--reader-text-muted)' }}>
              {activeSeries ? `${activeSeries.series_title} · ${chapters.filter((ch) => readChapters.includes(ch.chapter_id)).length}/${chapters.length} read` : 'Select a chapter'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close chapter drawer"
            className="min-h-[44px] min-w-[44px] rounded-xl border flex items-center justify-center shrink-0"
            style={{ borderColor: 'var(--reader-border)' }}
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-3.5 sm:p-5 space-y-4">
          {/* Quick Series Switcher Strip */}
          <section aria-label="Switch manga series" className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-bold" style={{ color: 'var(--reader-text-muted)' }}>
                {STORE_BUILD ? 'Comics' : 'Manga Series'} ({seriesList.length})
              </h3>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenGallery();
                }}
                className="text-xs font-bold underline min-h-[32px] px-1"
              >
                My comics
              </button>
            </div>

            <div className="flex gap-2 overflow-x-auto pb-1">
              {seriesList.map((series) => {
                const isSelected = activeSeries?.series_slug === series.series_slug;
                return (
                  <button
                    key={series.series_slug}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => onSelectSeries(series.series_slug)}
                    className="min-h-[44px] px-3 py-1.5 rounded-xl border text-left shrink-0 flex items-center gap-2"
                    style={{
                      borderColor: isSelected ? 'var(--reader-accent)' : 'var(--reader-border)',
                      backgroundColor: isSelected ? 'var(--reader-accent)' : 'var(--reader-surface)',
                      color: isSelected ? 'var(--reader-accent-fg)' : 'var(--reader-text)',
                    }}
                  >
                    {series.cover_image_url && (
                      <img
                        src={resolveMediaUrl(series.cover_image_url)}
                        alt=""
                        className="w-6 h-6 rounded-md object-cover shrink-0"
                      />
                    )}
                    <span className="text-xs font-bold whitespace-nowrap">{series.english_title}</span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Compact Auto-Scrape & Update Bar */}
          {!STORE_BUILD && activeSeries && (
            <section
              aria-labelledby="update-series-heading"
              className="rounded-xl border p-3 space-y-2.5"
              style={{
                borderColor: 'var(--reader-border)',
                backgroundColor: 'var(--reader-surface)',
              }}
            >
              <div className="flex items-center justify-between gap-2">
                <h3 id="update-series-heading" className="text-xs font-bold">
                  Sync Episodes ({activeSeries.source_site})
                </h3>
                {scrapeJob && scrapeJob.status !== 'idle' && (
                  <span role="status" className="text-[11px] font-bold tabular-nums truncate" style={{ color: 'var(--reader-text-muted)' }}>
                    {scrapeJob.status === 'running'
                      ? `${scrapeJob.discoveredCount} found...`
                      : scrapeJob.status === 'completed'
                      ? `${scrapeJob.discoveredCount} synced`
                      : 'Sync error'}
                  </span>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={isScraping}
                  onClick={() => onAutoScrapeSeries(activeSeries)}
                  className="min-h-[44px] px-3 rounded-xl font-bold text-xs inline-flex items-center justify-center gap-1.5 whitespace-nowrap disabled:opacity-55"
                  style={{
                    backgroundColor: 'var(--reader-accent)',
                    color: 'var(--reader-accent-fg)',
                  }}
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 shrink-0 ${isScraping ? 'animate-spin' : ''}`}
                    aria-hidden="true"
                  />
                  <span className="truncate">
                    {isScraping
                      ? `Loading (${scrapeJob?.discoveredCount ?? 0})...`
                      : 'Refresh episodes'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={onCheckUpdates}
                  disabled={updateState.checking}
                  className="min-h-[44px] px-3 rounded-xl border font-bold text-xs inline-flex items-center justify-center gap-1.5 whitespace-nowrap disabled:opacity-50"
                  style={{
                    borderColor: 'var(--reader-border)',
                    backgroundColor: 'var(--reader-bg)',
                    color: 'var(--reader-text)',
                  }}
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 shrink-0 ${updateState.checking ? 'animate-spin' : ''}`}
                    aria-hidden="true"
                  />
                  <span>{updateState.checking ? 'Checking...' : 'Check Updates'}</span>
                </button>
              </div>

              {scrapeJob?.status === 'error' && scrapeJob.error && (
                <p role="alert" className="text-xs font-bold">
                  Could not load episodes: {scrapeJob.error}
                </p>
              )}

              {updateState.error && (
                <p role="alert" className="text-xs font-bold">
                  {updateState.error}
                </p>
              )}

              {updateState.result && (
                <div
                  role="status"
                  data-testid="update-status-message"
                  className="rounded-xl border p-3 space-y-2 text-xs"
                  style={{
                    backgroundColor: 'var(--reader-bg)',
                    borderColor: 'var(--reader-border)',
                  }}
                >
                  <p className="font-semibold leading-relaxed">{updateState.result.message}</p>
                  {updateState.result.cli_command && (
                    <div className="space-y-1.5">
                      <pre
                        className="font-mono-code text-[11px] overflow-x-auto p-2.5 rounded-lg border"
                        style={{
                          backgroundColor: 'var(--reader-code-bg)',
                          borderColor: 'var(--reader-border)',
                        }}
                      >
                        {updateState.result.cli_command}
                      </pre>
                      <button
                        type="button"
                        onClick={() => void handleCopyCommand(updateState.result!.cli_command!)}
                        className="min-h-[36px] px-3 rounded-lg border text-xs font-bold inline-flex items-center gap-1.5"
                        style={{ borderColor: 'var(--reader-border)' }}
                      >
                        {copiedCmd ? (
                          <>
                            <Check className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Copied Linux Command</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Copy Linux Sync Command</span>
                          </>
                        )}
                      </button>
                    </div>
                  )}
                </div>
              )}
            </section>
          )}

          {/* Primary Drawer View Switcher: Chapters vs Per-Manga Bookmarks */}
          <div className="grid grid-cols-2 gap-2" role="tablist" aria-label="Chapter drawer view">
            <button
              type="button"
              role="tab"
              aria-selected={drawerTab === 'chapters'}
              onClick={() => setDrawerTab('chapters')}
              className="min-h-[44px] px-3 rounded-xl border text-xs font-bold inline-flex items-center justify-center gap-1.5 tabular-nums"
              style={{
                borderColor: drawerTab === 'chapters' ? 'var(--reader-accent)' : 'var(--reader-border)',
                backgroundColor: drawerTab === 'chapters' ? 'var(--reader-accent)' : 'var(--reader-surface)',
                color: drawerTab === 'chapters' ? 'var(--reader-accent-fg)' : 'var(--reader-text)',
              }}
            >
              <BookOpen className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Chapters ({chapters.length})</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={drawerTab === 'bookmarks'}
              onClick={() => setDrawerTab('bookmarks')}
              data-testid="drawer-bookmarks-tab"
              className="min-h-[44px] px-3 rounded-xl border text-xs font-bold inline-flex items-center justify-center gap-1.5 tabular-nums"
              style={{
                borderColor: drawerTab === 'bookmarks' ? 'var(--reader-accent)' : 'var(--reader-border)',
                backgroundColor: drawerTab === 'bookmarks' ? 'var(--reader-accent)' : 'var(--reader-surface)',
                color: drawerTab === 'bookmarks' ? 'var(--reader-accent-fg)' : 'var(--reader-text)',
              }}
            >
              <Bookmark className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Bookmarks ({bookmarks.length})</span>
            </button>
          </div>

          {drawerTab === 'bookmarks' ? (
            <section aria-labelledby="bookmarks-list-heading" className="space-y-2.5">
              <h3
                id="bookmarks-list-heading"
                className="text-sm font-bold tabular-nums"
                style={{ color: 'var(--reader-text-muted)' }}
              >
                {activeSeries ? `${activeSeries.english_title} Bookmarks` : 'Saved Bookmarks'} ({bookmarks.length})
              </h3>

              {autoBookmark && (
                <button
                  type="button"
                  data-testid="auto-bookmark-btn"
                  onClick={() => {
                    onOpenAutoBookmark();
                    onClose();
                  }}
                  className="w-full min-h-[56px] px-4 py-2 rounded-xl border-2 text-left flex items-center justify-between gap-3"
                  style={{ borderColor: 'var(--reader-accent)', backgroundColor: 'var(--reader-surface)' }}
                >
                  <span>
                    <span className="block text-sm font-bold">Continue where you stopped</span>
                    <span className="block text-xs tabular-nums" style={{ color: 'var(--reader-text-muted)' }}>
                      {chapters.find((c) => c.chapter_id === autoBookmark.chapterId)?.title ?? 'Chapter'} · Panel{' '}
                      {autoBookmark.panelNumber}
                    </span>
                  </span>
                  <Bookmark className="w-5 h-5 shrink-0" aria-hidden="true" />
                </button>
              )}

              {bookmarks.length === 0 ? (
                <div
                  className="rounded-xl border p-4 text-sm"
                  style={{
                    borderColor: 'var(--reader-border)',
                    backgroundColor: 'var(--reader-surface)',
                    color: 'var(--reader-text-muted)',
                  }}
                >
                  No bookmarks saved for {activeSeries?.english_title ?? 'this manga'} yet. Your place is saved by itself. Bookmark a panel to come back to it later.
                </div>
              ) : (
                <div className="space-y-2" data-testid="drawer-bookmarks-list">
                  {bookmarks.map((bm) => (
                    <div
                      key={bm.id}
                      className="rounded-xl border flex items-stretch overflow-hidden"
                      style={{
                        borderColor: 'var(--reader-border)',
                        backgroundColor: 'var(--reader-surface)',
                        color: 'var(--reader-text)',
                      }}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          onJumpToBookmark(bm);
                          onClose();
                        }}
                        className="flex-1 min-h-[60px] px-3.5 py-2.5 text-left space-y-1 min-w-0"
                      >
                        <div className="text-xs font-bold tabular-nums flex flex-wrap items-center gap-1.5">
                          <span>Ch. {bm.chapterNumber}</span>
                          <span aria-hidden="true">·</span>
                          <span>Panel {bm.panelNumber}</span>
                          {bm.pageNumber > 0 && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>Page {bm.pageNumber}</span>
                            </>
                          )}
                        </div>
                        {bm.chapterTitle && (
                          <div className="text-xs truncate" style={{ color: 'var(--reader-text-muted)' }} lang="ja">
                            {bm.chapterTitle}
                          </div>
                        )}
                        {bm.snippet && (
                          <div className="text-sm font-semibold truncate" lang="ja">
                            {bm.snippet}
                          </div>
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => onDeleteBookmark(bm.id)}
                        aria-label={`Remove bookmark Chapter ${bm.chapterNumber} Panel ${bm.panelNumber}`}
                        className="min-w-[48px] border-l flex items-center justify-center shrink-0"
                        style={{
                          borderColor: 'var(--reader-border)',
                          color: 'var(--reader-text-muted)',
                        }}
                      >
                        <Trash2 className="w-4 h-4" aria-hidden="true" />
                      </button>
                    </div>
                  ))}

                  {hasMoreBookmarks && onLoadMoreBookmarks && (
                    <button
                      type="button"
                      disabled={loadingMoreBookmarks}
                      onClick={onLoadMoreBookmarks}
                      data-testid="bookmarks-load-more-btn"
                      className="w-full min-h-[44px] px-4 rounded-xl border text-xs font-bold inline-flex items-center justify-center gap-2 disabled:opacity-55"
                      style={{
                        borderColor: 'var(--reader-border)',
                        backgroundColor: 'var(--reader-surface)',
                        color: 'var(--reader-text)',
                      }}
                    >
                      <RefreshCw
                        className={`w-3.5 h-3.5 ${loadingMoreBookmarks ? 'animate-spin' : ''}`}
                        aria-hidden="true"
                      />
                      <span>{loadingMoreBookmarks ? 'Loading more bookmarks...' : 'Load More Bookmarks'}</span>
                    </button>
                  )}
                </div>
              )}
            </section>
          ) : (
            /* Chapter Filter & Search */
            <section aria-labelledby="chapters-list-heading" className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3
                  id="chapters-list-heading"
                  className="text-sm font-bold tabular-nums"
                  style={{ color: 'var(--reader-text-muted)' }}
                >
                  Chapters ({filteredChapters.length} / {chapters.length})
                </h3>

                <div className="flex items-center gap-1.5">
                  {(['all', 'unread', 'read'] as const).map((tab) => (
                    <button
                      key={tab}
                      type="button"
                      onClick={() => setReadFilter(tab)}
                      aria-pressed={readFilter === tab}
                      className="min-h-[36px] px-2.5 rounded-lg border text-xs font-bold capitalize"
                      style={{
                        borderColor: readFilter === tab ? 'var(--reader-accent)' : 'var(--reader-border)',
                        backgroundColor: readFilter === tab ? 'var(--reader-accent)' : 'var(--reader-surface)',
                        color: readFilter === tab ? 'var(--reader-accent-fg)' : 'var(--reader-text)',
                      }}
                    >
                      {tab}
                    </button>
                  ))}
                </div>
              </div>

              {chapters.length > 6 && (
                <div className="relative">
                  <Search
                    className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                    style={{ color: 'var(--reader-text-muted)' }}
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    value={chapterQuery}
                    onChange={(e) => setChapterQuery(e.target.value)}
                    placeholder="Jump to chapter number or title..."
                    aria-label="Filter chapters"
                    className="w-full min-h-[44px] pl-9 pr-3 rounded-xl border text-sm"
                    style={{
                      backgroundColor: 'var(--reader-surface)',
                      borderColor: 'var(--reader-border)',
                      color: 'var(--reader-text)',
                    }}
                  />
                </div>
              )}

              {filteredChapters.length === 0 ? (
                <div
                  className="rounded-xl border p-4 text-sm space-y-2"
                  style={{
                    borderColor: 'var(--reader-border)',
                    backgroundColor: 'var(--reader-surface)',
                    color: 'var(--reader-text-muted)',
                  }}
                >
                  <p>
                    {chapters.length === 0
                      ? 'No chapters loaded yet. Choose Refresh episodes above, or upload a comic.'
                      : 'No chapters match this filter.'}
                  </p>
                </div>
              ) : (
                <div className="space-y-2">
                  {filteredChapters.map((ch) => {
                    const active = ch.chapter_id === currentChapterId;
                    const isRead = readSet.has(ch.chapter_id);
                    const displayTitle = !showOriginalJp && ch.title_kana ? ch.title_kana : ch.title;
                    return (
                      <div
                        key={ch.chapter_id}
                        className="rounded-xl border flex items-stretch overflow-hidden"
                        style={{
                          borderColor: active ? 'var(--reader-accent)' : 'var(--reader-border)',
                          backgroundColor: active ? 'var(--reader-accent)' : 'var(--reader-surface)',
                          color: active ? 'var(--reader-accent-fg)' : 'var(--reader-text)',
                        }}
                      >
                        <button
                          type="button"
                          aria-current={active ? 'page' : undefined}
                          onClick={() => {
                            onSelectChapter(ch.chapter_id);
                            onClose();
                          }}
                          className="flex-1 min-h-[60px] px-3.5 py-2.5 text-left flex items-center justify-between gap-2.5 min-w-0"
                        >
                          <div className="min-w-0 space-y-0.5">
                            <div className="text-sm sm:text-base font-bold leading-snug truncate" lang="ja">
                              {displayTitle}
                            </div>
                            <div className="text-xs opacity-85 tabular-nums flex flex-wrap items-center gap-1.5">
                              <span>{formatChapterOrderLabel(ch)}</span>
                              <span aria-hidden="true">·</span>
                              <span>{ch.panel_count} {ch.has_spaced_kana === false ? 'pages' : 'panels'}</span>
                              <span aria-hidden="true">·</span>
                              <span>{isRead ? 'Read' : 'Unread'}</span>
                            </div>
                          </div>
                          <BookOpen className="w-4 h-4 shrink-0 opacity-80" aria-hidden="true" />
                        </button>

                        <button
                          type="button"
                          onClick={() => onToggleChapterRead(ch.chapter_id)}
                          aria-label={isRead ? `Mark Chapter ${ch.chapter_number} unread` : `Mark Chapter ${ch.chapter_number} read`}
                          title={isRead ? 'Mark as unread' : 'Mark as read'}
                          className="min-w-[48px] border-l flex items-center justify-center shrink-0"
                          style={{
                            borderColor: active ? 'var(--reader-accent-fg)' : 'var(--reader-border)',
                          }}
                        >
                          {isRead ? (
                            <CheckCircle2 className="w-5 h-5" aria-hidden="true" />
                          ) : (
                            <Circle className="w-5 h-5 opacity-60" aria-hidden="true" />
                          )}
                        </button>
                      </div>
                    );
                  })}

                  {hasMoreChapters && onLoadMoreChapters && (
                    <button
                      type="button"
                      disabled={loadingMoreChapters}
                      onClick={onLoadMoreChapters}
                      data-testid="chapters-load-more-btn"
                      className="w-full min-h-[44px] px-4 rounded-xl border text-xs font-bold inline-flex items-center justify-center gap-2 disabled:opacity-55"
                      style={{
                        borderColor: 'var(--reader-border)',
                        backgroundColor: 'var(--reader-surface)',
                        color: 'var(--reader-text)',
                      }}
                    >
                      <RefreshCw
                        className={`w-3.5 h-3.5 ${loadingMoreChapters ? 'animate-spin' : ''}`}
                        aria-hidden="true"
                      />
                      <span>{loadingMoreChapters ? 'Loading more chapters...' : 'Load More Chapters'}</span>
                    </button>
                  )}
                </div>
              )}
            </section>
          )}
        </div>

        <div
          className="px-3.5 sm:px-5 py-3 border-t space-y-2 shrink-0"
          style={{
            borderColor: 'var(--reader-border)',
            backgroundColor: 'var(--reader-surface)',
            paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))',
          }}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            onChange={(e) => {
              void handleFileUpload(e);
            }}
            className="hidden"
            aria-label="Import local chapter data.json"
          />

          <div className={STORE_BUILD ? 'grid gap-2' : 'grid grid-cols-2 gap-2'}>
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenUploadModal();
              }}
              className="min-h-[44px] px-3 rounded-xl font-bold text-xs flex items-center justify-center gap-1.5"
              style={{
                backgroundColor: 'var(--reader-accent)',
                color: 'var(--reader-accent-fg)',
              }}
            >
              <FolderUp className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span className="truncate">{STORE_BUILD ? 'Add a comic' : 'Upload Folder'}</span>
            </button>

            {!STORE_BUILD && (<button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="min-h-[44px] px-3 rounded-xl border font-semibold text-xs flex items-center justify-center gap-1.5"
              style={{
                borderColor: 'var(--reader-border)',
                backgroundColor: 'var(--reader-bg)',
                color: 'var(--reader-text)',
              }}
            >
              <Upload className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span className="truncate">Load data.json</span>
            </button>)}
          </div>

          {importError && (
            <p role="alert" className="text-xs font-semibold">
              {importError}
            </p>
          )}
        </div>
      </div>
    </div>
  );
};
