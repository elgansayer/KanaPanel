import {
  cleanIsbn, normalizeDigits, ordinal, type ComicIdentificationMetadata, type LocalComicIdentification,
} from './identificationModel';

export interface LibraryIdentificationEntry {
  id: string;
  metadata: ComicIdentificationMetadata;
  fingerprint?: string;
  fingerprints?: string[];
  read?: boolean;
  groupId?: string;
}

export type ComicMatchReason = 'fingerprint' | 'identifier' | 'title' | 'series' | 'volume' | 'chapter' | 'author' | 'language' | 'pages';
export interface ComicDuplicate {
  entry: LibraryIdentificationEntry;
  exact: boolean;
  score: number;
  reasons: ComicMatchReason[];
}

export function comicMetadataKey(value?: string): string {
  return value?.normalize('NFKD').toLowerCase().replace(/(\p{Script=Latin})\p{M}+/gu, '$1')
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim() ?? '';
}

function metadataNames(metadata: ComicIdentificationMetadata, primary: 'title' | 'series'): string[] {
  const name = metadata[primary];
  return [...new Set([name, ...(metadata.alternativeTitles ?? [])].map(comicMetadataKey).filter(Boolean))];
}

function overlap(first: string[], second: string[]): boolean {
  return first.some((item) => second.includes(item));
}

function matchIdentifier(a: ComicIdentificationMetadata, b: ComicIdentificationMetadata): boolean {
  const isbnA = cleanIsbn(a.isbn ?? a.identifiers?.isbn);
  const isbnB = cleanIsbn(b.isbn ?? b.identifiers?.isbn);
  return Boolean((isbnA && isbnA === isbnB) || Object.entries(a.identifiers ?? {}).some(([kind, value]) =>
    kind !== 'isbn' && kind !== 'wikidata' && Boolean(value) && b.identifiers?.[kind] === value));
}

function comparedOrdinal(a?: string, b?: string): boolean | undefined {
  const first = ordinal(a);
  const second = ordinal(b);
  if (!first || !second) return;
  const left = first.split('-').map(Number);
  const right = second.split('-').map(Number);
  return left.length === right.length && left.every((value, index) => value === right[index]);
}

/** Approximate similarity after Unicode normalization. Exact aliases and short names retain priority. */
export function comicTitleSimilarity(a?: string, b?: string): number {
  const first = comicMetadataKey(a);
  const second = comicMetadataKey(b);
  if (!first || !second) return 0;
  if (first === second) return 1;
  if (Math.min(first.length, second.length) < 4 || Math.min(first.length, second.length) / Math.max(first.length, second.length) < 0.53) return 0;
  const bigrams = (text: string) => {
    const letters = Array.from(text.slice(0, 180));
    const counts = new Map<string, number>();
    for (let index = 0; index < letters.length - 1; index++) {
      const pair = letters[index] + letters[index + 1];
      counts.set(pair, (counts.get(pair) ?? 0) + 1);
    }
    return { counts, count: letters.length - 1 };
  };
  const left = bigrams(first);
  const right = bigrams(second);
  const same = [...left.counts].reduce((total, [pair, count]) => total + Math.min(count, right.counts.get(pair) ?? 0), 0);
  const tokenA = [...new Set(first.split(' '))];
  const tokenB = [...new Set(second.split(' '))];
  const tokenSimilarity = tokenA.length > 1 && tokenB.length > 1
    ? 2 * tokenA.filter((token) => tokenB.includes(token)).length / (tokenA.length + tokenB.length) : 0;
  return Math.max(tokenSimilarity, 2 * same / (left.count + right.count));
}

export type DuplicateCriteria = Pick<LocalComicIdentification, 'metadata' | 'fingerprint'>;

