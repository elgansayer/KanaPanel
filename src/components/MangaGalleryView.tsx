import React, { useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import { BookOpen, MoreHorizontal } from 'lucide-react';
import type {
  ScrapeJobStatus,
  SeriesEntry,
  SeriesProgressRecord,
} from '../types/reader';
import { ALLOWED_GIGAVIEWER_HOSTS } from '../utils/readerState';
import { sanitizeAttributionUrl } from '../utils/pdfUploadHelper';
import { canDeleteCommunitySeries } from '../utils/moderationHelper';
import { comicName, partitionProfileComics, readersLanguageFirst } from '../utils/gallery';
import { readingGuide, type GallerySampleChapter } from '../utils/readingGuide';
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
import { ComicFilter, ComicsPage, FreeComics, useComicFilter } from './ComicFilter';
import { pictureText, plural, t } from '../i18n/messages';
import { rich } from '../i18n/rich';

interface MangaGalleryViewProps {
  user: User | null;
  isAdmin: boolean;
  seriesList: SeriesEntry[];
  readerLanguage: string;
  profileId: string;
  activeSeriesSlug: string;
  /** Where reading stopped in the active comic, such as "Chapter 1 · Panel 7". */
  activePlace: string | null;
  progressBySeries: Record<string, SeriesProgressRecord>;
  scrapeJobs: Record<string, ScrapeJobStatus>;
  onEditSeries: EditLibraryComic;
  onSetPreferredEdition: SetPreferredEdition;
  onRestoreEarlierPages: (slug: string) => Promise<void>;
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
  profileId,
  activeSeriesSlug,
  activePlace,
  progressBySeries,
  scrapeJobs,
  onEditSeries,
  onSetPreferredEdition,
  onRestoreEarlierPages,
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
  const filter = useComicFilter(seriesList, readerLanguage, activeSeriesSlug, profileId);
  const { found } = filter;
  const pageKey = JSON.stringify([filter.words, filter.languages, filter.tags, filter.collection]);
  const [detailsSlug, setDetailsSlug] = useState<string | null>(null);
  const [guideSlug, setGuideSlug] = useState<string | null>(null);
  const [sampleChapter, setSampleChapter] = useState<GallerySampleChapter | null>(null);
  const [sampleFailed, setSampleFailed] = useState(false);
  const [retagging, setRetagging] = useState(false);
  const [retagStatus, setRetagStatus] = useState('');
  const detailed = seriesList.find((s) => s.series_slug === detailsSlug) ?? null;
  const guided = seriesList.find((s) => s.series_slug === guideSlug && s.is_gallery) ?? null;
  const sampleGuide = readingGuide(sampleChapter, readerLanguage);

  useEffect(() => {
    if (!guided) {
      setSampleChapter(null);
      setSampleFailed(false);
      return;
    }
    let current = true;
    setSampleChapter(null);
    setSampleFailed(false);
    const chapterUrl = guided.manifest_url.replace(/manifest\.json(?:\?.*)?$/, 'chapter.json');
    void fetch(chapterUrl)
      .then((response) => {
        if (!response.ok) throw new Error();
        return response.json() as Promise<GallerySampleChapter>;
      })
      .then((chapter) => {
        if (current) setSampleChapter(chapter);
      })
      .catch(() => {
        if (current) setSampleFailed(true);
      });
    return () => { current = false; };
  }, [guided]);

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
    <button
      type="button"
      data-testid={`comic-more-${s.series_slug}`}
      aria-label={t('More about {englishTitle}', { englishTitle: comicName(s.english_title) })}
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
          <button type="button" onClick={() => s.is_gallery ? setGuideSlug(s.series_slug) : onSelectSeries(s.series_slug)} className="flex-1 w-full flex flex-col text-start">
            {cover(s, 'w-full aspect-[4/5]')}
            <span className="block px-3 pt-3 text-base font-bold leading-snug line-clamp-3 break-words">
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
          </button>
          <div className="ps-3 pe-1 pb-1 flex items-center justify-between gap-1">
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
      className="button w-full sm:w-auto"
    >
      {loading ? t('Loading...') : label}
    </button>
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
            <button
              type="button"
              data-testid="continue-reading-btn"
              onClick={() => onSelectSeries(current.series_slug)}
              className="button button-main w-full sm:w-auto sm:self-start min-h-[52px] px-8 text-lg"
            >
              {activePlace ? t('Continue') : t('Read')}
            </button>
          </div>
        </section>
      )}

      {!filter.active && <AddComicBar onReadFromLink={onReadFromLink} onOpenUploadModal={onOpenUploadModal} />}
      </div>

      <ComicFilter filter={filter} />
      <IdentifyLibraryButton comics={mine} onSave={onEditSeries} />
      <LibrarySeries groups={groups} onOpen={onSelectSeries} render={grid} />
      <LibraryEditionHistory groups={editions.groups} compatible={mine.filter((comic) => comic.can_restore_pages)}
        onOpen={onSelectSeries} onSetPreferredEdition={onSetPreferredEdition} onRestoreEarlierPages={onRestoreEarlierPages} />

      {onRetag && seriesList.length > 0 && <div className="space-y-1">
        <button type="button" className="button" data-testid="retag-library" disabled={retagging} aria-busy={retagging}
          onClick={() => {
            if (retagging) return;
            setRetagging(true);
            setRetagStatus(t('Updating tags...'));
            void onRetag().then(() => setRetagStatus(t('Tags updated')))
              .catch(() => setRetagStatus(t('The tags could not be updated. Please try again.')))
              .finally(() => setRetagging(false));
          }}>
          {retagging ? t('Updating tags...') : t('Update tags in my library')}
        </button>
        <p role="status" className="text-sm" aria-live="polite">{retagStatus}</p>
      </div>}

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

      <FreeComics key={`free:${pageKey}`} comics={free.filter((s) => s !== current)} all={filter.active}>
        {grid}
      </FreeComics>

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

      <p data-testid="gallery-legal-notice" className="text-sm leading-relaxed" style={{ color: 'var(--reader-text-muted)' }}>
        {rich('Comics belong to their authors and publishers. Open <strong>More</strong> (…) on a comic for its author and a link to the original page.', {
          strong: (inner) => <strong>{inner}</strong>,
        })}
      </p>

      {detailed && (
        <ComicDetails
          series={detailed}
          seriesList={seriesList}
          profileId={profileId}
          onEditSeries={onEditSeries}
          findingChapters={scrapeJobs[detailed.series_slug]?.status === 'running'}
          onClose={() => setDetailsSlug(null)}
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
        <Sheet
          label={t('Reading guide for {title}', { title: comicName(guided.english_title) })}
          testId={`gallery-guide-${guided.series_slug}`}
          onClose={() => setGuideSlug(null)}
        >
          <div className="p-4 sm:p-6 space-y-4 overflow-y-auto">
            <p className="text-sm font-semibold" style={{ color: 'var(--reader-text-muted)' }}>{t('Reading guide')}</p>
            <h2 className="pe-14 text-2xl font-bold leading-snug">{comicName(guided.english_title)}</h2>
            <p className="text-base" style={{ color: 'var(--reader-text-muted)' }}>{languageLabel(guided.language ?? '')}</p>
            {sampleGuide ? (() => {
              const { panel, speakerId, sourceText, translation, translationLanguage, hasAid, panelCount, minutes } = sampleGuide;
              return (
                <>
                  <figure className="overflow-hidden rounded-xl border" style={{ borderColor: 'var(--reader-border)' }}>
                    <img src={panel.image_url} alt={pictureText(panel.alt)} className="block w-full max-h-[55vh] object-contain" />
                    {sourceText && (
                      <figcaption className="space-y-1 p-4 text-lg leading-relaxed">
                        {speakerId && <span className="block text-sm font-semibold" style={{ color: 'var(--reader-text-muted)' }}>{t(speakerId)}</span>}
                        <bdi dir="auto" lang={guided.language} className="block">{sourceText}</bdi>
                        {translation && guided.language !== readerLanguage && <bdi dir="auto" className="block text-base" lang={translationLanguage}>{translation}</bdi>}
                      </figcaption>
                    )}
                  </figure>
                  <div className="space-y-2 text-base leading-relaxed">
                    <h3 className="text-lg font-bold">{t('A gentle first read')}</h3>
                    <p>{t('Editorial estimate: beginner friendly. The sample uses a short everyday line, “{sample}”, and the chapter has {panels}.', { sample: sourceText, panels: plural(panelCount, '{count} panel', '{count} panels') })}</p>
                    <ul className="list-disc ps-6">
                      <li>{t('One short chapter, about {time}', { time: plural(minutes, '{count} minute', '{count} minutes') })}</li>
                      <li>{hasAid ? t('Reading aids are available in the chapter') : t('Read the dialogue alongside the panel descriptions')}</li>
                    </ul>
                  </div>
                </>
              );
            })() : (
              <p role={sampleFailed ? 'alert' : 'status'} className="text-base leading-relaxed">
                {sampleFailed ? t('This sample is unavailable right now.') : t('Loading the first panel...')}
              </p>
            )}
            <button
              type="button"
              data-testid="gallery-guide-read"
              onClick={() => {
                const slug = guided.series_slug;
                setGuideSlug(null);
                onSelectSeries(slug);
              }}
              className="button button-main min-h-[52px] w-full text-lg"
            >
              {t('Read this comic')}
            </button>
          </div>
        </Sheet>
      )}
    </div>
  );
};
