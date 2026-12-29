import React, { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import type { SeriesEntry } from '../types/reader';
import { comicLanguages, findComics, seriesLanguage } from '../utils/gallery';
import { COMIC_LANGUAGE_STORAGE_KEY, readScopedStorage, writeScopedStorage } from '../utils/profileStorage';
import { menuLanguageName } from '../i18n/languageNames';
import { plural, t } from '../i18n/messages';

/** What the reader looks for in the list of comics, on the website and in the phone app. */
export function useComicFilter(
  series: readonly SeriesEntry[],
  readerLanguage: string,
  activeSeriesSlug: string,
  profileId: string,
) {
  const [words, setWords] = useState('');
  const [preferredLanguage, setPreferredLanguage] = useState(() =>
    readScopedStorage(window.localStorage, COMIC_LANGUAGE_STORAGE_KEY, profileId)
  );
  const [showAll, setShowAll] = useState(false);
  const reading = series.find((comic) => comic.series_slug === activeSeriesSlug);
  const initialLanguage = (reading && seriesLanguage(reading)) || readerLanguage;
  const defaultLanguage = preferredLanguage || initialLanguage;
  const language = showAll ? '' : defaultLanguage;
  const setLanguage = (code: string) => {
    setShowAll(!code);
    if (code) {
      setPreferredLanguage(code);
      writeScopedStorage(window.localStorage, COMIC_LANGUAGE_STORAGE_KEY, profileId, code);
    }
  };
  const found = useMemo(() => findComics(series, language, words), [series, language, words]);
  const languages = useMemo(() => {
    const available = comicLanguages(series, initialLanguage);
    return available.includes(defaultLanguage) ? available : [defaultLanguage, ...available];
  }, [series, initialLanguage, defaultLanguage]);
  return { words, setWords, language, setLanguage, languages, found, active: Boolean(words.trim()) };
}

export const ComicFilter: React.FC<{ filter: ReturnType<typeof useComicFilter> }> = ({ filter }) => (
  <div role="search" aria-label={t('Find comics')} className="space-y-3">
    <div role="group" aria-label={t('Language')} data-testid="comic-language" className="flex flex-wrap gap-2">
      {['', ...filter.languages].map((code) => (
        <button
          key={code}
          type="button"
          aria-pressed={filter.language === code}
          data-testid={`comic-language-${code || 'all'}`}
          onClick={() => filter.setLanguage(code)}
          className={`button rounded-full! min-w-0 max-w-full break-words ${filter.language === code ? 'button-main' : ''}`}
        >
          {code ? menuLanguageName(code) : t('All')}
        </button>
      ))}
    </div>
    <div className="relative">
      <Search
        className="w-5 h-5 absolute start-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
        style={{ color: 'var(--reader-text-muted)' }}
        aria-hidden="true"
      />
      <input
        type="search"
        value={filter.words}
        onChange={(e) => filter.setWords(e.target.value)}
        placeholder={t('Search')}
        aria-label={t('Search comics by title, author or publisher')}
        className="w-full min-h-[52px] ps-11 pe-4 rounded-xl border-2 text-base"
        style={{
          backgroundColor: 'var(--reader-surface)',
          borderColor: 'var(--reader-text-muted)',
          color: 'var(--reader-text)',
        }}
      />
    </div>
    {/* Always there, because a screen reader says only what changes in it */}
    <p role="status" className={filter.language || filter.active ? 'text-base font-semibold' : 'sr-only'}>
      {!filter.language && !filter.active
        ? ''
        : filter.found.length === 0
          ? t('No comics found.')
          : plural(filter.found.length, '{count} comic found.', '{count} comics found.')}
    </p>
  </div>
);

/** How many free comics to show before the button for the rest. */
const FIRST_FREE = 6;

interface FreeComicsProps {
  comics: SeriesEntry[];
  /** Shows every comic that was found. */
  all: boolean;
  children: (comics: SeriesEntry[]) => React.ReactNode;
}

/** The comics that come with KanaPanel. */
export const FreeComics: React.FC<FreeComicsProps> = ({ comics, all, children }) => {
  const [open, setOpen] = useState(false);
  if (comics.length === 0) return null;
  const shown = all || open ? comics : comics.slice(0, FIRST_FREE);
  return (
    <section aria-labelledby="free-comics-heading" data-testid="free-comics" className="space-y-3">
      <h2 id="free-comics-heading" className="text-xl font-bold">
        {t('Free comics')}
      </h2>
      {children(shown)}
      {shown.length < comics.length && (
        <button type="button" data-testid="more-free-comics" onClick={() => setOpen(true)} className="button w-full sm:w-auto">
          {t('Show all {count}', { count: comics.length })}
        </button>
      )}
    </section>
  );
};
