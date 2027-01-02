import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Library, Plus, Search, Tag, X } from 'lucide-react';
import type { SeriesEntry } from '../types/reader';
import { comicLanguages, findComics, seriesLanguage } from '../utils/gallery';
import { COMIC_LANGUAGE_STORAGE_KEY, readScopedStorage, writeScopedStorage } from '../utils/profileStorage';
import { makeSmartCollection, readSmartCollections, writeSmartCollections, type SmartCollection } from '../utils/smartCollections';
import { COMIC_READING_LEVELS, COMIC_TAGS, collectionKey, collectionName, comicTags, filterByTopics, tagLabel } from '../utils/comicTags';
import { menuLanguageName } from '../i18n/languageNames';
import { plural, t } from '../i18n/messages';
import { Button, IconButton, Select, Status, TextField } from '../ui/components';
import { Sheet } from './Sheet';

const advancedFilterTags = {
  difficulty: COMIC_READING_LEVELS,
  direction: ['reading-ltr', 'reading-rtl', 'reading-down', 'reading-vertical'],
  accessibility: ['large-text', 'short-conversation', 'light-text', 'moderate-text', 'dialogue-heavy', 'furigana', 'translations', 'romanisation'],
  vocabulary: ['everyday-vocabulary', 'food-vocabulary', 'transport-vocabulary'],
  format: ['manga', 'webtoon', 'comic-strip'],
};

