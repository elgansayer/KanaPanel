import React, { useEffect, useMemo, useState } from 'react';
import { MoreHorizontal, Plus, Search, Trash2 } from 'lucide-react';
import { ComicDetails } from '../components/ComicDetails';
import { GalleryReadingGuide } from '../components/GalleryReadingGuide';
import { LibraryDiscovery } from '../components/LibraryDiscovery';
import { RetagLibraryButton } from '../components/RetagLibraryButton';
import { ConfirmButton } from '../components/ConfirmButton';
import { ComicFilter, ComicsPage, useComicFilter } from '../components/ComicFilter';
import { LinkComicsNote } from '../components/EmptyLibrary';
import type { LanguageIslandItem, SeriesEntry, SeriesProgressRecord } from '../types/reader';
import { comicName, readersLanguageFirst } from '../utils/gallery';
import { cleanLanguage, JAPANESE, titleLanguage } from '../utils/languages';
import { languageLabel } from '../i18n/languageNames';
import { DEVICE_PREFIX } from './devicePaths';
import { ComicImage } from '../components/ComicImage';
import { LibrarySeries, IdentifyLibraryButton, useLibrarySeries } from '../components/LibrarySeries';
import { LibraryEditionHistory, useLibraryEditions, type SetPreferredEdition } from '../components/LibraryEditionHistory';
import type { EditLibraryComic } from '../components/LibraryIdentification';
import { seriesCover } from '../utils/libraryIdentification';
import { plural, t } from '../i18n/messages';
import { searchDeviceComicText, type DeviceTextSearchMatch } from './comicStore';
import { textDirection } from '../utils/languages';
import { Button, IconButton, TextField } from '../ui/components';

interface StoreLibraryViewProps {
  signedOut: boolean;
  linkComics: boolean;
  seriesList: SeriesEntry[];
  readerLanguage: string;
  profileId: string;
  activeSeriesSlug: string;
  progressBySeries: Record<string, SeriesProgressRecord>;
  savedItems: readonly LanguageIslandItem[];
  onAddComic: () => void;
  onEditSeries: EditLibraryComic;
  onSetPreferredEdition: SetPreferredEdition;
  onRestoreEarlierPages: (slug: string) => Promise<void>;
  onSelectSeries: (slug: string) => void;
  onSelectTextMatch: (seriesSlug: string, chapterId: string, panelId: string) => void;
  onDeleteComic: (slug: string) => Promise<void>;
  onRetag?: () => Promise<void>;
}

