import React, { useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import { BookOpen, MoreHorizontal } from 'lucide-react';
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
import { cleanLanguage } from '../utils/languages';
import { languageLabel } from '../i18n/languageNames';
import { AddComicBar } from './AddComicBar';
import { ComicDetails } from './ComicDetails';
import { ComicImage } from './ComicImage';
import { LibrarySeries, IdentifyLibraryButton, useLibrarySeries } from './LibrarySeries';
import { LibraryEditionHistory, useLibraryEditions, type SetPreferredEdition } from './LibraryEditionHistory';
import { seriesCover } from '../utils/libraryIdentification';
import type { EditLibraryComic } from './LibraryIdentification';
import { Sheet } from './Sheet';
import { LibraryDiscovery } from './LibraryDiscovery';
import { GalleryReadingGuide } from './GalleryReadingGuide';
import { RetagLibraryButton } from './RetagLibraryButton';
import { ComicFilter, ComicsPage, FreeComics, useComicFilter } from './ComicFilter';
import type { AppAppearance } from '../utils/appearanceModel';
import type { StudyPlan } from '../utils/studyPlan';
import { plural, t } from '../i18n/messages';
import { rich } from '../i18n/rich';
import { Button, Status, IconButton } from '../ui/components';

interface MangaGalleryViewProps {
  user: User | null;
  isAdmin: boolean;
  seriesList: SeriesEntry[];
  readerLanguage: string;
  studyLanguage: string;
  studyLevel: StudyPlan['level'];
  libraryLayout: AppAppearance['libraryLayout'];
  profileId: string;
  activeSeriesSlug: string;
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
  readerLanguage,
  studyLanguage,
  studyLevel,
  libraryLayout,
  profileId,
  activeSeriesSlug,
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
}) => {
  const filter = useComicFilter(seriesList, readerLanguage, activeSeriesSlug, profileId, studyLanguage);
  const { found } = filter;
  const pageKey = JSON.stringify([filter.words, filter.languages, filter.tags, filter.collection]);
  const [detailsSlug, setDetailsSlug] = useState<string | null>(null);
  const [guideSlug, setGuideSlug] = useState<string | null>(null);
  const detailed = seriesList.find((s) => s.series_slug === detailsSlug) ?? null;
  const guided = seriesList.find((s) => s.series_slug === guideSlug && s.is_gallery) ?? null;

  const editions = useLibraryEditions(seriesList);
  const { mine: owned, shared } = partitionProfileComics(found, profileId);
  const mine = owned.filter((comic) => !editions.archived.has(comic.series_slug));
  const { groups, grouped } = useLibrarySeries(mine, progressBySeries);
  const free = readersLanguageFirst(found.filter((s) => s.is_gallery), readerLanguage);
  const current = filter.active ? undefined : found.find((s) => s.series_slug === activeSeriesSlug && !editions.archived.has(s.series_slug));
  const others = mine.filter((s) => s !== current && !grouped.has(s.series_slug));

  const chapterCount = (s: SeriesEntry) =>
    Math.max(s.chapter_count || 0, scrapeJobs[s.series_slug]?.discoveredCount || 0);

  const status = (s: SeriesEntry): string => {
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
        className={`block overflow-hidden shrink-0 ${className}`}
        style={{ backgroundColor: 'var(--reader-panel-bg)' }}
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

  const moreButton = (s: SeriesEntry) => (
    <IconButton variant="unstyled"
      type="button"
      data-testid={`comic-more-${s.series_slug}`}
      aria-label={t('More about {englishTitle}', { englishTitle: comicName(s.english_title) })}
      aria-haspopup="dialog"
      onClick={() => setDetailsSlug(s.series_slug)}
      className="min-h-[48px] min-w-[48px] rounded-xl flex items-center justify-center shrink-0"
      style={{ color: 'var(--reader-text)' }}
    >
      <MoreHorizontal className="w-6 h-6" aria-hidden="true" />
    </IconButton>
  );

  const openComic = (comic: SeriesEntry) => {
    if (comic.is_gallery) setGuideSlug(comic.series_slug);
    else onSelectSeries(comic.series_slug);
  };

  const availableComics = useMemo(() => {
    const { mine, shared } = partitionProfileComics(seriesList, profileId);
    const visible = new Set([...mine, ...shared]);
    return seriesList.filter((comic) => !editions.archived.has(comic.series_slug) && (comic.is_gallery || visible.has(comic)));
  }, [editions.archived, profileId, seriesList]);

  const showList = libraryLayout === 'list';
  const grid = (list: SeriesEntry[]) => (
    <ul data-layout={showList ? 'list' : 'grid'} className={`grid gap-[var(--ui-card-gap)] ${showList ? 'grid-cols-1' : 'grid-cols-[repeat(auto-fill,minmax(min(100%,var(--ui-gallery-column)),1fr))] sm:grid-cols-[repeat(auto-fill,minmax(min(100%,var(--ui-gallery-wide-column)),1fr))]'}`}>
      {list.map((s) => (
        <li
          key={s.series_slug}
          data-testid={`gallery-card-${s.series_slug}`}
          className={`rounded-2xl border overflow-hidden flex ${showList ? 'flex-wrap items-center' : 'flex-col'}`}
          style={{ borderColor: 'var(--reader-border)', backgroundColor: 'var(--reader-surface)' }}
        >
          <Button variant="unstyled" type="button" aria-haspopup={s.is_gallery ? 'dialog' : undefined} onClick={() => openComic(s)} className={`flex-1 min-w-0 flex text-start ${showList ? 'items-center p-[var(--ui-card-padding)]' : 'flex-col'}`}>
            {cover(s, showList ? 'w-[var(--ui-cover-width)] h-[var(--ui-cover-height)] shrink-0' : 'w-full aspect-[4/5]')}
            <span className="block w-full min-w-0">
            <span className="block px-[var(--ui-card-padding)] pt-[var(--ui-card-padding)] text-base font-bold leading-snug line-clamp-3 break-words">
              {comicName(s.english_title)}
            </span>
            {(s.original_author || s.source_publisher) && (
              <span className="block px-3 pt-1 text-sm line-clamp-2" style={{ color: 'var(--reader-text-muted)' }}>
                {s.original_author || s.source_publisher}
              </span>
            )}
            {cleanLanguage(s.language) && (
              <span className="block px-3 pt-1 text-sm break-words" style={{ color: 'var(--reader-text-muted)' }}>
                {languageLabel(s.language!)}
              </span>
            )}
            </span>
          </Button>
          <div className={`ps-3 pe-1 pb-1 flex items-center gap-1 ${showList ? 'shrink-0' : 'justify-between'}`}>
            <Status as="span" className="min-w-0 text-sm tabular-nums break-words" style={{ color: 'var(--reader-text-muted)' }}>
              {status(s)}
            </Status>
            {moreButton(s)}
          </div>
        </li>
      ))}
    </ul>
  );

  const loadMore = (label: string, loading: boolean, onClick: () => void, testId: string) => (
    <Button
      type="button"
      disabled={loading}
      onClick={onClick}
      data-testid={testId}
      className="w-full sm:w-auto"
    >
      {loading ? t('Loading...') : label}
    </Button>
  );

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-5 sm:py-8 space-y-6">
      <h1 className="text-2xl sm:text-3xl font-bold ltr:tracking-tight">{t('My comics')}</h1>

      <div className={current ? 'grid gap-6 lg:grid-cols-2' : undefined}>
      {current && (
        <section
          aria-label={t('Continue reading')}
          data-testid="continue-reading"
          className="rounded-2xl border-2 p-3 sm:p-4 flex items-stretch gap-4"
          style={{ borderColor: 'var(--reader-accent)', backgroundColor: 'var(--reader-surface)' }}
        >
          {cover(current, 'w-24 sm:w-36 aspect-[4/5] rounded-xl self-start')}
          <div className="min-w-0 flex-1 flex flex-col justify-between gap-3">
            <div className="flex items-start justify-between gap-1">
              <div className="min-w-0">
                <h2 className="text-xl sm:text-2xl font-bold leading-snug line-clamp-3 break-words">{comicName(current.english_title)}</h2>
                <p className="text-base tabular-nums" style={{ color: 'var(--reader-text-muted)' }}>
                  {scrapeJobs[current.series_slug]?.status === 'running' ? status(current) : activePlace ?? status(current)}
                </p>
              </div>
              {moreButton(current)}
            </div>
            <Button
              type="button"
              data-testid="continue-reading-btn"
              onPress={() => onSelectSeries(current.series_slug)}
              variant="primary" className="w-full sm:w-auto sm:self-start min-h-[52px] px-8 text-lg"
            >
              {activePlace ? t('Continue') : t('Read')}
            </Button>
          </div>
        </section>
      )}

      {!filter.active && <AddComicBar onReadFromLink={onReadFromLink} onOpenUploadModal={onOpenUploadModal} />}
      </div>

      <ComicFilter filter={filter} extraFilters={<LibraryDiscovery
        library={availableComics}
        profileId={profileId}
        progress={progressBySeries}
        savedItems={savedItems}
        preferredLanguages={filter.discoveryLanguages}
        studyLevel={studyLevel}
        readerLanguage={readerLanguage}
        onSelect={openComic}
      />} />
      {!filter.freeOnly && (
        <>
          <IdentifyLibraryButton comics={mine} onSave={onEditSeries} />
          <LibrarySeries groups={groups} onOpen={onSelectSeries} render={grid} />
          <LibraryEditionHistory groups={editions.groups} compatible={mine.filter((comic) => comic.can_restore_pages)}
            onOpen={onSelectSeries} onSetPreferredEdition={onSetPreferredEdition} onRestoreEarlierPages={onRestoreEarlierPages} />

          {onRetag && <RetagLibraryButton update={onRetag} />}

          {(others.length > 0 || hasMoreCloudSeries) && (
            <section aria-labelledby="my-comics-heading" className="space-y-3">
              <h2 id="my-comics-heading" className="text-lg font-bold">
                {filter.active ? t('Found in my comics') : current ? t('My other comics') : t('All my comics')}
              </h2>
              <ComicsPage key={`library:${pageKey}`} comics={others}>{grid}</ComicsPage>
              {hasMoreCloudSeries &&
                loadMore(t('Show more of my comics'), loadingMoreCloudSeries, onLoadMoreCloudSeries, 'gallery-load-more-btn')}
            </section>
          )}

          {(shared.some((s) => s !== current) || hasMoreCommunitySeries) && (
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

      {filter.freeOnly && <FreeComics key={`free:${pageKey}`} comics={free}>{grid}</FreeComics>}

      <p data-testid="gallery-legal-notice" className="text-sm leading-relaxed" style={{ color: 'var(--reader-text-muted)' }}>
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
        <GalleryReadingGuide key={guided.series_slug} comic={guided} readerLanguage={readerLanguage}
          onClose={() => setGuideSlug(null)}
          onRead={() => { setGuideSlug(null); onSelectSeries(guided.series_slug); }} />
      )}
    </div>
  );
};
