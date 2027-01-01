import type { ChapterData, LanguageIslandItem, SeriesEntry, SeriesProgressRecord } from '../types/reader';
import { cleanTags } from './comicTags';
import { lineLanguage, lineWords } from './comicLine';
import { comicLanguageCodes } from './gallery';
import { cleanLanguage, JAPANESE } from './languages';
import { readScopedStorage, writeScopedStorage, type StorageLike } from './profileStorage';

type Progress = Readonly<Record<string, SeriesProgressRecord>>;
type ReadingLevel = 'beginner' | 'intermediate' | 'advanced';
const LEVELS: readonly ReadingLevel[] = ['beginner', 'intermediate', 'advanced'];

const read = (comic: SeriesEntry, progress: Progress) => progress[comic.series_slug] ?? (
  comic.account_slug ? progress[comic.account_slug] : undefined
);

export interface Recommendation {
  comic: SeriesEntry;
  tags: string[];
  language?: string;
}

/** Score only unread comics, using the library's current language preference and private progress. */
export function recommendations(
  library: readonly SeriesEntry[],
  progress: Progress,
  preferredLanguages: readonly string[],
): Recommendation[] {
  const interests = new Map<string, number>();
  const languages = new Map<string, number>(preferredLanguages.map((language) => [language, 3]));
  for (const comic of library) {
    const place = read(comic, progress);
    if (!place?.lastChapterId && !place?.readChapters.length) continue;
    const weight = Math.min(3, 1 + place.readChapters.length);
    for (const tag of cleanTags(comic.tags).filter((tag) => !tag.startsWith('language:'))) {
      interests.set(tag, (interests.get(tag) ?? 0) + weight);
    }
    for (const language of comicLanguageCodes(comic)) languages.set(language, (languages.get(language) ?? 0) + weight);
  }
  return library.flatMap((comic) => {
    const place = read(comic, progress);
    if (place?.lastChapterId || place?.readChapters.length) return [];
    const tags = cleanTags(comic.tags).filter((tag) => interests.has(tag))
      .sort((a, b) => interests.get(b)! - interests.get(a)!);
    const language = comicLanguageCodes(comic).sort((a, b) => (languages.get(b) ?? 0) - (languages.get(a) ?? 0))[0];
    const languageScore = languages.get(language) ?? 0;
    const score = tags.reduce((sum, tag) => sum + (interests.get(tag) ?? 0), languageScore);
    return score ? [{ comic, tags: tags.slice(0, 3), language: languageScore ? language : undefined, score }] : [];
  }).sort((a, b) => b.score - a.score).slice(0, 6).map(({ comic, tags, language }) => ({ comic, tags, language }));
}

export function comicReadingLevel(comic: SeriesEntry): ReadingLevel | undefined {
  const tags = cleanTags(comic.tags);
  const applied = LEVELS.filter((level) => tags.includes(level));
  if (applied.length) return applied.length === 1 ? applied[0] : undefined;
  const hints = cleanTags(comic.tag_suggestions);
  const removed = cleanTags(comic.removed_tags);
  const estimated = LEVELS.filter((level) => hints.includes(level) && !removed.includes(level));
  return estimated.length === 1 ? estimated[0] : undefined;
}

/** The highest level supported by completed chapters in this language. */
export function currentReadingLevel(library: readonly SeriesEntry[], progress: Progress, language: string): ReadingLevel | undefined {
  return LEVELS.slice().reverse().find((level) => library.some((comic) =>
    comicLanguageCodes(comic).includes(language) &&
    Boolean(read(comic, progress)?.readChapters.length) &&
    comicReadingLevel(comic) === level
  ));
}

