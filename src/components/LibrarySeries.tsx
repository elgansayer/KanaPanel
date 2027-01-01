import { useMemo, useState, type ReactNode } from 'react';
import { plural, t } from '../i18n/messages';
import type { SeriesEntry, SeriesProgressRecord } from '../types/reader';
import { groupComicSeries } from '../utils/identificationLibrary';
import { librarySeriesItem, seriesCover } from '../utils/libraryIdentification';
import { ComicImage } from './ComicImage';
import { ComicsPage } from './ComicFilter';
import { IdentifyLibrarySelection, type EditLibraryComic } from './LibraryIdentification';

export function useLibrarySeries(comics: readonly SeriesEntry[], progress: Record<string, SeriesProgressRecord>) {
  return useMemo(() => {
    const groups = groupComicSeries(comics.filter((comic) => !comic.collection && !comic.is_community)
      .map((comic) => librarySeriesItem(comic, progress[comic.series_slug])))
      .filter((group) => group.entries.length > 1 && group.entries.some((entry) => entry.metadata.series));
    const grouped = new Set(groups.flatMap((group) => group.entries.map((entry) => entry.id)));
    return { groups, grouped };
  }, [comics, progress]);
}

type Group = ReturnType<typeof useLibrarySeries>['groups'][number];

function SeriesShelf({ group, onOpen, render }: {
  group: Group;
  onOpen: (slug: string) => void;
  render: (comics: SeriesEntry[]) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const cover = group.entries.map(({ series }) => seriesCover(series)).find(Boolean);
  return <details onToggle={(event) => setOpen(event.currentTarget.open)} className="rounded-2xl border p-3 space-y-3" style={{ borderColor: 'var(--reader-border)' }}>
    <summary className="cursor-pointer min-h-12 p-2">
      <span className="inline-flex max-w-[calc(100%-2.5rem)] align-middle items-center flex-wrap gap-3">
        {cover && <ComicImage src={cover} alt="" loading="lazy" referrerPolicy="no-referrer" className="w-14 h-20 rounded-lg object-contain" />}
        <span className="min-w-0">
          <bdi className="block text-lg font-bold wrap-anywhere">{group.title}</bdi>
          <span>{plural(group.entries.length, '{count} comic', '{count} comics')}</span>
        </span>
      </span>
    </summary>
    {open && <>
      {group.description && <p dir="auto" className="whitespace-pre-line wrap-anywhere">{group.description}</p>}
      {group.nextUnread && <button type="button" className="button button-main" onClick={() => onOpen(group.nextUnread!.id)}>
        {t('Read next')} <bdi>{group.nextUnread.series.english_title}</bdi>
      </button>}
      <ComicsPage comics={group.entries.map((entry) => entry.series)}>{render}</ComicsPage>
    </>}
  </details>;
}

export function LibrarySeries({ groups, onOpen, render }: {
  groups: Group[];
  onOpen: (slug: string) => void;
  render: (comics: SeriesEntry[]) => ReactNode;
}) {
  const [limit, setLimit] = useState(12);
  if (!groups.length) return null;
  return <section className="space-y-3" aria-label={t('Comic series')} data-testid="library-series">
    <h2 className="text-lg font-bold">{t('Comic series')}</h2>
    {groups.slice(0, limit).map((group) => <SeriesShelf group={group} key={group.id} onOpen={onOpen} render={render} />)}
    {groups.length > limit && <button type="button" className="button" onClick={() => setLimit(limit + 12)}>{t('Show more series')}</button>}
  </section>;
}

export function IdentifyLibraryButton({ comics, onSave }: { comics: readonly SeriesEntry[]; onSave: EditLibraryComic }) {
  const [selection, setSelection] = useState<SeriesEntry[]>();
  const editable = comics.filter((comic) => !comic.is_gallery && !comic.is_community && comic.source_type !== 'bundled');
  if (editable.length < 2 && !selection) return null;
  return <>
    <button type="button" className="button" data-testid="identify-selection-btn" onClick={() => setSelection(editable)}>
      {t('Find information for several comics')}
    </button>
    {selection && <IdentifyLibrarySelection comics={selection} onSave={onSave} onClose={() => setSelection(undefined)} />}
  </>;
}
