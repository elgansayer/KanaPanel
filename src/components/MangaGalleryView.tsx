import React, { useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import { BookOpen, MoreHorizontal, Play } from 'lucide-react';
import type {
  LanguageIslandItem,
  ScrapeJobStatus,
  SeriesEntry,
  SeriesProgressRecord,
} from '../types/reader';
import { ALLOWED_GIGAVIEWER_HOSTS } from '../utils/readerState';
import { sanitizeAttributionUrl } from '../utils/pdfUploadHelper';
import { canDeleteCommunitySeries } from '../utils/moderationHelper';
import { comicName, partitionProfileComics, readersLanguageFirst } from '../utils/gallery';
import { cleanLanguage, JAPANESE, titleLanguage } from '../utils/languages';
import { COMIC_READING_LEVELS, cleanTags, tagLabel } from '../utils/comicTags';
import { languageLabel } from '../i18n/languageNames';
import { AddComicBar } from './AddComicBar';
import { ComicDetails } from './ComicDetails';
import { ComicImage } from './ComicImage';
import { LibraryActions } from './LibraryActions';
import { LibrarySeries, useLibrarySeries } from './LibrarySeries';
import { LibraryEditionHistory, useLibraryEditions, type SetPreferredEdition } from './LibraryEditionHistory';
import { seriesCover } from '../utils/libraryIdentification';
import type { EditLibraryComic } from './LibraryIdentification';
import { GalleryReadingGuide } from './GalleryReadingGuide';
import { ComicFilter, ComicsPage, FreeComics, useComicFilter } from './ComicFilter';
import type { AppAppearance } from '../utils/appearanceModel';
import { plural, t } from '../i18n/messages';
import { rich } from '../i18n/rich';
import { Button, Status, IconButton } from '../ui/components';

interface MangaGalleryViewProps {
  headerActions: HTMLElement | null;
  user: User | null;
  isAdmin: boolean;
  seriesList: SeriesEntry[];
  readerLanguage: string;
  studyLanguage: string;
  libraryLayout: AppAppearance['libraryLayout'];
  profileId: string;
  activeSeriesSlug: string;
  activeChapterId?: string;
  activePanelNumber?: number;
  activeChapterPanelCount?: number;
  /** Where reading stopped in the active comic, such as "Chapter 1 · Panel 7". */
  activePlace: string | null;
  progressBySeries: Record<string, SeriesProgressRecord>;
  savedItems: readonly LanguageIslandItem[];
  scrapeJobs: Record<string, ScrapeJobStatus>;
  onEditSeries: EditLibraryComic;
  onSetPreferredEdition: SetPreferredEdition;
  onRestoreEarlierPages: (slug: string) => Promise<void>;
  onLoadPrivateDetails: (series: SeriesEntry) => Promise<SeriesEntry>;
  onSelectSeries: (seriesSlug: string) => void;
  onReadFromLink: (url: string, englishTitle: string) => Promise<void>;
  onDeleteOwnSeries: (series: SeriesEntry) => Promise<void>;
  onAutoScrapeSeries: (series: SeriesEntry) => Promise<void> | void;
  onReprocessSeries?: (series: SeriesEntry) => Promise<void> | void;
  reprocessingSeriesSlug?: string | null;
  reprocessingProgress?: { done: number; total: number } | null;
  onOpenUploadModal: () => void;
  onRetag?: () => Promise<void>;
  onReportCommunitySeries: (series: SeriesEntry) => void;
  onDeleteCommunitySeries: (seriesId: string) => Promise<void>;
  hasMoreCloudSeries: boolean;
  loadingMoreCloudSeries: boolean;
  onLoadMoreCloudSeries: () => void;
  hasMoreCommunitySeries: boolean;
  loadingMoreCommunitySeries: boolean;
  onLoadMoreCommunitySeries: () => void;
  /** `library` shows only comics from the community and KanaPanel, never the reader's own. */
  place?: 'mine' | 'library';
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

function readingLevelTag(series: SeriesEntry): string | undefined {
  const tags = cleanTags(series.tags);
  return COMIC_READING_LEVELS.find((level) => tags.includes(level));
}

export const MangaGalleryView: React.FC<MangaGalleryViewProps> = ({
  headerActions,
  user,
  isAdmin,
  seriesList,
  readerLanguage,
  studyLanguage,
  libraryLayout,
  profileId,
  activeSeriesSlug,
  activeChapterId,
  activePanelNumber,
  activeChapterPanelCount,
  activePlace,
  progressBySeries,
  savedItems,
  scrapeJobs,
  onEditSeries,
  onSetPreferredEdition,
  onRestoreEarlierPages,
  onLoadPrivateDetails,
  onSelectSeries,
  onReadFromLink,
  onDeleteOwnSeries,
  onAutoScrapeSeries,
  onReprocessSeries,
  reprocessingSeriesSlug,
  reprocessingProgress,
  onOpenUploadModal,
  onRetag,
  onReportCommunitySeries,
  onDeleteCommunitySeries,
  hasMoreCloudSeries,
  loadingMoreCloudSeries,
  onLoadMoreCloudSeries,
  hasMoreCommunitySeries,
  loadingMoreCommunitySeries,
  onLoadMoreCommunitySeries,
  place = 'mine',
}) => {
  // The Library gets new comics from the community and KanaPanel; My comics keeps only the reader's own.
  const library = place === 'library';
  const pool = useMemo(
    () => library ? seriesList.filter((s) => s.is_community || s.is_gallery) : seriesList.filter((s) => !s.is_community && !s.is_gallery),
    [library, seriesList],
  );
  const filter = useComicFilter(pool, readerLanguage, activeSeriesSlug, profileId, studyLanguage, !library);
  const { found } = filter;
  const pageKey = JSON.stringify([filter.words, filter.languages, filter.tags, filter.collection]);
  const [detailsSlug, setDetailsSlug] = useState<string | null>(null);
  const [guideSlug, setGuideSlug] = useState<string | null>(null);
  const detailed = seriesList.find((s) => s.series_slug === detailsSlug) ?? null;
  const guided = seriesList.find((s) => s.series_slug === guideSlug && s.is_gallery) ?? null;

  const editions = useLibraryEditions(seriesList);
  const { mine: owned, shared } = partitionProfileComics(found, profileId);
  const mine = library ? [] : owned.filter((comic) => !editions.archived.has(comic.series_slug));
  const { groups, grouped } = useLibrarySeries(mine, progressBySeries);
  const free = readersLanguageFirst(found.filter((s) => s.is_gallery), readerLanguage);
  const community = readersLanguageFirst(found.filter((s) => s.is_community), readerLanguage);
  const current = filter.active
    ? undefined
    : library
      ? found.find((s) => s.series_slug === activeSeriesSlug)
      : found.find((s) => s.series_slug === activeSeriesSlug && !editions.archived.has(s.series_slug));
  const others = mine.filter((s) => s !== current && !grouped.has(s.series_slug));

  const chapterCount = (s: SeriesEntry) =>
    Math.max(s.chapter_count || 0, scrapeJobs[s.series_slug]?.discoveredCount || 0);

  const inProgress = (s: SeriesEntry): boolean => {
    const place = progressBySeries[s.series_slug];
    return Boolean(place?.lastChapterId && place.panelNumber) || (place?.readChapters.length ?? 0) > 0;
  };

  const progressPercent = (s: SeriesEntry): number | null => {
    const count = chapterCount(s);
    const place = progressBySeries[s.series_slug];
    if (!place || count <= 0) return null;
    const readSet = new Set(place.readChapters);
    let currentFraction = 0;
    if (
      s.series_slug === activeSeriesSlug &&
      activeChapterId &&
      !readSet.has(activeChapterId) &&
      activeChapterPanelCount &&
      activeChapterPanelCount > 0 &&
      activePanelNumber &&
      activePanelNumber > 0
    ) {
      currentFraction = Math.min(1, activePanelNumber / activeChapterPanelCount);
    }
    const done = readSet.size + currentFraction;
    if (done <= 0) return null;
    return Math.max(0, Math.min(100, Math.round((done / count) * 100)));
  };

  const status = (s: SeriesEntry): string => {
    if (reprocessingSeriesSlug === s.series_slug) {
      return reprocessingProgress && reprocessingProgress.total > 0
        ? `${t('Reprocessing...')} ${Math.floor(100 * reprocessingProgress.done / reprocessingProgress.total)}%`
        : t('Reprocessing...');
    }
    const job = scrapeJobs[s.series_slug];
    if (job?.status === 'running') return t('Looking for chapters. Found: {count}', { count: job.discoveredCount });
    if (job?.status === 'error') return t('Could not look for chapters: {error}', { error: t(job.error ?? '') });
    const count = chapterCount(s);
    const place = progressBySeries[s.series_slug];
    if (place?.lastChapterId && place.panelNumber) {
      return [t('Continue reading'), t('Panel {panelNumber}', { panelNumber: place.panelNumber })].join(' · ');
    }
    const read = place?.readChapters.length ?? 0;
    if (read > 0) return t('Chapters read: {read} of {count}', { read, count });
    return count > 0 ? plural(count, '{count} chapter', '{count} chapters') : t('No chapters yet');
  };

  const cover = (s: SeriesEntry, className: string) => {
    const src = seriesCover(s) || scrapeJobs[s.series_slug]?.coverImageUrl;
    return (
      <span
        className={`block overflow-hidden shrink-0 border ${className}`}
        style={{ backgroundColor: 'var(--reader-panel-bg)', borderColor: 'var(--reader-border)' }}
      >
        {src ? (
          <ComicImage src={src} alt="" loading="lazy" referrerPolicy="no-referrer" className="w-full h-full object-contain" />
        ) : (
          <span className="w-full h-full flex items-center justify-center" style={{ color: 'var(--reader-text-muted)' }}>
            <BookOpen className="w-8 h-8" aria-hidden="true" />
          </span>
        )}
      </span>
    );
  };

  const moreButton = (s: SeriesEntry, className = '') => (
    <IconButton
      variant="unstyled"
      type="button"
      data-testid={`comic-more-${s.series_slug}`}
      aria-label={t('More about {englishTitle}', { englishTitle: comicName(s.english_title) })}
      aria-haspopup="dialog"
      onPress={() => setDetailsSlug(s.series_slug)}
      className={`min-h-[48px] min-w-[48px] rounded-xl border flex items-center justify-center shrink-0 cursor-pointer ${className}`}
      style={{
        color: 'var(--reader-text)',
        borderColor: 'var(--reader-border)',
        backgroundColor: 'var(--reader-surface-elevated)',
      }}
    >
      <MoreHorizontal className="size-[20px]" aria-hidden="true" />
    </IconButton>
  );

  const openComic = (comic: SeriesEntry) => {
    if (comic.is_gallery) setGuideSlug(comic.series_slug);
    else onSelectSeries(comic.series_slug);
  };

  const availableComics = useMemo(() => {
    const { mine, shared } = partitionProfileComics(pool, profileId);
    const visible = new Set([...mine, ...shared]);
    return pool.filter((comic) => !editions.archived.has(comic.series_slug) && (comic.is_gallery || visible.has(comic)));
  }, [editions.archived, profileId, pool]);

  const libraryCount = useMemo(() => {
    const { mine, shared } = partitionProfileComics(pool, profileId);
    return mine.filter((comic) => !editions.archived.has(comic.series_slug)).length + shared.length;
  }, [editions.archived, profileId, pool]);

  const isList = libraryLayout === 'list';
  const isAuto = libraryLayout === 'auto';

  const gridClass = isList
    ? 'grid-cols-1'
    : isAuto
      ? 'grid-cols-1 sm:grid-cols-[repeat(auto-fill,minmax(min(100%,max(var(--ui-gallery-column),13.5rem)),1fr))]'
      : 'grid-cols-[repeat(auto-fill,minmax(min(100%,max(var(--ui-gallery-column),13.5rem)),1fr))]';

  const cardClass = isList
    ? 'flex-wrap items-center gap-3 p-[var(--ui-card-padding)]'
    : isAuto
      ? 'flex-wrap items-center gap-3 p-[var(--ui-card-padding)] sm:flex-col sm:flex-nowrap sm:items-stretch sm:gap-0 sm:p-0'
      : 'flex-col items-stretch';

  const grid = (list: SeriesEntry[]) => (
    <ul data-layout={isList ? 'list' : 'grid'} className={`grid gap-[var(--ui-card-gap)] ${gridClass}`}>
      {list.map((s) => {
        const title = comicName(s.english_title);
        const lang = cleanLanguage(s.language);
        const level = readingLevelTag(s);
        const resumed = inProgress(s);
        const author = s.original_author || s.source_publisher;
        return (
          <li
            key={s.series_slug}
            data-testid={`gallery-card-${s.series_slug}`}
            className={`gallery-card rounded-2xl border overflow-hidden flex ${cardClass}`}
          >
            {cover(
              s,
              isList
                ? 'w-[var(--ui-cover-width)] h-[var(--ui-cover-height)] rounded-xl'
                : isAuto
                  ? 'w-[var(--ui-cover-width)] h-[var(--ui-cover-height)] rounded-xl sm:w-full sm:h-auto sm:aspect-[4/5] sm:rounded-none sm:border-0 sm:border-b'
                  : 'w-full aspect-[4/5] border-0 border-b'
            )}
            <div
              className={`min-w-0 flex flex-col gap-1.5 ${
                isList
                  ? 'min-w-[min(100%,9rem)] flex-1'
                  : isAuto
                    ? 'min-w-[min(100%,9rem)] flex-1 sm:px-[var(--ui-card-padding)] sm:pt-[var(--ui-card-padding)] sm:pb-2'
                    : 'flex-1 px-[var(--ui-card-padding)] pt-[var(--ui-card-padding)] pb-2'
              }`}
            >
              <span className="block text-base font-bold leading-snug line-clamp-3 break-words">
                {title}
              </span>
              {author && (
                <span className="block text-sm line-clamp-2" style={{ color: 'var(--reader-text-muted)' }}>
                  {author}
                </span>
              )}
              <Status as="span" className="block min-w-0 text-sm tabular-nums break-words" style={{ color: 'var(--reader-text-muted)' }}>
                {status(s)}
              </Status>
              {(lang || level) && (
                <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                  {lang && <span className="gallery-pill wrap-anywhere">{languageLabel(s.language!)}</span>}
                  {level && <span className="gallery-pill wrap-anywhere">{tagLabel(level)}</span>}
                </div>
              )}
            </div>
            <div
              className={`flex items-center gap-2 ${
                isList
                  ? 'shrink-0 ms-auto'
                  : isAuto
                    ? 'shrink-0 ms-auto sm:ms-0 sm:px-[var(--ui-card-padding)] sm:pb-[var(--ui-card-padding)] sm:pt-1'
                    : 'px-[var(--ui-card-padding)] pb-[var(--ui-card-padding)] pt-1'
              }`}
            >
              <Button
                variant="primary"
                type="button"
                aria-haspopup={s.is_gallery ? 'dialog' : undefined}
                onPress={() => openComic(s)}
                className={`gallery-card-open min-h-[48px] text-sm sm:text-base ${
                  isList ? 'px-4' : isAuto ? 'px-4 sm:flex-1 sm:px-3' : 'flex-1 px-3'
                }`}
              >
                <Play className="size-4 fill-current shrink-0 rtl:rotate-180" aria-hidden="true" />
                <span>{resumed ? t('Continue') : t('Read')}</span>
                <span className="sr-only"> {title}</span>
              </Button>
              {moreButton(s)}
            </div>
          </li>
        );
      })}
    </ul>
  );

  const loadMore = (label: string, loading: boolean, onClick: () => void, testId: string) => (
    <Button
      type="button"
      disabled={loading}
      onPress={onClick}
      data-testid={testId}
      className="w-full sm:w-auto border-[var(--reader-border)]!"
    >
      {loading ? t('Loading...') : label}
    </Button>
  );

  const currentTitle = current ? comicName(current.english_title) : '';
  const currentLang = current ? cleanLanguage(current.language) : undefined;
  const currentLevel = current ? readingLevelTag(current) : undefined;
  const currentProgress = current ? progressPercent(current) : null;
  const currentStatusText = current
    ? scrapeJobs[current.series_slug]?.status === 'running'
      ? status(current)
      : activePlace ?? status(current)
    : '';
  const showHeaderActions = others.length > 0 || hasMoreCloudSeries;
  const othersCount = library ? free.length + community.length : others.length;
  const hasMoreInPlace = library ? hasMoreCommunitySeries : hasMoreCloudSeries;

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-4 sm:py-7 space-y-4 sm:space-y-6">
      <div className="space-y-0.5">
        <h1 className="text-2xl sm:text-3xl font-bold ltr:tracking-tight">{library ? t('Library') : t('My comics')}</h1>
        {((library ? othersCount > 0 : libraryCount > 0) || (!library && savedItems.length > 0)) && (
          <p className="text-sm tabular-nums" style={{ color: 'var(--reader-text-muted)' }}>
            {[
              library
                ? othersCount > 0 ? plural(othersCount, '{count} comic', '{count} comics') : ''
                : libraryCount > 0 ? plural(libraryCount, '{count} comic', '{count} comics') : '',
              !library && savedItems.length > 0 ? t('Language Island ({count})', { count: savedItems.length }) : '',
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
        )}
      </div>

      {(current || !filter.active) && (
        <div className={current && !filter.active ? 'grid grid-cols-1 gap-4 lg:gap-5 lg:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)] items-stretch' : undefined}>
          {current && (
            <section
              aria-label={t('Continue reading')}
              data-testid="continue-reading"
              className="gallery-hero-card min-w-0 rounded-2xl border p-3.5 sm:p-5 flex flex-wrap items-start gap-3.5 sm:gap-5"
            >
              {cover(current, 'w-[96px] sm:w-[136px] aspect-[4/5] rounded-xl')}
              <div className="min-w-[min(100%,11rem)] max-w-full flex-1 flex flex-col justify-between gap-2.5 sm:gap-3">
                <div className="space-y-1.5 min-w-0">
                  <p className="text-xs font-bold uppercase tracking-wider" style={{ color: 'var(--reader-text-muted)' }}>
                    {t('Continue reading')}
                  </p>
                  <h2 className="text-xl sm:text-2xl font-bold leading-snug line-clamp-2 break-words">
                    {currentTitle}
                  </h2>
                  {current.series_title && current.series_title !== currentTitle && (
                    <p className="text-sm line-clamp-1 break-words" style={{ color: 'var(--reader-text-muted)' }}>
                      <bdi lang={titleLanguage(current.series_title, current.language ?? JAPANESE)}>
                        {current.series_title}
                      </bdi>
                    </p>
                  )}
                  <p className="text-sm sm:text-base tabular-nums" style={{ color: 'var(--reader-text-muted)' }}>
                    {currentStatusText}
                  </p>
                  {currentProgress !== null && (
                    <div className="flex items-center gap-2.5 pt-0.5">
                      <div
                        role="progressbar"
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-valuenow={currentProgress}
                        aria-label={t('Continue reading')}
                        className="h-2 flex-1 rounded-full overflow-hidden"
                        style={{ backgroundColor: 'var(--reader-surface-elevated)' }}
                      >
                        <div
                          className="h-full rounded-full"
                          style={{
                            width: `${currentProgress}%`,
                            backgroundColor: 'var(--reader-accent)',
                          }}
                        />
                      </div>
                      <span className="text-xs font-bold tabular-nums shrink-0">{currentProgress}%</span>
                    </div>
                  )}
                  {(currentLang || currentLevel) && (
                    <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                      {currentLang && <span className="gallery-pill wrap-anywhere">{languageLabel(current.language!)}</span>}
                      {currentLevel && <span className="gallery-pill wrap-anywhere">{tagLabel(currentLevel)}</span>}
                    </div>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2 pt-0.5">
                  <Button
                    type="button"
                    data-testid="continue-reading-btn"
                    onPress={() => onSelectSeries(current.series_slug)}
                    variant="primary"
                    className="flex-1 sm:flex-initial min-h-[48px] px-5 sm:px-6 text-base"
                  >
                    <BookOpen className="size-[20px] shrink-0" aria-hidden="true" />
                    <span>{activePlace ? t('Continue reading') : t('Read')}</span>
                  </Button>
                  {moreButton(current)}
                </div>
              </div>
            </section>
          )}

          {!filter.active && !library && <AddComicBar onReadFromLink={onReadFromLink} onOpenUploadModal={onOpenUploadModal} />}
        </div>
      )}

      <ComicFilter filter={filter} headerActions={headerActions} />

      {!filter.freeOnly && (
        <>
          {!library && <>
          <div className="flex flex-wrap items-center justify-end gap-2 empty:hidden">
            <LibraryActions comics={mine} onSave={onEditSeries} onRetag={onRetag} />
          </div>
          <LibrarySeries groups={groups} onOpen={onSelectSeries} render={grid} />
          <LibraryEditionHistory
            groups={editions.groups}
            compatible={mine.filter((comic) => comic.can_restore_pages)}
            onOpen={onSelectSeries}
            onSetPreferredEdition={onSetPreferredEdition}
            onRestoreEarlierPages={onRestoreEarlierPages}
          />

          {!library && showHeaderActions && (
            <section aria-labelledby="my-comics-heading" className="space-y-3">
              <h2 id="my-comics-heading" className="text-lg font-bold">
                {filter.active ? t('Found in my comics') : current ? t('My other comics') : t('All my comics')}
              </h2>
              <ComicsPage key={`library:${pageKey}`} comics={others}>{grid}</ComicsPage>
              {hasMoreCloudSeries &&
                loadMore(t('Show more of my comics'), loadingMoreCloudSeries, onLoadMoreCloudSeries, 'gallery-load-more-btn')}
            </section>
          )}
          </>}

          {!library && (shared.some((s) => s !== current) || hasMoreCommunitySeries) && (
            <section aria-labelledby="shared-comics-heading" className="space-y-3">
              <h2 id="shared-comics-heading" className="text-lg font-bold">
                {t('Shared by other readers')}
              </h2>
              <ComicsPage key={`shared:${pageKey}`} comics={shared.filter((s) => s !== current)}>{grid}</ComicsPage>
              {hasMoreCommunitySeries &&
                loadMore(
                  t('Show more shared comics'),
                  loadingMoreCommunitySeries,
                  onLoadMoreCommunitySeries,
                  'gallery-load-more-community-btn'
                )}
            </section>
          )}
        </>
      )}

      {library && free.length > 0 && (
        <FreeComics key={`free:${pageKey}`} comics={free}>{grid}</FreeComics>
      )}

      {library && (community.length > 0 || hasMoreCommunitySeries) && (
        <section aria-labelledby="community-comics-heading" data-testid="community-comics" className="space-y-3">
          <h2 id="community-comics-heading" className="text-xl font-bold">
            {t('From the community')}
          </h2>
          <ComicsPage key={`community:${pageKey}`} comics={community} size={6} compact>{grid}</ComicsPage>
          {hasMoreCommunitySeries &&
            loadMore(
              t('Show more of my comics'),
              loadingMoreCommunitySeries,
              onLoadMoreCommunitySeries,
              'gallery-load-more-community-btn'
            )}
        </section>
      )}

      {library && othersCount === 0 && !filter.active && !hasMoreCommunitySeries && (
        <p data-testid="library-empty" className="text-base leading-relaxed" style={{ color: 'var(--reader-text-muted)' }}>
          {t('No community comics yet.')}
        </p>
      )}

      <p
        data-testid="gallery-legal-notice"
        className="pt-4 border-t text-sm leading-relaxed"
        style={{ borderColor: 'var(--reader-border)', color: 'var(--reader-text-muted)' }}
      >
        {rich('Comics belong to their authors and publishers. Open <strong>More</strong> (…) on a comic for its author and a link to the original page.', {
          strong: (inner) => <strong>{inner}</strong>,
        })}
      </p>

      {detailed && (
        <ComicDetails
          series={detailed}
          seriesList={availableComics}
          profileId={profileId}
          onEditSeries={onEditSeries}
          onLoadPrivateDetails={onLoadPrivateDetails}
          findingChapters={scrapeJobs[detailed.series_slug]?.status === 'running'}
          onClose={() => setDetailsSlug(null)}
          onSelectSeries={openComic}
          onContinue={progressBySeries[detailed.series_slug]?.lastChapterId ? () => onSelectSeries(detailed.series_slug) : undefined}
          onFindChapters={hasPublisherPage(detailed) ? () => void onAutoScrapeSeries(detailed) : undefined}
          onReprocess={
            onReprocessSeries && (
              hasPublisherPage(detailed) ||
              (detailed.source_type === 'uploaded' &&
                detailed.manifest_url.startsWith('/data/uploads/') &&
                (detailed.is_custom || Boolean(user && detailed.created_by_uid === user.uid) || isAdmin))
            )
              ? () => void onReprocessSeries(detailed)
              : undefined
          }
          reprocessing={reprocessingSeriesSlug === detailed.series_slug || scrapeJobs[detailed.series_slug]?.status === 'running'}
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

      {guided && (
        <GalleryReadingGuide
          key={guided.series_slug}
          comic={guided}
          readerLanguage={readerLanguage}
          onClose={() => setGuideSlug(null)}
          onRead={() => {
            setGuideSlug(null);
            onSelectSeries(guided.series_slug);
          }}
        />
      )}
    </div>
  );
};
