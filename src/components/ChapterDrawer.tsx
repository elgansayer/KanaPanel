import React, { useEffect, useId, useMemo, useState } from 'react';
import {
  Bookmark,
  Heart,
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
import { chapterVolume } from '../utils/uploadSuggestions';
import { STORE_BUILD } from '../native/storeBuild';
import { comicName } from '../utils/gallery';
import { JAPANESE, titleLanguage } from '../utils/languages';
import { Sheet } from './Sheet';
import { chapterName, plural, t } from '../i18n/messages';
import { Button, IconButton, Status, Tab, TabList, TextField } from '../ui/components';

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
  const tabsId = useId();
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

  const langOf = (text: string) => titleLanguage(text, activeSeries?.language ?? JAPANESE);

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
    <Sheet bar label={activeSeries ? comicName(activeSeries.english_title) : t('Chapters')} testId="chapter-drawer" onClose={onClose}>
        <div className="space-y-4">
          {/* Compact Auto-Scrape & Update Bar */}
          {!STORE_BUILD && activeSeries && !activeSeries.is_gallery && (
            <section
              aria-labelledby="update-series-heading"
              className="rounded-xl border p-3 space-y-2.5"
              style={{
                borderColor: 'var(--reader-border)',
                backgroundColor: 'var(--reader-surface)',
              }}
            >
              <div className="flex items-center justify-between gap-2">
                <h3 id="update-series-heading" className="text-sm font-bold">{t('Chapters on {sourceSite}', { sourceSite: activeSeries.source_site })}
                </h3>
                {scrapeJob && scrapeJob.status !== 'idle' && (
                  <Status as="span" className="text-sm font-bold tabular-nums truncate" style={{ color: 'var(--reader-text-muted)' }}>
                    {scrapeJob.status === 'running'
                      ? t('{discoveredCount} found...', { discoveredCount: scrapeJob.discoveredCount })
                      : scrapeJob.status === 'completed'
                      ? t('{discoveredCount} synced', { discoveredCount: scrapeJob.discoveredCount })
                      : t('Sync error')}
                  </Status>
                )}
              </div>

              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  disabled={isScraping}
                  onPress={() => onAutoScrapeSeries(activeSeries)}
                  variant="primary" className="flex-1 en:whitespace-nowrap"
                >
                  <RefreshCw
                    className={`shrink-0 ${isScraping ? 'animate-spin' : ''}`}
                    aria-hidden="true"
                  />
                  <span className="truncate">
                    {isScraping
                      ? t('Loading ({discoveredCount})...', { discoveredCount: scrapeJob?.discoveredCount ?? 0 })
                      : t('Look for chapters')}
                  </span>
                </Button>

                <Button
                  type="button"
                  onClick={onCheckUpdates}
                  disabled={updateState.checking}
                  className="flex-1 en:whitespace-nowrap"
                >
                  <RefreshCw
                    className={`shrink-0 ${updateState.checking ? 'animate-spin' : ''}`}
                    aria-hidden="true"
                  />
                  <span>{updateState.checking ? t('Checking...') : t('Check for new')}</span>
                </Button>
              </div>

              {scrapeJob?.status === 'error' && scrapeJob.error && (
                <p role="alert" className="text-sm font-bold">{t('Could not load chapters: {error}', { error: t(scrapeJob.error) })}
                </p>
              )}

              {updateState.error && (
                <p role="alert" className="text-sm font-bold">
                  {t(updateState.error)}
                </p>
              )}

              {updateState.result && (
                <Status
                  data-testid="update-status-message"
                  className="rounded-xl border p-3 space-y-2 text-sm"
                  style={{
                    backgroundColor: 'var(--reader-bg)',
                    borderColor: 'var(--reader-border)',
                  }}
                >
                  <p className="font-semibold leading-relaxed">{t(updateState.result.message)}</p>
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
                      <Button variant="unstyled"
                        type="button"
                        onClick={() => void handleCopyCommand(updateState.result!.cli_command!)}
                        className="min-h-[48px] px-3 rounded-lg border text-sm font-bold inline-flex items-center gap-1.5"
                        style={{ borderColor: 'var(--reader-border)' }}
                      >
                        {copiedCmd ? (
                          <>
                            <Check className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>{t('Copied')}</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>{t('Copy command')}</span>
                          </>
                        )}
                      </Button>
                    </div>
                  )}
                </Status>
              )}
            </section>
          )}

          {/* Chapters or bookmarks */}
          {autoBookmark && (
            <Button variant="unstyled"
              type="button"
              data-testid="auto-bookmark-btn"
              onClick={() => {
                onOpenAutoBookmark();
                onClose();
              }}
              className="w-full min-h-[56px] px-4 py-2 rounded-xl border-2 text-start flex items-center justify-between gap-3"
              style={{ borderColor: 'var(--reader-accent)', backgroundColor: 'var(--reader-surface)' }}
            >
              <span>
                <span className="block text-sm font-bold">{t('Continue where you stopped')}</span>
                <span className="block text-sm tabular-nums" style={{ color: 'var(--reader-text-muted)' }}>
                  {chapterName(chapters.find((c) => c.chapter_id === autoBookmark.chapterId)?.title ?? t('Chapter'))} ·{' '}
                  {t('Panel {panelNumber}', { panelNumber: autoBookmark.panelNumber })}
                </span>
              </span>
              <Bookmark className="w-5 h-5 shrink-0" aria-hidden="true" />
            </Button>
          )}

          <TabList className="flex flex-wrap gap-2" aria-label={t('Chapters or favourites')}>
            <Tab
              type="button"
              selected={drawerTab === 'chapters'}
              id={`${tabsId}-chapters`}
              aria-controls={drawerTab === 'chapters' ? `${tabsId}-content` : undefined}
              onClick={() => setDrawerTab('chapters')}
              className="flex-1 min-h-[48px] px-3 rounded-xl border text-sm font-bold inline-flex items-center justify-center gap-1.5 tabular-nums en:whitespace-nowrap"
              style={{
                borderColor: drawerTab === 'chapters' ? 'var(--reader-accent)' : 'var(--reader-border)',
                backgroundColor: drawerTab === 'chapters' ? 'var(--reader-accent)' : 'var(--reader-surface)',
                color: drawerTab === 'chapters' ? 'var(--reader-accent-fg)' : 'var(--reader-text)',
              }}
            >
              <BookOpen className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{t('Chapters ({count})', { count: chapters.length })}</span>
            </Tab>

            <Tab
              type="button"
              selected={drawerTab === 'bookmarks'}
              id={`${tabsId}-bookmarks`}
              aria-controls={drawerTab === 'bookmarks' ? `${tabsId}-content` : undefined}
              onClick={() => setDrawerTab('bookmarks')}
              data-testid="drawer-bookmarks-tab"
              className="flex-1 min-h-[48px] px-3 rounded-xl border text-sm font-bold inline-flex items-center justify-center gap-1.5 tabular-nums en:whitespace-nowrap"
              style={{
                borderColor: drawerTab === 'bookmarks' ? 'var(--reader-accent)' : 'var(--reader-border)',
                backgroundColor: drawerTab === 'bookmarks' ? 'var(--reader-accent)' : 'var(--reader-surface)',
                color: drawerTab === 'bookmarks' ? 'var(--reader-accent-fg)' : 'var(--reader-text)',
              }}
            >
              <Heart className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{t('Favourites ({count})', { count: bookmarks.length })}</span>
            </Tab>
          </TabList>

          {drawerTab === 'bookmarks' ? (
            <section role="tabpanel" tabIndex={0} id={`${tabsId}-content`} aria-labelledby={`${tabsId}-bookmarks`} className="space-y-2.5">
              {bookmarks.length === 0 ? (
                <div
                  className="rounded-xl border p-4 text-sm"
                  style={{
                    borderColor: 'var(--reader-border)',
                    backgroundColor: 'var(--reader-surface)',
                    color: 'var(--reader-text-muted)',
                  }}
                >
                  {t('Your place is saved automatically. Add panels to Favourites to find them here.')}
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
                      <Button variant="unstyled"
                        type="button"
                        onClick={() => {
                          onJumpToBookmark(bm);
                          onClose();
                        }}
                        className="flex-1 min-h-[60px] px-3.5 py-2.5 text-start space-y-1 min-w-0"
                      >
                        <div className="text-sm font-bold tabular-nums flex flex-wrap items-center gap-1.5">
                          <span>{t('Chapter {chapterNumber}', { chapterNumber: bm.chapterNumber })}</span>
                          <span aria-hidden="true">·</span>
                          <span>{t('Panel {panelNumber}', { panelNumber: bm.panelNumber })}</span>
                          {bm.pageNumber > 0 && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>{t('Page {pageNumber}', { pageNumber: bm.pageNumber })}</span>
                            </>
                          )}
                        </div>
                        {bm.chapterTitle && (
                          <div className="text-sm truncate" style={{ color: 'var(--reader-text-muted)' }} lang={langOf(bm.chapterTitle)}>
                            <bdi>{chapterName(bm.chapterTitle)}</bdi>
                          </div>
                        )}
                        {bm.snippet && (
                          <div className="text-sm font-semibold truncate" lang={langOf(bm.snippet)}>
                            <bdi>{bm.snippet}</bdi>
                          </div>
                        )}
                      </Button>

                      <IconButton variant="unstyled"
                        type="button"
                        onClick={() => onDeleteBookmark(bm.id)}
                        aria-label={t('Remove from favourites: chapter {chapterNumber}, panel {panelNumber}', { chapterNumber: bm.chapterNumber, panelNumber: bm.panelNumber })}
                        className="min-w-[48px] border-s flex items-center justify-center shrink-0"
                        style={{
                          borderColor: 'var(--reader-border)',
                          color: 'var(--reader-text-muted)',
                        }}
                      >
                        <Trash2 className="w-4 h-4" aria-hidden="true" />
                      </IconButton>
                    </div>
                  ))}

                  {hasMoreBookmarks && onLoadMoreBookmarks && (
                    <Button
                      type="button"
                      disabled={loadingMoreBookmarks}
                      onClick={onLoadMoreBookmarks}
                      data-testid="bookmarks-load-more-btn"
                      className="w-full"
                    >
                      <RefreshCw
                        className={`shrink-0 ${loadingMoreBookmarks ? 'animate-spin' : ''}`}
                        aria-hidden="true"
                      />
                      <span>{loadingMoreBookmarks ? t('Loading more favourites...') : t('Show more favourites')}</span>
                    </Button>
                  )}
                </div>
              )}
            </section>
          ) : (
            /* Chapter Filter & Search */
            <section role="tabpanel" tabIndex={0} id={`${tabsId}-content`} aria-labelledby={`${tabsId}-chapters`} className="space-y-2.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  {([['all', t('All')], ['unread', t('Unread')], ['read', t('Already read')]] as const).map(([tab, label]) => (
                    <Button variant="unstyled"
                      key={tab}
                      type="button"
                      onClick={() => setReadFilter(tab)}
                      aria-pressed={readFilter === tab}
                      className="min-h-[48px] px-2.5 rounded-lg border text-sm font-bold"
                      style={{
                        borderColor: readFilter === tab ? 'var(--reader-accent)' : 'var(--reader-border)',
                        backgroundColor: readFilter === tab ? 'var(--reader-accent)' : 'var(--reader-surface)',
                        color: readFilter === tab ? 'var(--reader-accent-fg)' : 'var(--reader-text)',
                      }}
                    >
                      {label}
                    </Button>
                  ))}
                </div>

              {chapters.length > 6 && (
                <div className="relative">
                  <Search
                    className="w-4 h-4 absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none"
                    style={{ color: 'var(--reader-text-muted)' }}
                    aria-hidden="true"
                  />
                  <TextField
                    type="search"
                    value={chapterQuery}
                    onChange={(e) => setChapterQuery(e.target.value)}
                    placeholder={t('Search')}
                    aria-label={t('Search chapters by number or title')}
                    className="w-full min-h-[48px] ps-9 pe-3 rounded-xl border text-sm"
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
                        ? t('No chapters yet.')
                        : t('No chapters yet. Choose “Look for chapters” above.')
                      : t('No chapters match this filter.')}
                  </p>
                </div>
              ) : (
                <div className="space-y-2">
                  {filteredChapters.map((ch) => {
                    const active = ch.chapter_id === currentChapterId;
                    const isRead = readSet.has(ch.chapter_id);
                    const displayTitle = !showOriginalJp && ch.title_kana ? ch.title_kana : ch.title;
                    const volume = chapterVolume(ch.chapter_id);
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
                        <Button variant="unstyled"
                          type="button"
                          aria-current={active ? 'page' : undefined}
                          onClick={() => {
                            onSelectChapter(ch.chapter_id);
                            onClose();
                          }}
                          className="flex-1 min-h-[60px] px-3.5 py-2.5 text-start flex items-center justify-between gap-2.5 min-w-0"
                        >
                          <div className="min-w-0 space-y-0.5">
                            <div className="text-sm sm:text-base font-bold leading-snug truncate" lang={langOf(displayTitle)}>
                              <bdi>{displayTitle}</bdi>
                            </div>
                            <div className="text-sm opacity-85 tabular-nums flex flex-wrap items-center gap-1.5">
                              {volume && <span>{t('Volume {volume}', { volume })}</span>}
                              <span>{formatChapterOrderLabel(ch)}</span>
                              <span aria-hidden="true">·</span>
                              <span>
                                {ch.has_spaced_kana === false
                                  ? plural(ch.panel_count ?? 0, '{count} page', '{count} pages')
                                  : plural(ch.panel_count ?? 0, '{count} panel', '{count} panels')}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span>{isRead ? t('Already read') : t('Unread')}</span>
                            </div>
                          </div>
                          <BookOpen className="w-4 h-4 shrink-0 opacity-80" aria-hidden="true" />
                        </Button>

                        <Button variant="unstyled"
                          type="button"
                          onClick={() => onToggleChapterRead(ch.chapter_id)}
                          aria-label={isRead ? t('Mark chapter {chapterNumber} as unread', { chapterNumber: ch.chapter_number }) : t('Mark chapter {chapterNumber} as read', { chapterNumber: ch.chapter_number })}
                          className="min-w-[48px] border-s flex items-center justify-center shrink-0"
                          style={{
                            borderColor: active ? 'var(--reader-accent-fg)' : 'var(--reader-border)',
                          }}
                        >
                          {isRead ? (
                            <CheckCircle2 className="w-5 h-5" aria-hidden="true" />
                          ) : (
                            <Circle className="w-5 h-5 opacity-60" aria-hidden="true" />
                          )}
                        </Button>
                      </div>
                    );
                  })}

                  {hasMoreChapters && onLoadMoreChapters && (
                    <Button
                      type="button"
                      disabled={loadingMoreChapters}
                      onClick={onLoadMoreChapters}
                      data-testid="chapters-load-more-btn"
                      className="w-full"
                    >
                      <RefreshCw
                        className={`shrink-0 ${loadingMoreChapters ? 'animate-spin' : ''}`}
                        aria-hidden="true"
                      />
                      <span>{loadingMoreChapters ? t('Loading more chapters...') : t('Show more chapters')}</span>
                    </Button>
                  )}
                </div>
              )}
            </section>
          )}
        </div>
    </Sheet>
  );
};
