import React, { useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import { BookOpen, MoreHorizontal, Search } from 'lucide-react';
import type {
  BatchConvertStatus,
  CommunityReportEntry,
  MangaBookmark,
  ScrapeJobStatus,
  SeriesEntry,
  SeriesProgressRecord,
} from '../types/reader';
import { ALLOWED_GIGAVIEWER_HOSTS, getSeriesBookmarks } from '../utils/readerState';
import { sanitizeAttributionUrl } from '../utils/pdfUploadHelper';
import { canDeleteCommunitySeries } from '../utils/moderationHelper';
import { AddComicBar } from './AddComicBar';
import { AdminQueue } from './AdminQueue';
import { ComicDetails } from './ComicDetails';

/** A search box is only in the way while every comic is in view. */
const SEARCH_FROM = 7;

interface MangaGalleryViewProps {
  user: User | null;
  isAdmin: boolean;
  seriesList: SeriesEntry[];
  activeSeriesSlug: string;
  /** Where reading stopped in the active comic, such as "Chapter 1 · Panel 7". */
  activePlace: string | null;
  progressBySeries: Record<string, SeriesProgressRecord>;
  bookmarks: MangaBookmark[];
  scrapeJobs: Record<string, ScrapeJobStatus>;
  batchConvertState: BatchConvertStatus;
  openReports: CommunityReportEntry[];
  onSelectSeries: (seriesSlug: string) => void;
  onJumpToBookmark: (bookmark: MangaBookmark) => void;
  onReadFromLink: (url: string, englishTitle: string) => Promise<void>;
  onDeleteOwnSeries: (series: SeriesEntry) => Promise<void>;
  onAutoScrapeSeries: (series: SeriesEntry) => Promise<void> | void;
  onConvertAllCloud: (runOcr: boolean) => Promise<void> | void;
  onOpenUploadModal: () => void;
  onReportCommunitySeries: (series: SeriesEntry) => void;
  onDeleteCommunitySeries: (seriesId: string) => Promise<void>;
  onResolveModerationReport: (params: {
    report: CommunityReportEntry;
    action: 'remove-and-resolve' | 'resolve' | 'dismiss';
  }) => Promise<void>;
  hasMoreCloudSeries: boolean;
  loadingMoreCloudSeries: boolean;
  onLoadMoreCloudSeries: () => void;
  hasMoreCommunitySeries: boolean;
  loadingMoreCommunitySeries: boolean;
  onLoadMoreCommunitySeries: () => void;
  hasMoreReports: boolean;
  loadingMoreReports: boolean;
  onLoadMoreReports: () => void;
}

/** Only comics from a publisher's site have more chapters to look for. */
function hasPublisherPage(series: SeriesEntry): boolean {
  const url = sanitizeAttributionUrl(series.start_url);
  if (!url || series.source_type === 'uploaded') return false;
  try {
    return ALLOWED_GIGAVIEWER_HOSTS.has(new URL(url).hostname.toLowerCase());
  } catch {
    return false;
  }
}

export const MangaGalleryView: React.FC<MangaGalleryViewProps> = ({
  user,
  isAdmin,
  seriesList,
  activeSeriesSlug,
  activePlace,
  progressBySeries,
  bookmarks,
  scrapeJobs,
  batchConvertState,
  openReports,
  onSelectSeries,
  onJumpToBookmark,
  onReadFromLink,
  onDeleteOwnSeries,
  onAutoScrapeSeries,
  onConvertAllCloud,
  onOpenUploadModal,
  onReportCommunitySeries,
  onDeleteCommunitySeries,
  onResolveModerationReport,
  hasMoreCloudSeries,
  loadingMoreCloudSeries,
  onLoadMoreCloudSeries,
  hasMoreCommunitySeries,
  loadingMoreCommunitySeries,
  onLoadMoreCommunitySeries,
  hasMoreReports,
  loadingMoreReports,
  onLoadMoreReports,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [detailsSlug, setDetailsSlug] = useState<string | null>(null);
  const detailed = seriesList.find((s) => s.series_slug === detailsSlug) ?? null;

  const query = searchQuery.trim().toLowerCase();
  const found = useMemo(
    () =>
      seriesList.filter((s) =>
        [s.english_title, s.series_title, s.series_title_kana, s.source_site, s.original_author, s.source_publisher, s.created_by_name].some(
          (text) => text?.toLowerCase().includes(query)
        )
      ),
    [seriesList, query]
  );
  const mine = found.filter((s) => !s.is_community);
  const shared = found.filter((s) => s.is_community);
  const current = query ? undefined : found.find((s) => s.series_slug === activeSeriesSlug);
  const others = mine.filter((s) => s !== current);

  const chapterCount = (s: SeriesEntry) =>
    Math.max(s.chapter_count || 0, scrapeJobs[s.series_slug]?.discoveredCount || 0);

  const status = (s: SeriesEntry): string => {
    const job = scrapeJobs[s.series_slug];
    if (job?.status === 'running') return `Looking for chapters: ${job.discoveredCount} found`;
    if (job?.status === 'error') return `Could not look for chapters: ${job.error}`;
    const count = chapterCount(s);
    const read = progressBySeries[s.series_slug]?.readChapters.length ?? 0;
    const chapters = `${count} chapter${count === 1 ? '' : 's'}`;
    return read > 0 ? `${read} of ${chapters} read` : count > 0 ? chapters : 'No chapters yet';
  };

  const cover = (s: SeriesEntry, className: string) => {
    const src = scrapeJobs[s.series_slug]?.coverImageUrl || s.cover_image_url;
    return (
      <span
        className={`block overflow-hidden shrink-0 ${className}`}
        style={{ backgroundColor: 'var(--reader-panel-bg)' }}
      >
        {src ? (
          <img src={src} alt="" loading="lazy" className="w-full h-full object-cover" />
        ) : (
          <span className="w-full h-full flex items-center justify-center" style={{ color: 'var(--reader-text-muted)' }}>
            <BookOpen className="w-8 h-8" aria-hidden="true" />
          </span>
        )}
      </span>
    );
  };

  const moreButton = (s: SeriesEntry) => (
    <button
      type="button"
      data-testid={`comic-more-${s.series_slug}`}
      aria-label={`More about ${s.english_title}`}
      aria-haspopup="dialog"
      onClick={() => setDetailsSlug(s.series_slug)}
      className="min-h-[48px] min-w-[48px] rounded-xl flex items-center justify-center shrink-0"
      style={{ color: 'var(--reader-text)' }}
    >
      <MoreHorizontal className="w-6 h-6" aria-hidden="true" />
    </button>
  );

  const grid = (list: SeriesEntry[]) => (
    <ul className="grid gap-4 grid-cols-[repeat(auto-fill,minmax(150px,1fr))] sm:grid-cols-[repeat(auto-fill,minmax(190px,1fr))]">
      {list.map((s) => (
        <li
          key={s.series_slug}
          data-testid={`gallery-card-${s.series_slug}`}
          className="rounded-2xl border overflow-hidden flex flex-col"
          style={{ borderColor: 'var(--reader-border)', backgroundColor: 'var(--reader-surface)' }}
        >
          <button type="button" onClick={() => onSelectSeries(s.series_slug)} className="flex-1 w-full flex flex-col text-left">
            {cover(s, 'w-full aspect-[4/5]')}
            <span className="block px-3 pt-3 text-base font-bold leading-snug line-clamp-3 break-words">
              {s.english_title}
            </span>
            {(s.original_author || s.source_publisher) && (
              <span className="block px-3 pt-1 text-sm line-clamp-2" style={{ color: 'var(--reader-text-muted)' }}>
                {s.original_author || s.source_publisher}
              </span>
            )}
          </button>
          <div className="pl-3 pr-1 pb-1 flex items-center justify-between gap-1">
            <span role="status" className="min-w-0 text-sm tabular-nums break-words" style={{ color: 'var(--reader-text-muted)' }}>
              {status(s)}
            </span>
            {moreButton(s)}
          </div>
        </li>
      ))}
    </ul>
  );

  const loadMore = (label: string, loading: boolean, onClick: () => void, testId: string) => (
    <button
      type="button"
      disabled={loading}
      onClick={onClick}
      data-testid={testId}
      className="w-full sm:w-auto min-h-[52px] px-6 rounded-xl border text-base font-bold disabled:opacity-55"
      style={{ borderColor: 'var(--reader-text-muted)' }}
    >
      {loading ? 'Loading...' : label}
    </button>
  );

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-5 sm:py-8 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">My comics</h1>
        {(seriesList.length >= SEARCH_FROM || hasMoreCloudSeries) && (
          <div className="relative w-full sm:max-w-sm">
            <Search
              className="w-5 h-5 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
              style={{ color: 'var(--reader-text-muted)' }}
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search"
              aria-label="Search comics by title, author or publisher"
              className="w-full min-h-[52px] pl-11 pr-4 rounded-xl border-2 text-base"
              style={{
                backgroundColor: 'var(--reader-surface)',
                borderColor: 'var(--reader-text-muted)',
                color: 'var(--reader-text)',
              }}
            />
          </div>
        )}
      </div>

      {query && found.length === 0 && <p className="text-lg">No comics match “{searchQuery.trim()}”.</p>}

      {current && (
        <section
          aria-label="Continue reading"
          data-testid="continue-reading"
          className="rounded-2xl border-2 p-3 sm:p-4 flex items-stretch gap-4"
          style={{ borderColor: 'var(--reader-accent)', backgroundColor: 'var(--reader-surface)' }}
        >
          {cover(current, 'w-24 sm:w-36 aspect-[4/5] rounded-xl self-start')}
          <div className="min-w-0 flex-1 flex flex-col justify-between gap-3">
            <div className="flex items-start justify-between gap-1">
              <div className="min-w-0">
                <h2 className="text-xl sm:text-2xl font-bold leading-snug line-clamp-3 break-words">{current.english_title}</h2>
                <p className="text-base tabular-nums" style={{ color: 'var(--reader-text-muted)' }}>
                  {scrapeJobs[current.series_slug]?.status === 'running' ? status(current) : activePlace ?? status(current)}
                </p>
              </div>
              {moreButton(current)}
            </div>
            <button
              type="button"
              data-testid="continue-reading-btn"
              onClick={() => onSelectSeries(current.series_slug)}
              className="w-full sm:w-auto sm:self-start min-h-[52px] px-8 rounded-xl text-lg font-bold"
              style={{ backgroundColor: 'var(--reader-accent)', color: 'var(--reader-accent-fg)' }}
            >
              {activePlace ? 'Continue' : 'Read'}
            </button>
          </div>
        </section>
      )}

      {!query && <AddComicBar onReadFromLink={onReadFromLink} onOpenUploadModal={onOpenUploadModal} />}

      {(others.length > 0 || hasMoreCloudSeries) && (
        <section aria-labelledby="my-comics-heading" className="space-y-3">
          <h2 id="my-comics-heading" className="text-lg font-bold">
            {query ? 'Found in my comics' : current ? 'My other comics' : 'All my comics'}
          </h2>
          {grid(others)}
          {hasMoreCloudSeries &&
            loadMore('Show more of my comics', loadingMoreCloudSeries, onLoadMoreCloudSeries, 'gallery-load-more-btn')}
        </section>
      )}

      {(shared.some((s) => s !== current) || hasMoreCommunitySeries) && (
        <section aria-labelledby="shared-comics-heading" className="space-y-3">
          <h2 id="shared-comics-heading" className="text-lg font-bold">
            Shared by other readers
          </h2>
          {grid(shared.filter((s) => s !== current))}
          {hasMoreCommunitySeries &&
            loadMore(
              'Show more shared comics',
              loadingMoreCommunitySeries,
              onLoadMoreCommunitySeries,
              'gallery-load-more-community-btn'
            )}
        </section>
      )}

      {isAdmin && (
        <AdminQueue
          openReports={openReports}
          batchConvertState={batchConvertState}
          onConvertAllCloud={onConvertAllCloud}
          onResolveModerationReport={onResolveModerationReport}
          hasMoreReports={hasMoreReports}
          loadingMoreReports={loadingMoreReports}
          onLoadMoreReports={onLoadMoreReports}
        />
      )}

      <p data-testid="gallery-legal-notice" className="text-sm leading-relaxed" style={{ color: 'var(--reader-text-muted)' }}>
        Comics belong to their authors and publishers. Open <strong>More</strong> (…) on a comic for its author and a link to
        the original page.
      </p>

      {detailed && (
        <ComicDetails
          series={detailed}
          latestBookmark={getSeriesBookmarks(bookmarks, detailed.series_slug)[0] ?? null}
          findingChapters={scrapeJobs[detailed.series_slug]?.status === 'running'}
          onClose={() => setDetailsSlug(null)}
          onJumpToBookmark={onJumpToBookmark}
          onFindChapters={hasPublisherPage(detailed) ? () => void onAutoScrapeSeries(detailed) : undefined}
          onDelete={
            detailed.is_community
              ? canDeleteCommunitySeries(detailed, user?.uid, isAdmin)
                ? () => onDeleteCommunitySeries(detailed.series_slug)
                : undefined
              : detailed.source_type !== 'bundled' &&
                  (detailed.is_custom || Boolean(user && detailed.created_by_uid === user.uid))
                ? () => onDeleteOwnSeries(detailed)
                : undefined
          }
          onReport={
            detailed.is_community
              ? () => {
                  setDetailsSlug(null);
                  onReportCommunitySeries(detailed);
                }
              : undefined
          }
        />
      )}
    </div>
  );
};