export function* scoreComicDuplicates(
  candidate: DuplicateCriteria,
  library: Iterable<LibraryIdentificationEntry>,
): Generator<ComicDuplicate> {
  const a = candidate.metadata;
  const candidateNames = metadataNames(a, 'title');
  const candidateSeries = metadataNames(a, 'series');
  for (const entry of library) {
    const b = entry.metadata;
    if (candidate.fingerprint && (entry.fingerprint === candidate.fingerprint || entry.fingerprints?.includes(candidate.fingerprint))) {
      yield { entry, exact: true, score: 1, reasons: ['fingerprint'] };
      continue;
    }
    const id = matchIdentifier(a, b);
    const volume = comparedOrdinal(a.volume, b.volume);
    const chapter = comparedOrdinal(a.chapter, b.chapter);
    if (!id && (volume === false || chapter === false)) continue;
    const nameMatches = overlap(candidateNames, metadataNames(b, 'title'));
    const seriesMatches = a.series && b.series && overlap(candidateSeries, metadataNames(b, 'series'));
    const sameVolume = Boolean(seriesMatches && (volume || chapter));
    const titleScore = nameMatches ? 1 : comicTitleSimilarity(a.title, b.title);
    const author = Boolean(a.author && b.author && comicMetadataKey(a.author) === comicMetadataKey(b.author));
    const language = Boolean(a.language && b.language && a.language === b.language);
    const pages = Boolean(a.pageCount && b.pageCount && a.pageCount === b.pageCount);
    const differentEdition = a.edition && b.edition && comicMetadataKey(a.edition) !== comicMetadataKey(b.edition);
    const conflictingCreator = a.author && b.author && !author;
    if (!id && !sameVolume && !nameMatches && (titleScore < 0.82 || (!author && !pages))) continue;
    if (!id && !sameVolume && conflictingCreator && !pages) continue;
    const reasons: ComicMatchReason[] = [];
    if (id) reasons.push('identifier');
    if (titleScore >= 0.82) reasons.push('title');
    if (seriesMatches) reasons.push('series');
    if (volume) reasons.push('volume');
    if (chapter) reasons.push('chapter');
    if (author) reasons.push('author');
    if (language) reasons.push('language');
    if (pages) reasons.push('pages');
    const score = id ? 0.99 : Math.min(0.97, (sameVolume ? 0.75 : titleScore * 0.64)
      + (author ? 0.10 : 0) + (language ? 0.06 : 0) + (pages ? 0.08 : 0) - (differentEdition ? 0.08 : 0));
    if (score >= 0.60) yield { entry, exact: false, score, reasons };
  }
}

export function compareComicDuplicates(a: ComicDuplicate, b: ComicDuplicate): number {
  return b.score - a.score || a.entry.id.localeCompare(b.entry.id);
}

export function findComicDuplicates(candidate: DuplicateCriteria, library: readonly LibraryIdentificationEntry[]): ComicDuplicate[] {
  return [...scoreComicDuplicates(candidate, library)].sort(compareComicDuplicates);
}