/** What the reader looks for in the list of comics, on the website and in the phone app. */
export function useComicFilter(
  series: readonly SeriesEntry[],
  readerLanguage: string,
  activeSeriesSlug: string,
  profileId: string,
  studyLanguage: string,
  /** The Library shows KanaPanel's free comics already, so it does not need the free-comics toggle. */
  withFreeToggle = true,
) {
  const [words, setWords] = useState('');
  const [freeOnly, setFreeOnly] = useState(false);
  // The Library shows KanaPanel's free comics together with the community's, without a separate choice.
  const sourceSeries = useMemo(
    () => withFreeToggle ? series.filter((comic) => Boolean(comic.is_gallery) === freeOnly) : series,
    [series, freeOnly, withFreeToggle],
  );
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
  // The Library holds KanaPanel's free comics, which follow the language the reader is studying.
  const defaultLanguage = (!withFreeToggle && studyLanguage) || readerLanguage;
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
  const [tags, setTags] = useState<string[]>([]);
  const [smartCollections, setSmartCollections] = useState<SmartCollection[]>([]);
  const [smartCollectionsProfile, setSmartCollectionsProfile] = useState('');
  const profileSmartCollections = smartCollectionsProfile === profileId ? smartCollections : [];
  const [smartCollectionId, setSmartCollectionId] = useState('');
  const [selectedCollection, setCollection] = useState('');
  const previousProfile = useRef(profileId);
  const updateTags = (next: string[]) => { setTags(next); setSmartCollectionId(''); };
  const updateLanguages = (next: string[]) => { setLanguages(next); setSmartCollectionId(''); };
  const updateWords = (next: string) => { setWords(next); setSmartCollectionId(''); };
  const updateCollection = (next: string) => { setCollection(next); setSmartCollectionId(''); };
  useEffect(() => {
    setSmartCollections(readSmartCollections(window.localStorage, profileId));
    setSmartCollectionsProfile(profileId);
    if (previousProfile.current === profileId) return;
    previousProfile.current = profileId;
    setFreeOnly(false);
    setSmartCollectionId('');
    setTags([]);
    setCollection('');
    const stored = readScopedStorage(window.localStorage, COMIC_LANGUAGE_STORAGE_KEY, profileId);
    let saved: string[] | null = null;
    if (stored) {
      if (!stored.startsWith('[')) saved = [stored];
      else {
        try {
          const parsed: unknown = JSON.parse(stored);
          saved = Array.isArray(parsed) ? parsed.filter((code): code is string => typeof code === 'string' && Boolean(code)) : null;
        } catch { saved = null; }
      }
    }
    setPreference(saved);
    setShowAll(!saved?.length);
  }, [profileId]);
  const saveSmartCollection = (name: string) => {
    const item = makeSmartCollection(name, tags, languages);
    if (!item) return;
    const next = [...profileSmartCollections, item];
    setSmartCollections(next);
    writeSmartCollections(window.localStorage, profileId, next);
    setWords('');
    setCollection('');
    setSmartCollectionId(item.id);
  };
  const selectSmartCollection = (id: string) => {
    setSmartCollectionId(id);
    const item = profileSmartCollections.find((entry) => entry.id === id);
    if (item) { setTags(item.tags); setLanguages(item.languages); setWords(''); setCollection(''); }
    else { setTags([]); setLanguages([]); }
  };
  const deleteSmartCollection = (id: string) => {
    const next = profileSmartCollections.filter((item) => item.id !== id);
    setSmartCollections(next);
    writeSmartCollections(window.localStorage, profileId, next);
    if (smartCollectionId === id) selectSmartCollection('');
  };
  const collections = new Map<string, string>();
  for (const comic of sourceSeries) {
    const key = collectionKey(comic, profileId);
    if (!key || collections.has(key)) continue;
    const name = collectionName(comic);
    const by = comic.is_community && comic.created_by_uid !== profileId && comic.created_by_name;
    collections.set(key, by ? `${name} · ${by}` : name);
  }
  const collection = collections.has(selectedCollection) ? selectedCollection : '';
  const found = useMemo(
    () => filterByTopics(findComics(sourceSeries, languages, words), tags, collection, profileId),
    [sourceSeries, languages, words, tags, collection, profileId],
  );
  const remaining = new Set(found.flatMap(comicTags));
  const availableTags = [
    ...[...remaining].filter((tag) => !COMIC_TAGS.includes(tag as typeof COMIC_TAGS[number]) && !tags.includes(tag)),
    ...COMIC_TAGS.filter((tag) => remaining.has(tag) && !tags.includes(tag)),
  ];
  const available = useMemo(
    () => comicLanguages(series, defaultLanguage).filter((code) => !languages.includes(code)),
    [series, defaultLanguage, languages],
  );
  return {
    words, setWords: updateWords, languages, setLanguages: updateLanguages, available, found,
    discoveryLanguages: !showAll && !preference?.length && studyLanguage ? [studyLanguage] : languages,
    tags, setTags: updateTags, availableTags, collection, setCollection: updateCollection, collections,
    smartCollections: profileSmartCollections, smartCollectionId, saveSmartCollection, selectSmartCollection, deleteSmartCollection,
    freeOnly, setFreeOnly, withFreeToggle, hasComics: sourceSeries.length > 0,
    active: Boolean(freeOnly || words.trim() || tags.length || collection || smartCollectionId),
  };
}

interface ComicFilterProps {
  filter: ReturnType<typeof useComicFilter>;
  headerActions?: HTMLElement | null;
  extraFilters?: React.ReactNode;
  collapseOnFreeSelection?: boolean;
}