export function nextReads(
  library: readonly SeriesEntry[],
  progress: Progress,
  language: string,
  coverage: ReadonlyMap<string, number>,
) {
  const current = currentReadingLevel(library, progress, language);
  const target = current ? LEVELS.indexOf(current) : 0;
  return library.flatMap((comic) => {
    const place = read(comic, progress);
    const level = comicReadingLevel(comic);
    if (!level || !comicLanguageCodes(comic).includes(language) || place?.lastChapterId || place?.readChapters.length) return [];
    const steps = LEVELS.indexOf(level) - target;
    const known = coverage.get(comic.series_slug);
    if (steps > 1 || (steps === 1 && (!current || (known !== undefined && known < 50)))) return [];
    return [{ comic, level, coverage: known, score: (steps === 0 ? 100 : steps === 1 ? 80 : 30) + (known ?? 0) / 2 }];
  }).sort((a, b) => b.score - a.score).slice(0, 6);
}

export const VOCABULARY_STORAGE_KEY = 'kanapanel.vocabulary.v1';
export type VocabularyStatus = 'unmarked' | 'unfamiliar' | 'learned';
export type VocabularyMarks = Readonly<Record<string, VocabularyStatus>>;
export interface VocabularyWord {
  key: string;
  language: string;
  term: string;
}
export type ComicVocabulary = Map<string, VocabularyWord>;
export type LibraryVocabulary = ReadonlyMap<string, ComicVocabulary>;

function word(language: string, term: string): VocabularyWord | undefined {
  const spelling = term.normalize('NFKC').trim();
  if (spelling.length > 120 || !/\p{L}/u.test(spelling)) return undefined;
  return { key: JSON.stringify([language, spelling.toLocaleLowerCase(language)]), language, term: spelling };
}

export function chapterVocabulary(chapters: readonly ChapterData[]): ComicVocabulary {
  const words: ComicVocabulary = new Map();
  for (const chapter of chapters) {
    for (const panel of chapter.panels) {
      for (const line of panel.dialogues) {
        const language = cleanLanguage(lineLanguage(line));
        if (!language) continue;
        for (const token of lineWords(line)) {
          const entry = !token.isPunctuation && word(language, token.surface || token.kana);
          if (entry && !words.has(entry.key)) words.set(entry.key, entry);
        }
      }
    }
  }
  return words;
}

export function savedVocabulary(items: readonly LanguageIslandItem[]): ComicVocabulary {
  const words: ComicVocabulary = new Map();
  for (const item of items) {
    const language = cleanLanguage(item.lang ?? JAPANESE);
    const entry = item.kind === 'word' && language && word(language, item.originalJp || item.kana);
    if (entry) words.set(entry.key, entry);
  }
  return words;
}

export function vocabularyStatus(key: string, marks: VocabularyMarks, saved: ComicVocabulary): VocabularyStatus {
  return marks[key] ?? (saved.has(key) ? 'unfamiliar' : 'unmarked');
}

export function vocabularyCoverage(words: Iterable<VocabularyWord>, marks: VocabularyMarks, language: string) {
  let total = 0;
  let learned = 0;
  for (const { key, language: code } of words) {
    if (code !== language) continue;
    total++;
    if (marks[key] === 'learned') learned++;
  }
  return total ? { learned, total, percent: Math.round(learned * 100 / total) } : undefined;
}

export function loadVocabularyMarks(storage: StorageLike, profileId: string): VocabularyMarks {
  const raw = readScopedStorage(storage, VOCABULARY_STORAGE_KEY, profileId);
  try {
    const data: unknown = JSON.parse(raw ?? '{}');
    if (!data || typeof data !== 'object' || Array.isArray(data)) return {};
    return Object.fromEntries(Object.entries(data).filter(([key, status]) =>
      key.startsWith('[') && key.length < 240 && ['unmarked', 'unfamiliar', 'learned'].includes(status)
    ));
  } catch {
    return {};
  }
}

export function saveVocabularyMarks(storage: StorageLike, profileId: string, marks: VocabularyMarks): void {
  writeScopedStorage(storage, VOCABULARY_STORAGE_KEY, profileId, JSON.stringify(marks));
}