export const StoreLibraryView: React.FC<StoreLibraryViewProps> = ({
  signedOut,
  linkComics,
  seriesList,
  readerLanguage,
  profileId,
  activeSeriesSlug,
  progressBySeries,
  savedItems,
  onAddComic,
  onEditSeries,
  onSetPreferredEdition,
  onRestoreEarlierPages,
  onSelectSeries,
  onSelectTextMatch,
  onDeleteComic,
  onRetag,
}) => {
  const [error, setError] = useState<string | null>(null);
  const [textQuery, setTextQuery] = useState('');
  const [textMatches, setTextMatches] = useState<DeviceTextSearchMatch[]>([]);
  const [searchingText, setSearchingText] = useState(false);
  const [detailsSlug, setDetailsSlug] = useState<string | null>(null);
  const [guideSlug, setGuideSlug] = useState<string | null>(null);
  const detailed = seriesList.find((s) => s.series_slug === detailsSlug);
  const guided = seriesList.find((s) => s.series_slug === guideSlug && s.is_gallery);
  const filter = useComicFilter(seriesList, readerLanguage, activeSeriesSlug, profileId);
  const pageKey = JSON.stringify([filter.words, filter.languages, filter.tags, filter.collection]);
  const editions = useLibraryEditions(seriesList);
  const availableComics = useMemo(
    () => seriesList.filter((comic) => !editions.archived.has(comic.series_slug)),
    [seriesList, editions.archived],
  );
  const mine = filter.found.filter((s) => !s.is_gallery && !editions.archived.has(s.series_slug));
  const { groups, grouped } = useLibrarySeries(mine, progressBySeries);
  const ungrouped = mine.filter((comic) => !grouped.has(comic.series_slug));
  const free = readersLanguageFirst(filter.found.filter((s) => s.is_gallery), readerLanguage);

  useEffect(() => {
    const available = new Set(seriesList.map((series) => series.series_slug));
    setTextMatches((matches) => {
      const next = matches.filter((match) => available.has(match.seriesSlug));
      return next.length === matches.length ? matches : next;
    });
  }, [seriesList]);

  const remove = async (slug: string) => {
    setError(null);
    try {
      await onDeleteComic(slug);
    } catch {
      setError(t('The comic could not be deleted. Please try again.'));
    }
  };

  const searchText = async (event: React.FormEvent) => {
    event.preventDefault();
    const query = textQuery.trim();
    if (!query) {
      setTextMatches([]);
      return;
    }
    setSearchingText(true);
    try {
      setTextMatches(await searchDeviceComicText(profileId, query));
    } catch {
      setError(t('Saved comic text could not be searched.'));
      setTextMatches([]);
    } finally {
      setSearchingText(false);
    }
  };

  const openComic = (comic: SeriesEntry) => {
    if (comic.is_gallery) setGuideSlug(comic.series_slug);
    else onSelectSeries(comic.series_slug);
  };
  const list = (comics: SeriesEntry[]) => (
    <ul className="divide-y divide-[var(--reader-border)] rounded-xl border border-[var(--reader-border)] bg-[var(--reader-surface)]">
      {comics.map((series) => {
        const onDevice = series.manifest_url.startsWith(DEVICE_PREFIX);
        const place = progressBySeries[series.series_slug];
        const language = cleanLanguage(series.language);
        const current = series.series_slug === activeSeriesSlug;
        return (
          <li
            key={series.series_slug}
            data-testid={`comic-${series.series_slug}`}
            className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-1 p-2 first:rounded-t-xl last:rounded-b-xl"
            style={current ? { boxShadow: 'inset 0 0 0 2px var(--reader-accent)' } : undefined}
          >
            <Button variant="unstyled"
              type="button"
              aria-haspopup={series.is_gallery ? 'dialog' : undefined}
              aria-current={current || undefined}
              onClick={() => openComic(series)}
              className="menu-row flex min-w-0 items-center gap-3 self-stretch rounded-lg p-1 text-start"
            >
              {seriesCover(series) && (
                <ComicImage
                  src={seriesCover(series)}
                  alt=""
                  loading="lazy"
                  referrerPolicy="no-referrer"
                  className="h-20 w-14 shrink-0 rounded-md object-contain sm:h-24 sm:w-16"
                />
              )}
              <span className="min-w-0">
                <span className="block text-lg font-bold break-words">{comicName(series.english_title)}</span>
                {series.series_title !== comicName(series.english_title) && (
                  <span lang={titleLanguage(series.series_title, series.language ?? JAPANESE)} className="block text-base break-words">
                    <bdi>{series.series_title}</bdi>
                  </span>
                )}
                <span className="mt-1 block text-sm wrap-anywhere" style={{ color: 'var(--reader-text-muted)' }}>
                  {[
                    language && languageLabel(language),
                    series.original_author,
                    onDevice && plural(series.chapter_count, '{count} chapter', '{count} chapters'),
                    !series.is_gallery && (onDevice ? t('On this device') : t('In your account')),
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
                {place?.lastChapterId && (
                  <span className="block mt-1 font-bold break-words tabular-nums">
                    {t('Continue reading')}
                    {place.panelNumber && <> · {t('Panel {panelNumber}', { panelNumber: place.panelNumber })}</>}
                  </span>
                )}
              </span>
            </Button>

            <IconButton
              type="button"
              variant="unstyled"
              aria-label={t('More about {englishTitle}', { englishTitle: comicName(series.english_title) })}
              data-testid={`comic-more-${series.series_slug}`}
              aria-haspopup="dialog"
              className="menu-row grid place-items-center rounded-lg"
              onClick={() => setDetailsSlug(series.series_slug)}
            >
              <MoreHorizontal className="size-6" aria-hidden="true" />
            </IconButton>
            {onDevice && (
              <div className="col-span-2 mt-2 flex justify-end">
                <ConfirmButton
                  icon={Trash2}
                  label={t('Delete')}
                  name={t('Delete {englishTitle}', { englishTitle: series.english_title })}
                  question={t('Delete this comic from this device?')}
                  yes={t('Delete')}
                  testId={`delete-comic-${series.series_slug}`}
                  onConfirm={() => void remove(series.series_slug)}
                />
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );

  const savedTextSearch = (
    <details className="min-w-0" data-testid="local-comic-text-search">
      <summary className="min-h-12 py-3 font-bold underline underline-offset-4 cursor-pointer wrap-anywhere">
        {t('Search text in saved comics')}
      </summary>
      <div className="space-y-3 pb-3">
        <p className="text-sm" style={{ color: 'var(--reader-text-muted)' }}>{t('Search stays on this device and includes original text, translations and reader corrections.')}</p>
        <form onSubmit={(event) => void searchText(event)} className="flex flex-wrap gap-2">
          <label className="sr-only" htmlFor="saved-comic-text-query">{t('Search saved comic text')}</label>
          <TextField id="saved-comic-text-query" type="search" value={textQuery} onChange={(event) => setTextQuery(event.target.value)} className="min-w-0 flex-1 min-h-12 rounded-xl border px-3" style={{ backgroundColor: 'var(--reader-bg)', borderColor: 'var(--reader-border)', color: 'var(--reader-text)' }} />
          <Button type="submit" disabled={searchingText || !textQuery.trim()} className="min-h-12" aria-label={searchingText ? t('Searching saved comics') : t('Search saved comic text')}>
            <Search aria-hidden="true" />{searchingText ? t('Searching…') : t('Search')}
          </Button>
        </form>
        {textMatches.length > 0 ? (
          <ol className="space-y-2" aria-label={t('Matching comic lines')}>
            {textMatches.map((match, index) => (
              <li key={`${match.seriesSlug}-${match.chapterId}-${match.panelId}-${index}`}>
                <Button variant="unstyled" type="button" onClick={() => onSelectTextMatch(match.seriesSlug, match.chapterId, match.panelId)} className="w-full rounded-xl border p-3 text-start space-y-1" style={{ borderColor: 'var(--reader-border)', color: 'var(--reader-text)' }}>
                  <span className="block text-sm font-semibold">{match.seriesTitle} · {match.chapterTitle} · {t('Page {pageNumber}', { pageNumber: match.panelNumber })}</span>
                  <span lang={match.language} dir={textDirection(match.language)} className="block break-words">{match.text}</span>
                </Button>
              </li>
            ))}
          </ol>
        ) : textQuery && !searchingText ? <p role="status">{t('No matching text in saved comics.')}</p> : null}
      </div>
    </details>
  );

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 py-4 sm:py-6 space-y-4">
      <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <h1 className="min-w-0 wrap-anywhere text-2xl sm:text-3xl font-bold">{t('My comics')}</h1>
        <Button variant="unstyled"
          type="button"
          onClick={onAddComic}
          className="inline-flex min-h-12 min-w-0 max-w-full items-center gap-2 rounded-xl px-4 py-2 text-start font-bold"
          style={{ backgroundColor: 'var(--reader-accent)', color: 'var(--reader-accent-fg)' }}
        >
          <Plus className="w-6 h-6 shrink-0" aria-hidden="true" />
          <span className="wrap-anywhere">{t('Add a comic')}</span>
        </Button>
      </header>

      {error && (
        <p role="alert" className="text-base font-bold">
          {t(error)}
        </p>
      )}

      <ComicFilter filter={filter} collapseOnDesktop extraFilters={<>
        {savedTextSearch}
        <LibraryDiscovery
          library={availableComics}
          profileId={profileId}
          progress={progressBySeries}
          savedItems={savedItems}
          preferredLanguages={filter.languages}
          readerLanguage={readerLanguage}
          onSelect={openComic}
        />
      </>} />
      {!filter.freeOnly && <>
        {onRetag && <RetagLibraryButton update={onRetag} />}
        <IdentifyLibraryButton comics={mine} onSave={onEditSeries} />
        <LibrarySeries groups={groups} onOpen={onSelectSeries} render={list} />
        <LibraryEditionHistory groups={editions.groups} compatible={mine.filter((comic) => comic.can_restore_pages)}
          onOpen={onSelectSeries} onSetPreferredEdition={onSetPreferredEdition} onRestoreEarlierPages={onRestoreEarlierPages} />
      </>}

      {!filter.active && mine.length === 0 && (
        <p className="text-lg leading-relaxed">
          {t('No comics yet.')} {signedOut && t('Comics in your account? Sign in at the top.')}
        </p>
      )}

      {linkComics && <LinkComicsNote />}

      <ComicsPage key={`${filter.freeOnly}:${pageKey}`} comics={filter.freeOnly ? free : ungrouped} free={filter.freeOnly}>
        {list}
      </ComicsPage>
      {guided && (
        <GalleryReadingGuide key={guided.series_slug} comic={guided} readerLanguage={readerLanguage}
          onClose={() => setGuideSlug(null)}
          onRead={() => { setGuideSlug(null); onSelectSeries(guided.series_slug); }} />
      )}
      {detailed && (
        <ComicDetails
          series={detailed}
          seriesList={seriesList}
          profileId={profileId}
          findingChapters={false}
          onEditSeries={onEditSeries}
          onClose={() => setDetailsSlug(null)}
          onSelectSeries={openComic}
        />
      )}
    </div>
  );
};