export const ComicFilter: React.FC<ComicFilterProps> = ({
  filter,
  headerActions,
  extraFilters,
  collapseOnFreeSelection = false,
}) => {
  const search = useRef<HTMLInputElement>(null);
  const picker = useRef<HTMLSelectElement>(null);
  const tagPicker = useRef<HTMLSelectElement>(null);
  const collectionPicker = useRef<HTMLSelectElement>(null);
  const [open, setOpen] = useState(false);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [smartCollectionName, setSmartCollectionName] = useState('');

  const close = () => setOpen(false);
  const count = filter.languages.length + filter.tags.length + Number(Boolean(filter.collection)) + Number(filter.freeOnly);
  const hasAnyResettable = Boolean(filter.words.trim() || count > 0);
  const activeBadgeCount =
    (filter.words.trim() ? 1 : 0) +
    filter.tags.length +
    Number(Boolean(filter.collection)) +
    Number(filter.freeOnly) +
    (filter.languages.length > 1 ? filter.languages.length : 0);
  const filtered = filter.active || (filter.hasComics && filter.languages.length > 0);
  const resultText = !filtered
    ? ''
    : filter.found.length === 0
      ? t('No comics found.')
      : plural(filter.found.length, '{count} comic found.', '{count} comics found.');

  const toggleFreeComics = () => {
    const next = !filter.freeOnly;
    filter.setFreeOnly(next);
    if (next && collapseOnFreeSelection) close();
  };

  const resetAll = () => {
    filter.setWords('');
    filter.setLanguages([]);
    filter.setTags([]);
    filter.setCollection('');
    filter.setFreeOnly(false);
  };

  const triggerButton = (
    <Button
      variant="unstyled"
      type="button"
      data-testid="comic-filter-toggle"
      aria-label={t('Find comics')}
      aria-haspopup="dialog"
      aria-expanded={open}
      onPress={() => setOpen((value) => !value)}
      className="relative min-h-[48px] min-w-[48px] rounded-xl border-2 flex items-center justify-center shrink-0 cursor-pointer"
      style={{
        borderColor: activeBadgeCount > 0 ? 'var(--reader-accent)' : 'var(--reader-border)',
        backgroundColor: 'var(--reader-surface)',
        color: 'var(--reader-text)',
      }}
    >
      <Search className="size-[20px] shrink-0" aria-hidden="true" />
      {activeBadgeCount > 0 && (
        <bdi
          className="pointer-events-none absolute -top-1.5 -end-1.5 min-w-5 h-5 px-1 rounded-full text-xs font-bold tabular-nums flex items-center justify-center"
          style={{ backgroundColor: 'var(--reader-accent)', color: 'var(--reader-accent-fg)' }}
        >
          {activeBadgeCount}
        </bdi>
      )}
    </Button>
  );

  return (
    <>
      {headerActions ? createPortal(triggerButton, headerActions) : headerActions === undefined ? triggerButton : null}

      {!open && filter.active ? (
        <div
          data-testid="active-comic-filters"
          className="flex flex-wrap items-center gap-2 min-w-0"
        >
          <Status as="p" className="text-sm font-semibold tabular-nums" style={{ color: 'var(--reader-text-muted)' }}>
            {resultText}
          </Status>
          {filter.words.trim() && (
            <Button
              type="button"
              aria-label={t('Clear')}
              onPress={() => filter.setWords('')}
              className="rounded-full! min-w-0 max-w-full wrap-anywhere bg-[var(--reader-surface-elevated)]! border-[var(--reader-border)]!"
            >
              <bdi>{filter.words.trim()}</bdi>
              <X aria-hidden="true" className="shrink-0" />
            </Button>
          )}
          {filter.freeOnly && (
            <Button
              type="button"
              variant="primary"
              aria-pressed
              onPress={() => filter.setFreeOnly(false)}
              className="rounded-full! min-w-0 max-w-full wrap-anywhere"
            >
              {t('KanaPanel comics')}
              <X aria-hidden="true" className="shrink-0" />
            </Button>
          )}
          {filter.tags.map((code) => (
            <Button
              key={code}
              type="button"
              aria-label={t('Remove tag {tag}', { tag: tagLabel(code) })}
              onPress={() => filter.setTags(filter.tags.filter((tag) => tag !== code))}
              className="rounded-full! min-w-0 max-w-full wrap-anywhere bg-[var(--reader-surface-elevated)]! border-[var(--reader-border)]!"
            >
              {tagLabel(code)}
              <X aria-hidden="true" className="shrink-0" />
            </Button>
          ))}
          {filter.collection && (
            <Button
              type="button"
              aria-label={t('Clear collection filter')}
              onPress={() => filter.setCollection('')}
              className="rounded-full! min-w-0 max-w-full wrap-anywhere bg-[var(--reader-surface-elevated)]! border-[var(--reader-border)]!"
            >
              <bdi>{filter.collections.get(filter.collection) ?? filter.collection}</bdi>
              <X aria-hidden="true" className="shrink-0" />
            </Button>
          )}
          <Button
            type="button"
            variant="unstyled"
            className="min-h-[48px] px-3 rounded-full text-sm font-semibold wrap-anywhere cursor-pointer hover:underline underline-offset-4"
            style={{ color: 'var(--reader-text-muted)' }}
            onPress={resetAll}
          >
            {t('Reset')}
          </Button>
        </div>
      ) : !open ? (
        <Status as="p" className="sr-only">{resultText}</Status>
      ) : null}

      {open && (
        <Sheet
          bar
          side
          label={t('Find comics')}
          testId="comic-filter-sheet"
          onClose={close}
          footer={
            <div
              className="shrink-0 border-t px-4 py-3 flex flex-wrap items-center justify-between gap-2"
              style={{ borderColor: 'var(--reader-border)', backgroundColor: 'var(--reader-surface)' }}
            >
              <div className="flex flex-wrap items-center gap-2 min-w-0">
                <Status as="p" className="text-sm font-semibold tabular-nums" style={{ color: 'var(--reader-text-muted)' }}>
                  {resultText}
                </Status>
                {hasAnyResettable && (
                  <Button
                    type="button"
                    variant="unstyled"
                    className="min-h-[48px] px-2.5 rounded-full text-sm font-semibold wrap-anywhere cursor-pointer hover:underline underline-offset-4"
                    style={{ color: 'var(--reader-text-muted)' }}
                    onPress={resetAll}
                  >
                    {t('Reset')}
                  </Button>
                )}
              </div>
              <Button
                type="button"
                variant="primary"
                data-testid="comic-filter-done"
                onPress={close}
              >
                {t('Done')}
              </Button>
            </div>
          }
        >
          <div role="search" aria-label={t('Find comics')} className="min-w-0 space-y-4">
            <form onSubmit={(event) => { event.preventDefault(); close(); }}>
              <div
                data-testid="comic-search-field"
                className={`grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-[8px] rounded-xl border ps-[12px] pe-[2px] focus-within:border-[var(--reader-text)] ${filter.words ? 'sm:grid-cols-[auto_minmax(0,1fr)_auto]' : 'min-[360px]:grid-cols-[auto_minmax(0,1fr)_auto]'}`}
                style={{ backgroundColor: 'var(--reader-surface)', borderColor: 'var(--reader-border)' }}
              >
                <Search
                  className={`hidden size-[20px] pointer-events-none text-[var(--reader-text-muted)] ${filter.words ? 'sm:block' : 'min-[360px]:block'}`}
                  aria-hidden="true"
                />
                <TextField
                  ref={search}
                  type="search"
                  value={filter.words}
                  onChange={(e) => filter.setWords(e.target.value)}
                  placeholder={t('Search')}
                  aria-label={t('Search comics by title, author or publisher')}
                  className="w-full min-w-0 min-h-[var(--ui-control-min-size)] rounded-md bg-transparent text-base text-[var(--reader-text)] [&::-webkit-search-cancel-button]:appearance-none"
                />
                {filter.words && (
                  <Button
                    type="button"
                    variant="unstyled"
                    aria-label={t('Clear')}
                    data-testid="clear-comic-search"
                    className="menu-row grid size-[var(--ui-control-min-size)] shrink-0 place-items-center rounded-xl"
                    onPress={() => {
                      filter.setWords('');
                      search.current?.focus();
                    }}
                  >
                    <X className="size-[20px]" aria-hidden="true" />
                  </Button>
                )}
              </div>
            </form>

            <div className="space-y-3">
              {filter.withFreeToggle && <div>
                <Button
                  type="button"
                  variant={filter.freeOnly ? 'primary' : 'default'}
                  aria-pressed={filter.freeOnly}
                  data-testid="comic-free-filter"
                  onPress={toggleFreeComics}
                  className={`rounded-full! ${filter.freeOnly ? '' : 'border-[var(--reader-border)]!'}`}
                >
                  {t('KanaPanel comics')}
                </Button>
              </div>}

              <div role="group" aria-label={t('Language')} data-testid="comic-language" className="space-y-2 min-w-0 max-w-full">
                <p className="text-sm font-semibold" style={{ color: 'var(--reader-text-muted)' }}>
                  {t('Language')}
                </p>
                <div className="flex flex-wrap items-center gap-2 min-w-0 max-w-full">
                  {filter.languages.map((code) => {
                    const name = menuLanguageName(code);
                    return (
                      <Button
                        key={code}
                        type="button"
                        aria-label={t('Remove {language}', { language: name })}
                        data-testid={`comic-language-${code}`}
                        onPress={() => {
                          filter.setLanguages(filter.languages.filter((language) => language !== code));
                          picker.current?.focus();
                        }}
                        className="rounded-full! min-w-0 max-w-full wrap-anywhere bg-[var(--reader-surface-elevated)]! border-[var(--reader-border)]!"
                      >
                        {name}
                        <X aria-hidden="true" className="shrink-0" />
                      </Button>
                    );
                  })}
                  {filter.languages.length === 0 && (
                    <span className="text-sm font-semibold px-1 wrap-anywhere" style={{ color: 'var(--reader-text-muted)' }}>
                      {t('All languages')}
                    </span>
                  )}
                  <div className="relative min-w-0 max-w-full">
                    <Plus className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2" style={{ color: 'var(--reader-text-muted)' }} aria-hidden="true" />
                    <Select
                      ref={picker}
                      aria-label={t('Add language')}
                      data-testid="comic-language-picker"
                      value=""
                      onChange={(event) => {
                        const code = event.currentTarget.value;
                        filter.setLanguages(code === '*' ? [] : [...filter.languages, code]);
                      }}
                      className="button w-full min-w-0 max-w-full truncate field-sizing-content appearance-none rounded-full! border-[var(--reader-border)]! ps-9! pe-4! font-semibold!"
                    >
                      <option value="" disabled>{t('Add language')}</option>
                      {filter.languages.length > 0 && <option value="*">{t('All languages')}</option>}
                      {filter.available.map((code) => <option key={code} value={code}>{menuLanguageName(code)}</option>)}
                    </Select>
                  </div>
                </div>
              </div>

              <div className="space-y-2 min-w-0 max-w-full">
                <p className="text-sm font-semibold" style={{ color: 'var(--reader-text-muted)' }}>
                  {t('Tags')}
                </p>
                <div className="flex flex-wrap items-center gap-2 min-w-0 max-w-full">
                  {filter.tags.map((code) => (
                    <Button
                      key={code}
                      type="button"
                      className="rounded-full! min-w-0 max-w-full wrap-anywhere bg-[var(--reader-surface-elevated)]! border-[var(--reader-border)]!"
                      aria-label={t('Remove tag {tag}', { tag: tagLabel(code) })}
                      onPress={() => {
                        filter.setTags(filter.tags.filter((tag) => tag !== code));
                        requestAnimationFrame(() => tagPicker.current?.focus());
                      }}
                    >
                      {tagLabel(code)}
                      <X aria-hidden="true" className="shrink-0" />
                    </Button>
                  ))}
                  <div className="relative min-w-0 max-w-full">
                    <Tag className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2" style={{ color: 'var(--reader-text-muted)' }} aria-hidden="true" />
                    <Select
                      ref={tagPicker}
                      aria-label={t('Add tag')}
                      data-testid="comic-tag-picker"
                      value=""
                      disabled={!filter.availableTags.length}
                      onChange={(event) => filter.setTags([...filter.tags, event.currentTarget.value])}
                      className="button w-full min-w-0 max-w-full truncate field-sizing-content appearance-none rounded-full! border-[var(--reader-border)]! ps-9! pe-4! font-semibold! disabled:opacity-60"
                    >
                      <option value="" disabled>{t('Add tag')}</option>
                      {filter.availableTags.map((code) => <option key={code} value={code}>{tagLabel(code)}</option>)}
                    </Select>
                  </div>
                  {(filter.collections.size > 0 || filter.collection) && (
                    <div className="relative min-w-0 max-w-full">
                      <Library className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2" style={{ color: 'var(--reader-text-muted)' }} aria-hidden="true" />
                      <Select
                        ref={collectionPicker}
                        aria-label={t('Collections')}
                        data-testid="comic-collection-picker"
                        value={filter.collection}
                        onChange={(event) => filter.setCollection(event.currentTarget.value)}
                        className="button w-full min-w-0 max-w-full truncate field-sizing-content rounded-full! border-[var(--reader-border)]! ps-9! pe-4! font-semibold!"
                      >
                        <option value="">{filter.collection ? t('All collections') : t('Collections')}</option>
                        {Array.from(filter.collections, ([key, label]) => <option key={key} value={key}>{label}</option>)}
                      </Select>
                    </div>
                  )}
                  {filter.collection && (
                    <IconButton
                      aria-label={t('Clear collection filter')}
                      className="rounded-full! border-[var(--reader-border)]!"
                      onPress={() => {
                        filter.setCollection('');
                        collectionPicker.current?.focus();
                      }}
                    >
                      <X aria-hidden="true" />
                    </IconButton>
                  )}
                </div>
              </div>
            </div>

            <details
              open={advancedOpen}
              onToggle={(event) => setAdvancedOpen(event.currentTarget.open)}
              className="w-full min-w-0 rounded-2xl border overflow-clip"
              style={{ borderColor: 'var(--reader-border)', backgroundColor: 'var(--reader-surface)' }}
            >
              <summary className="disclosure-summary min-h-[48px] px-4 py-2.5 text-base font-bold cursor-pointer">
                {t('Advanced search')}
              </summary>
              <div className="px-4 pb-4 pt-3 space-y-3 border-t" style={{ borderColor: 'var(--reader-border)' }}>
                <div className="grid max-w-full grid-cols-1 gap-3">
                  {([
                    ['difficulty', t('Reading difficulty')],
                    ['direction', t('Reading direction')],
                    ['accessibility', t('Accessibility')],
                    ['vocabulary', t('Vocabulary')],
                    ['format', t('Comic format')],
                  ] as const).map(([axis, label]) => (
                    <label className="grid min-w-0 gap-1.5" key={axis}>
                      <span className="text-sm font-semibold" style={{ color: 'var(--reader-text-muted)' }}>{label}</span>
                      <Select
                        data-testid={'advanced-comic-' + axis}
                        value=""
                        className="button w-full min-w-0 max-w-full font-medium! border-[var(--reader-border)]! bg-[var(--reader-bg)]!"
                        onChange={(event) => filter.setTags([...filter.tags, event.currentTarget.value])}
                      >
                        <option value="" disabled>{t('Add tag')}</option>
                        {advancedFilterTags[axis].map((tag) => (
                          <option key={tag} value={tag} disabled={filter.tags.includes(tag)}>{tagLabel(tag)}</option>
                        ))}
                      </Select>
                    </label>
                  ))}
                </div>
                {(filter.smartCollections.length > 0 || filter.tags.length > 0 || filter.languages.length > 0) && (
                  <div className="pt-3 border-t flex min-w-0 flex-col gap-2" style={{ borderColor: 'var(--reader-border)' }}>
                    {filter.smartCollections.length > 0 && (
                      <div className="flex flex-wrap items-center gap-2 min-w-0 max-w-full">
                        <Select
                          aria-label={t('Saved smart collections')}
                          data-testid="smart-collection-picker"
                          className="button min-w-0 flex-1 max-w-full font-medium! border-[var(--reader-border)]! bg-[var(--reader-bg)]!"
                          value={filter.smartCollectionId}
                          onChange={(event) => filter.selectSmartCollection(event.currentTarget.value)}
                        >
                          <option value="">{t('Saved smart collections')}</option>
                          {filter.smartCollections.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                        </Select>
                        {filter.smartCollectionId && (
                          <Button
                            type="button"
                            className="border-[var(--reader-border)]!"
                            aria-label={t('Delete smart collection {name}', { name: filter.smartCollections.find((item) => item.id === filter.smartCollectionId)?.name ?? '' })}
                            onPress={() => filter.deleteSmartCollection(filter.smartCollectionId)}
                          >
                            {t('Delete smart collection')}
                          </Button>
                        )}
                      </div>
                    )}
                    {(filter.tags.length > 0 || filter.languages.length > 0) && (
                      <div className="flex flex-wrap items-center gap-2 min-w-0">
                        <TextField
                          type="text"
                          maxLength={60}
                          aria-label={t('Name this smart collection')}
                          placeholder={t('Name this smart collection')}
                          value={smartCollectionName}
                          onChange={(event) => setSmartCollectionName(event.currentTarget.value)}
                          className="button min-w-[min(100%,11rem)] flex-1 max-w-full font-normal! border-[var(--reader-border)]! bg-[var(--reader-bg)]!"
                        />
                        <Button
                          type="button"
                          variant="primary"
                          data-testid="save-smart-collection"
                          disabled={!smartCollectionName.trim()}
                          onPress={() => {
                            filter.saveSmartCollection(smartCollectionName);
                            setSmartCollectionName('');
                          }}
                        >
                          {t('Save smart collection')}
                        </Button>
                      </div>
                    )}
                  </div>
                )}
                {extraFilters && <div className="pt-2 space-y-2">{extraFilters}</div>}
              </div>
            </details>
          </div>
        </Sheet>
      )}
    </>
  );
};

interface ComicsPageProps {
  comics: SeriesEntry[];
  children: (comics: SeriesEntry[]) => React.ReactNode;
  size?: number;
  free?: boolean;
  compact?: boolean;
}

/** Keep the number of mounted covers bounded, even in search results. */
export const ComicsPage: React.FC<ComicsPageProps> = ({ comics, children, size = 12, free, compact }) => {
  const [index, setIndex] = useState(0);
  const start = useRef<HTMLDivElement>(null);
  const pages = Math.ceil(comics.length / size);
  const page = Math.min(index, Math.max(0, pages - 1));
  const go = (next: number) => {
    setIndex(next);
    requestAnimationFrame(() => {
      start.current?.focus({ preventScroll: true });
      start.current?.scrollIntoView({ block: 'start' });
    });
  };
  const label = (n: number) => t('Page {pageNumber}', { pageNumber: n + 1 });
  const range = pages > 1 && (
    <Status as="p" className="text-center tabular-nums"><bdi>{page * size + 1}–{Math.min((page + 1) * size, comics.length)} / {comics.length}</bdi></Status>
  );
  const navigation = (bottom: boolean) => pages > 1 && (
    <div className="flex flex-wrap items-center gap-2">
      <Button type="button" disabled={!page} aria-label={label(Math.max(0, page - 1))}
        onPress={() => go(page - 1)}><span className="rtl:rotate-180">←</span></Button>
      <Select className="button min-w-0 max-w-full flex-1" aria-label={label(page)} value={page}
        onChange={(event) => go(Number(event.target.value))}>
        {Array.from({ length: pages }, (_, i) => <option key={i} value={i}>{label(i)} / {pages}</option>)}
      </Select>
      <Button type="button" disabled={page + 1 >= pages} aria-label={t('Next')}
        data-testid={bottom && free ? 'more-free-comics' : undefined}
        onPress={() => go(page + 1)}><span className="rtl:rotate-180">→</span></Button>
      {bottom && compact && range}
    </div>
  );
  return (
    <div className="min-w-0 space-y-3 scroll-mt-24" ref={start} tabIndex={-1}>
      {!compact && <>{navigation(false)}{range}</>}
      {children(comics.slice(page * size, (page + 1) * size))}
      {navigation(true)}
    </div>
  );
};

export const FreeComics: React.FC<Pick<ComicsPageProps, 'comics' | 'children' | 'compact'>> = ({ comics, children, compact }) =>
  comics.length ? (
    <section aria-label={t('KanaPanel comics')} data-testid="free-comics" className={compact ? undefined : 'space-y-3'}>
      {!compact && <h2 className="text-xl font-bold">{t('KanaPanel comics')}</h2>}
      <ComicsPage comics={comics} size={6} free compact={compact}>{children}</ComicsPage>
    </section>
  ) : null;