export interface ComicSeriesGroup<T extends LibraryIdentificationEntry = LibraryIdentificationEntry> {
  id: string;
  title: string;
  entries: T[];
  nextUnread?: T;
  description?: string;
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
function compareOrdinal(a?: string, b?: string): number {
  const av = ordinal(a);
  const bv = ordinal(b);
  if (!av || !bv) return av ? -1 : bv ? 1 : 0;
  const [firstA, lastA] = av.split('-').map(Number);
  const [firstB, lastB] = bv.split('-').map(Number);
  return firstA - firstB || (lastA ?? firstA) - (lastB ?? firstB);
}

export function compareComicInstallments(a: ComicIdentificationMetadata, b: ComicIdentificationMetadata): number {
  return compareOrdinal(a.volume, b.volume) || compareOrdinal(a.chapter, b.chapter)
    || collator.compare(normalizeDigits(a.title ?? ''), normalizeDigits(b.title ?? ''));
}

/** Group known series and aliases. Explicit reader groups take precedence, and conflicting creators stay separate. */
export function groupComicSeries<T extends LibraryIdentificationEntry>(entries: readonly T[]): ComicSeriesGroup<T>[] {
  const known = new Map<string, Set<ComicSeriesGroup<T>>>();
  const groups = new Map<string, ComicSeriesGroup<T>>();
  const authorKeys = new Map<ComicSeriesGroup<T>, Set<string>>();
  // Prefer an explicitly known series when choosing the display name for each group.
  const sorted = [...entries].sort((a, b) => Number(Boolean(b.metadata.series)) - Number(Boolean(a.metadata.series)));
  for (const entry of sorted) {
    const { metadata } = entry;
    const keys = metadataNames(metadata, metadata.series ? 'series' : 'title');
    const author = comicMetadataKey(metadata.author);
    let group = entry.groupId ? groups.get('manual:' + entry.groupId) : undefined;
    if (!entry.groupId) {
      const candidates = new Set(keys.flatMap((key) => [...known.get(key) ?? []]));
      const sameCreator = [...candidates].filter((item) => {
        const authors = authorKeys.get(item);
        return !author || !authors?.size || authors.has(author);
      });
      if (sameCreator.length === 1) group = sameCreator[0];
      if (!group && candidates.size === 1 && metadata.series) {
        const [candidate] = candidates;
        // Explicit installments of the same series can have different writers or artists.
        const series = comicMetadataKey(metadata.series);
        const related = candidate.entries.some((item) => comicMetadataKey(item.metadata.series) === series &&
          (comparedOrdinal(metadata.volume, item.metadata.volume) === false ||
            comparedOrdinal(metadata.chapter, item.metadata.chapter) === false));
        if (related) group = candidate;
      }
    }
    if (!group) {
      const title = metadata.series || metadata.title || '';
      const idBase = entry.groupId ? 'manual:' + entry.groupId : 'series:' + (keys[0] || entry.id);
      const id = groups.has(idBase) ? idBase + ':' + entry.id : idBase;
      group = { id, title, entries: [] };
      groups.set(id, group);
    }
    group.entries.push(entry);
    group.description ??= metadata.description;
    if (entry.groupId) continue;
    if (author) {
      if (!authorKeys.has(group)) authorKeys.set(group, new Set());
      authorKeys.get(group)!.add(author);
    }
    for (const key of keys) {
      if (!known.has(key)) known.set(key, new Set());
      known.get(key)!.add(group);
    }
  }
  for (const group of groups.values()) {
    group.entries.sort((a, b) => compareComicInstallments(a.metadata, b.metadata) || a.id.localeCompare(b.id));
    group.nextUnread = group.entries.find((entry) => entry.read !== true);
  }
  return [...groups.values()].sort((a, b) => collator.compare(a.title, b.title));
}

/** A unique, already named series can fill gaps when its title or an alias agrees. */
export function matchExistingComicSeries(
  candidate: ComicIdentificationMetadata, entries: readonly LibraryIdentificationEntry[],
): ComicIdentificationMetadata | undefined {
  const name = comicMetadataKey(candidate.series ?? candidate.title);
  const author = comicMetadataKey(candidate.author);
  if (!name) return;
  const matches = entries.filter(({ metadata }) => {
    if (!metadata.series || !metadataNames(metadata, 'series').includes(name)) return false;
    const creator = comicMetadataKey(metadata.author);
    return !author || !creator || creator === author;
  });
  if (!matches.length) return;
  const sameSeries = new Set(matches.map(({ metadata }) => comicMetadataKey(metadata.series)));
  const authors = new Set(matches.map(({ metadata }) => comicMetadataKey(metadata.author)).filter(Boolean));
  if (sameSeries.size !== 1 || authors.size > 1) return;
  const { metadata } = matches.find(({ metadata }) => metadata.author) ?? matches[0];
  return { series: metadata.series, author: metadata.author };
}
