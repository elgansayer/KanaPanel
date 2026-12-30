import React, { useMemo, useRef, useState } from 'react';
import { Plus, Search, X } from 'lucide-react';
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
  const [preference, setPreference] = useState(() => {
    const stored = readScopedStorage(window.localStorage, COMIC_LANGUAGE_STORAGE_KEY, profileId);
    if (!stored) return null;
    // Previous releases stored a single language code under the same key.
    if (!stored.startsWith('[')) return [stored];
    try {
      const saved: unknown = JSON.parse(stored);
      return Array.isArray(saved) ? saved.filter((code): code is string => typeof code === 'string' && Boolean(code)) : null;
    } catch {
      return null;
    }
  });
  const [showAll, setShowAll] = useState(false);
  const reading = series.find((comic) => comic.series_slug === activeSeriesSlug);
  const defaultLanguage = (reading && seriesLanguage(reading)) || readerLanguage;
  const languages = useMemo(
    () => showAll ? [] : preference?.length ? preference : [defaultLanguage],
    [showAll, preference, defaultLanguage],
  );
  const setLanguages = (codes: string[]) => {
    setShowAll(codes.length === 0);
    if (codes.length) {
      setPreference(codes);
      writeScopedStorage(window.localStorage, COMIC_LANGUAGE_STORAGE_KEY, profileId, JSON.stringify(codes));
    }
  };
  const found = useMemo(() => findComics(series, languages, words), [series, languages, words]);
  const available = useMemo(
    () => comicLanguages(series, defaultLanguage).filter((code) => !languages.includes(code)),
    [series, defaultLanguage, languages],
  );
  return { words, setWords, languages, setLanguages, available, found, active: Boolean(words.trim()) };
}

export const ComicFilter: React.FC<{ filter: ReturnType<typeof useComicFilter> }> = ({ filter }) => {
  const picker = useRef<HTMLSelectElement>(null);
  const filtered = filter.languages.length > 0 || filter.active;

  return (
    <div role="search" aria-label={t('Find comics')} className="space-y-3">
      <div role="group" aria-label={t('Language')} data-testid="comic-language" className="flex flex-wrap items-center gap-2">
        {filter.languages.map((code) => {
          const name = menuLanguageName(code);
          return (
            <button
              key={code}
              type="button"
              aria-label={t('Remove {language}', { language: name })}
              data-testid={`comic-language-${code}`}
              onClick={() => {
                filter.setLanguages(filter.languages.filter((language) => language !== code));
                picker.current?.focus();
              }}
              className="button rounded-full! min-w-0 max-w-full wrap-anywhere"
            >
              {name}
              <X aria-hidden="true" className="shrink-0" />
            </button>
          );
        })}
        {filter.languages.length === 0 && <span className="text-base font-semibold">{t('All languages')}</span>}
        <div className="relative max-w-full">
          <Plus className="pointer-events-none absolute start-3 top-1/2 size-5 -translate-y-1/2" aria-hidden="true" />
          <select
            ref={picker}
            aria-label={t('Add language')}
            data-testid="comic-language-picker"
            value=""
            onChange={(event) => {
              const code = event.currentTarget.value;
              filter.setLanguages(code === '*' ? [] : [...filter.languages, code]);
            }}
            className="button max-w-full field-sizing-content appearance-none rounded-full! ps-10! pe-4!"
          >
            <option value="" disabled>{t('Add language')}</option>
            {filter.languages.length > 0 && <option value="*">{t('All languages')}</option>}
            {filter.available.map((code) => <option key={code} value={code}>{menuLanguageName(code)}</option>)}
          </select>
        </div>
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
      <p role="status" className={filtered ? 'text-base font-semibold' : 'sr-only'}>
        {!filtered
          ? ''
          : filter.found.length === 0
            ? t('No comics found.')
            : plural(filter.found.length, '{count} comic found.', '{count} comics found.')}
      </p>
    </div>
  );
};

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
