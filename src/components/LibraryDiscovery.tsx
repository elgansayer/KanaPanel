import React, { useEffect, useMemo, useState } from 'react';
import type { LanguageIslandItem, SeriesEntry, SeriesProgressRecord } from '../types/reader';
import { languageLabel } from '../i18n/languageNames';
import { t } from '../i18n/messages';
import { getCachedChaptersForProfile } from '../utils/clientCache';
import { tagLabel } from '../utils/comicTags';
import { comicLanguages, comicName } from '../utils/gallery';
import { JAPANESE, titleLanguage } from '../utils/languages';
import {
  chapterVocabulary, currentReadingLevel, loadVocabularyMarks, nextReads, recommendations, saveVocabularyMarks,
  savedVocabulary, vocabularyCoverage, vocabularyStatus,
  type ComicVocabulary, type LibraryVocabulary, type VocabularyStatus,
} from '../utils/libraryDiscovery';
import { Button, Select, TextField } from '../ui/components';
import type { StudyPlan } from '../utils/studyPlan';

interface LibraryDiscoveryProps {
  library: readonly SeriesEntry[];
  profileId: string;
  progress: Readonly<Record<string, SeriesProgressRecord>>;
  savedItems: readonly LanguageIslandItem[];
  preferredLanguages: readonly string[];
  studyLevel?: StudyPlan['level'];
  readerLanguage: string;
  onSelect: (comic: SeriesEntry) => void;
}

const summary = 'min-h-[48px] py-3 text-base font-bold underline underline-offset-4 cursor-pointer';
const pageSize = 20;
const displayName = (comic: SeriesEntry) => comicName(comic.english_title) || comic.series_title;

