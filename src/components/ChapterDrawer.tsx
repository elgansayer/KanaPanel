import React, { useEffect, useMemo, useState } from 'react';
import {
  Bookmark,
  BookOpen,
  Check,
  CheckCircle2,
  Circle,
  Copy,
  RefreshCw,
  Search,
  Trash2,
} from 'lucide-react';
import type {
  ChapterSummary,
  MangaBookmark,
  ScrapeJobStatus,
  SeriesEntry,
  SeriesUpdateResult,
} from '../types/reader';
import { formatChapterOrderLabel } from '../utils/ordering';
import { STORE_BUILD } from '../native/storeBuild';
import { Sheet } from './Sheet';

interface ChapterDrawerProps {
  isOpen: boolean;
  initialTab?: 'chapters' | 'bookmarks';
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
  onAutoScrapeSeries: (series: SeriesEntry) => void;
  onCheckUpdates: () => void;
  onSelectChapter: (chapterId: string) => void;
  onToggleChapterRead: (chapterId: string) => void;
  onJumpToBookmark: (bookmark: MangaBookmark) => void;
  onDeleteBookmark: (id: string) => void;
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
  onAutoScrapeSeries,
  onCheckUpdates,
  onSelectChapter,
  onToggleChapterRead,
  onJumpToBookmark,
  onDeleteBookmark,
  onClose,
  hasMoreChapters = false,
  loadingMoreChapters = false,
  onLoadMoreChapters,
  hasMoreBookmarks = false,
  loadingMoreBookmarks = false,
  onLoadMoreBookmarks,
}) => {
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

  if (!isOpen) return null;

  const isScraping = scrapeJob?.status === 'running';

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
    <Sheet bar label={activeSeries ? activeSeries.english_title : 'Chapters'} testId="chapter-drawer" onClose={onClose}>
        <div className="space-y-4">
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
                <h3 id="update-series-heading" className="text-sm font-bold">
                  Chapters on {activeSeries.source_site}
                </h3>
                {scrapeJob && scrapeJob.status !== 'idle' && (
                  <span role="status" className="text-sm font-bold tabular-nums truncate" style={{ color: 'var(--reader-text-muted)' }}>
                    {scrapeJob.status === 'running'
                      ? `${scrapeJob.discoveredCount} found...`
                      : scrapeJob.status === 'completed'
                      ? `${scrapeJob.discoveredCount} synced`
                      : 'Sync error'}
                  </span>
                )}
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={isScraping}
                  onClick={() => onAutoScrapeSeries(activeSeries)}
                  className="flex-1 min-h-[48px] px-3 rounded-xl font-bold text-sm inline-flex items-center justify-center gap-1.5 whitespace-nowrap disabled:opacity-55"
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
                      : 'Look for chapters'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={onCheckUpdates}
                  disabled={updateState.checking}
                  className="flex-1 min-h-[48px] px-3 rounded-xl border font-bold text-sm inline-flex items-center justify-center gap-1.5 whitespace-nowrap disabled:opacity-50"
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
                  <span>{updateState.checking ? 'Checking...' : 'Check for new'}</span>
                </button>
              </div>

              {scrapeJob?.status === 'error' && scrapeJob.error && (
                <p role="alert" className="text-sm font-bold">
                  Could not load chapters: {scrapeJob.error}
                </p>
              )}

              {updateState.error && (
                <p role="alert" className="text-sm font-bold">
                  {updateState.error}
                </p>
              )}

              {updateState.result && (
                <div
                  role="status"
                  data-testid="update-status-message"
                  className="rounded-xl border p-3 space-y-2 text-sm"
                  style={{
                    backgroundColor: 'var(--reader-bg)',
                    borderColor: 'var(--reader-border)',
                  }}
                >
                  <p className="font-semibold leading-relaxed">{updateState.result.message}</p>
                  {updateState.result.cli_command && (
                    <div className="space-y-1.5">
                      <pre
                        className="font-mono-code text-sm overflow-x-auto p-2.5 rounded-lg border"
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
                        className="min-h-[48px] px-3 rounded-lg border text-sm font-bold inline-flex items-center gap-1.5"
                        style={{ borderColor: 'var(--reader-border)' }}
                      >
                        {copiedCmd ? (
                          <>
                            <Check className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Copy command</span>
                          </>
                        )}
                      </button>
                    </div>
                  )}
                </div>
              )}
            </section>
          )}

          {/* Chapters or bookmarks */}
          <div className="flex flex-wrap gap-2" role="tablist" aria-label="Chapters or bookmarks">
            <button
              type="button"
              role="tab"
              aria-selected={drawerTab === 'chapters'}
              onClick={() => setDrawerTab('chapters')}
              className="flex-1 min-h-[48px] px-3 rounded-xl border text-sm font-bold inline-flex items-center justify-center gap-1.5 tabular-nums whitespace-nowrap"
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
              className="flex-1 min-h-[48px] px-3 rounded-xl border text-sm font-bold inline-flex items-center justify-center gap-1.5 tabular-nums whitespace-nowrap"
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
            <section aria-label="Bookmarks" className="space-y-2.5">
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
                    <span className="block text-sm tabular-nums" style={{ color: 'var(--reader-text-muted)' }}>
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
                  No bookmarks yet. Your place is saved by itself. Bookmark a panel to come back to it later.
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
                        <div className="text-sm font-bold tabular-nums flex flex-wrap items-center gap-1.5">
                          <span>Chapter {bm.chapterNumber}</span>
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
                          <div className="text-sm truncate" style={{ color: 'var(--reader-text-muted)' }} lang="ja">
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
                        aria-label={`Remove bookmark: chapter ${bm.chapterNumber}, panel ${bm.panelNumber}`}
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
                      className="w-full min-h-[48px] px-4 rounded-xl border text-sm font-bold inline-flex items-center justify-center gap-2 disabled:opacity-55"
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
                      <span>{loadingMoreBookmarks ? 'Loading more bookmarks...' : 'Show more bookmarks'}</span>
                    </button>
                  )}
                </div>
              )}
            </section>
          ) : (
            /* Chapter Filter & Search */
            <section aria-label="Chapters" className="space-y-2.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  {(['all', 'unread', 'read'] as const).map((tab) => (
                    <button
                      key={tab}
                      type="button"
                      onClick={() => setReadFilter(tab)}
                      aria-pressed={readFilter === tab}
                      className="min-h-[48px] px-2.5 rounded-lg border text-sm font-bold capitalize"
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
                    placeholder="Search"
                    aria-label="Search chapters by number or title"
                    className="w-full min-h-[48px] pl-9 pr-3 rounded-xl border text-sm"
                    style={{
                      backgroundColor: 'var(--reader-surface)',
                      borderColor: 'var(--reader-text-muted)',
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
                      ? STORE_BUILD
                        ? 'No chapters yet.'
                        : 'No chapters yet. Choose “Look for chapters” above.'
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
                            <div className="text-sm opacity-85 tabular-nums flex flex-wrap items-center gap-1.5">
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
                          aria-label={isRead ? `Mark chapter ${ch.chapter_number} as unread` : `Mark chapter ${ch.chapter_number} as read`}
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
                      className="w-full min-h-[48px] px-4 rounded-xl border text-sm font-bold inline-flex items-center justify-center gap-2 disabled:opacity-55"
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
                      <span>{loadingMoreChapters ? 'Loading more chapters...' : 'Show more chapters'}</span>
                    </button>
                  )}
                </div>
              )}
            </section>
          )}
        </div>
    </Sheet>
  );
};