export function LibraryDiscovery({
  library, profileId, progress, savedItems, preferredLanguages, readerLanguage, studyLevel, onSelect,
}: LibraryDiscoveryProps) {
  const [marks, setMarks] = useState(() => loadVocabularyMarks(window.localStorage, profileId));
  const [readCache, setReadCache] = useState(false);
  const [index, setIndex] = useState<LibraryVocabulary | null>(null);
  const [selectedLanguage, setSelectedLanguage] = useState('');
  const [selectedComic, setSelectedComic] = useState('');
  const [wordQuery, setWordQuery] = useState('');
  const [visibleCount, setVisibleCount] = useState(pageSize);
  const saved = useMemo(() => savedVocabulary(savedItems), [savedItems]);
  const suggested = useMemo(
    () => recommendations(library, progress, preferredLanguages.length ? preferredLanguages : [readerLanguage]),
    [library, progress, preferredLanguages, readerLanguage],
  );

  useEffect(() => {
    if (!readCache) return;
    let current = true;
    setIndex(null);
    const collect = async () => {
      const results = new Map<string, ComicVocabulary>();
      const cached = await getCachedChaptersForProfile(profileId);
      if (!current) return;
      for (const comic of library) {
        const chapters = cached.get(comic.series_slug.toLowerCase());
        if (!chapters) continue;
        const vocabulary = chapterVocabulary(chapters);
        if (vocabulary.size) results.set(comic.series_slug, vocabulary);
      }
      if (current) setIndex(results);
    };
    void collect();
    return () => { current = false; };
  }, [library, profileId, readCache]);

  const languages = useMemo(() => [...new Set([
    ...preferredLanguages, readerLanguage, ...comicLanguages(library, readerLanguage),
    ...[...saved.values()].map((word) => word.language),
    ...[...(index?.values() ?? [])].flatMap((words) => [...words.values()].map((word) => word.language)),
  ])], [index, library, preferredLanguages, readerLanguage, saved]);
  const language = languages.includes(selectedLanguage) ? selectedLanguage : languages[0];
  const level = currentReadingLevel(library, progress, language);
  const comicScores = useMemo(() => {
    const result = new Map<string, number>();
    for (const [slug, words] of index ?? []) {
      const coverage = vocabularyCoverage(words.values(), marks, language);
      if (coverage) result.set(slug, coverage.percent);
    }
    return result;
  }, [index, language, marks]);
  const next = nextReads(library, progress, language, comicScores, studyLevel || undefined);
  const cachedWords = useMemo(() => {
    const available: ComicVocabulary = new Map();
    for (const [slug, words] of index ?? []) {
      if (!selectedComic || slug === selectedComic) for (const [key, word] of words) available.set(key, word);
    }
    return available;
  }, [index, selectedComic]);
  const coverage = vocabularyCoverage(cachedWords.values(), marks, language);
  const words = useMemo(() => {
    const combined = new Map(cachedWords);
    if (!selectedComic) for (const [key, word] of saved) combined.set(key, word);
    const query = wordQuery.normalize('NFKC').toLocaleLowerCase(language).trim();
    return [...combined.values()].filter((word) => word.language === language &&
      (!query || word.term.toLocaleLowerCase(language).includes(query))
    ).sort((a, b) => a.term.localeCompare(b.term, language));
  }, [cachedWords, language, saved, selectedComic, wordQuery]);

  if (!library.length && !saved.size) return null;

  const startReadingCache = (event: React.SyntheticEvent<HTMLDetailsElement>) => {
    if (event.currentTarget.open) setReadCache(true);
  };
  const selectLanguage = (code: string) => {
    setSelectedLanguage(code);
    setSelectedComic('');
    setVisibleCount(pageSize);
  };
  const languagePicker = () => (
    <label className="grid min-w-0 gap-1 text-base">
      <span>{t('Language')}</span>
      <Select className="button min-w-0 max-w-full" value={language} onChange={(event) => selectLanguage(event.currentTarget.value)}>
        {languages.map((code) => <option key={code} value={code}>{languageLabel(code)}</option>)}
      </Select>
    </label>
  );
  const openComic = (comic: SeriesEntry, description?: string) => (
    <Button type="button" aria-haspopup={comic.is_gallery ? 'dialog' : undefined} className="w-full min-w-0 text-start! justify-start!" onClick={() => onSelect(comic)}>
      <span className="min-w-0 wrap-anywhere">
        <bdi lang={comic.english_title ? undefined : titleLanguage(comic.series_title, comic.language ?? JAPANESE)}>
          {displayName(comic)}
        </bdi>
        {description && <span className="block font-normal">{description}</span>}
      </span>
    </Button>
  );
  const statusNames: Record<VocabularyStatus, string> = {
    unmarked: t('Unmarked'),
    unfamiliar: t('Unfamiliar'),
    learned: t('Learned'),
  };

  return (
    <>
      <details data-testid="library-recommendations">
        <summary className={summary}>{t('Recommended for you')}</summary>
        <p className="mb-2">{t('Suggestions use your reading progress, preferred languages and comic tags.')}</p>
        {suggested.length ? (
          <ul role="list" className="mb-3 space-y-2">
            {suggested.map(({ comic, tags, language }) => (
              <li key={comic.series_slug}>
                {openComic(comic, [...(language ? [languageLabel(language)] : []), ...tags.map(tagLabel)].join(' · '))}
              </li>
            ))}
          </ul>
        ) : <p className="mb-3">{t('No recommendations yet.')}</p>}
      </details>
      <details data-testid="library-reading-level" onToggle={startReadingCache}>
        <summary className={summary}>{t('Reading level and next reads')}</summary>
        <div className="mb-3 space-y-2">
          {languagePicker()}
          <p>{level
            ? t('Estimated reading level: {level}', { level: tagLabel(level) })
            : t('Finish a chapter with a difficulty estimate to see your reading level.')}</p>
          <p>{t('Difficulty estimates are approximate. Comics without an estimate are left out.')}</p>
          {next.length > 0 && (
            <ul role="list" className="space-y-2">
              {next.map(({ comic, level, coverage }) => (
                <li key={comic.series_slug}>{openComic(comic, [
                  tagLabel(level),
                  coverage !== undefined ? t('{percent}% learned in cached text', { percent: coverage }) : '',
                ].filter(Boolean).join(' · '))}</li>
              ))}
            </ul>
          )}
          {index && !next.length && <p>{t('No next reads available.')}</p>}
        </div>
      </details>
      <details data-testid="library-vocabulary" onToggle={startReadingCache}>
        <summary className={summary}>{t('Vocabulary across comics')}</summary>
        <div className="mb-3 space-y-3">
          <p>{t('Only words saved for study or found in cached chapters appear here. Marks stay on this device.')}</p>
          {languagePicker()}
          <label className="grid min-w-0 gap-1 text-base">
            <span>{t('Comics')}</span>
            <Select className="button min-w-0 max-w-full" value={selectedComic} onChange={(event) => {
              setSelectedComic(event.currentTarget.value);
              setVisibleCount(pageSize);
            }}>
              <option value="">{t('All comics')}</option>
              {library.filter((comic) => comicScores.has(comic.series_slug)).map((comic) => (
                <option key={comic.series_slug} value={comic.series_slug}>{displayName(comic)}</option>
              ))}
            </Select>
          </label>
          <p role="status">{!index ? t('Loading...') : coverage
            ? t('Learned {learned} of {total} words in cached text ({percent}%).', coverage)
            : t('No cached words in this language.')}</p>
          <label className="grid min-w-0 gap-1 text-base">
            <span>{t('Find words')}</span>
            <TextField type="search" dir="auto" className="button min-w-0 max-w-full" value={wordQuery} onChange={(event) => {
              setWordQuery(event.currentTarget.value);
              setVisibleCount(pageSize);
            }} />
          </label>
          {words.length > 0 && (
            <ul role="list" className="space-y-2">
              {words.slice(0, visibleCount).map((word) => (
                <li key={word.key} className="min-w-0 border-t py-2" style={{ borderColor: 'var(--reader-border)' }}>
                  <label className="flex flex-wrap items-center justify-between gap-2">
                    <bdi lang={word.language} className="min-w-0 wrap-anywhere">{word.term}</bdi>
                    <Select
                      className="button min-w-0 max-w-full"
                      value={vocabularyStatus(word.key, marks, saved)}
                      onChange={(event) => {
                        const updated = { ...marks, [word.key]: event.currentTarget.value as VocabularyStatus };
                        setMarks(updated);
                        saveVocabularyMarks(window.localStorage, profileId, updated);
                      }}
                    >
                      {Object.entries(statusNames).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
                    </Select>
                  </label>
                </li>
              ))}
            </ul>
          )}
          {index && !words.length && <p>{t('No words found.')}</p>}
          {words.length > visibleCount && (
            <Button type="button" onClick={() => setVisibleCount(visibleCount + pageSize)}>
              {t('Show more words')}
            </Button>
          )}
        </div>
      </details>
    </>
  );
}
