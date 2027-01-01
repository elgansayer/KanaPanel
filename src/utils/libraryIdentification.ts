import type { SeriesEntry, SeriesProgressRecord } from '../types/reader';
import type { ComicIdentificationMetadata, IdentificationSource, LocalComicIdentification } from './identificationModel';
import { savedLanguage } from './languages';

type Field = keyof ComicIdentificationMetadata;
type Provenance = LocalComicIdentification['provenance'];

export interface ComicEditionPreference {
  previousSlug: string;
  preferred: boolean;
  updatedAt: number;
}

export interface StoredComicIdentification {
  metadata: ComicIdentificationMetadata;
  provenance?: Provenance;
  fingerprint?: string;
  fingerprints?: string[];
  manual?: Field[];
  coverDataUrl?: string;
  editionPreference?: ComicEditionPreference;
}

const MAX_DETAILS = 16_000;
export const MAX_COMIC_COVER_URL = 100_000;
export const identificationFields = [
  'title', 'alternativeTitles', 'author', 'artists', 'series', 'volume', 'chapter', 'edition', 'publicationYear',
  'publicationDate', 'publisher', 'isbn', 'language', 'originalLanguage', 'region', 'direction', 'pageCount',
  'description', 'genres', 'tags', 'identifiers',
] as const satisfies readonly Field[];

export function validCoverDataUrl(value: unknown): value is string {
  return typeof value === 'string' && value.length <= MAX_COMIC_COVER_URL &&
    /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(value);
}

const validFingerprint = (value: unknown): value is string =>
  typeof value === 'string' && /^[\w:-]{20,128}$/.test(value);

/** Validate persisted data, including old or independently edited manifests. */
export function cleanIdentification(value: unknown): StoredComicIdentification | undefined {
  if (!value || typeof value !== 'object' || !('metadata' in value) || !value.metadata || typeof value.metadata !== 'object') return;
  const { metadata, provenance, fingerprint, fingerprints, manual, coverDataUrl, editionPreference } = value as StoredComicIdentification;
  const clean: Record<string, unknown> = {};
  const sources: Provenance = {};
  for (const field of identificationFields) {
    const item = metadata[field];
    if (item === undefined || item === null) continue;
    if (field === 'direction') {
      if (item !== 'ltr' && item !== 'rtl' && item !== 'vertical') continue;
      clean[field] = item;
    } else if (field === 'pageCount' || field === 'publicationYear') {
      if (typeof item !== 'number' || !Number.isInteger(item) || item < 1 || item > 100_000) continue;
      clean[field] = item;
    } else if (field === 'identifiers' && item && typeof item === 'object' && !Array.isArray(item)) {
      clean[field] = Object.fromEntries(Object.entries(item).filter(([key, id]) =>
        /^[a-z0-9_-]{1,32}$/i.test(key) && typeof id === 'string' && id.length <= 160).slice(0, 15));
    } else if (field === 'alternativeTitles' || field === 'artists' || field === 'genres' || field === 'tags') {
      if (!Array.isArray(item)) continue;
      clean[field] = item.filter((word): word is string => typeof word === 'string' && Boolean(word.trim()))
        .slice(0, 12).map((word) => word.trim().slice(0, 160));
    } else {
      if (typeof item !== 'string') continue;
      clean[field] = item.trim().slice(0, field === 'description' ? 1000 : 160);
    }
    const source = provenance?.[field];
    if (source && ['filename', 'folder', 'pdf', 'epub', 'comicinfo', 'mokuro', 'kanapanel', 'existing', 'text', 'catalogue', 'ai', 'manual'].includes(source.source) &&
      typeof source.confidence === 'number' && Number.isFinite(source.confidence) && source.confidence >= 0 && source.confidence <= 1) {
      sources[field] = { source: source.source, confidence: source.confidence,
        ...(typeof source.provider === 'string' && { provider: source.provider.slice(0, 64) }) };
    }
  }
  const result: StoredComicIdentification = { metadata: clean as ComicIdentificationMetadata };
  if (Object.keys(sources).length) result.provenance = sources;
  if (validFingerprint(fingerprint)) result.fingerprint = fingerprint;
  if (Array.isArray(fingerprints)) result.fingerprints = [...new Set(fingerprints.filter(validFingerprint))].slice(0, 48);
  if (Array.isArray(manual)) result.manual = identificationFields.filter((field) => manual.includes(field));
  if (validCoverDataUrl(coverDataUrl)) result.coverDataUrl = coverDataUrl;
  if (editionPreference && typeof editionPreference.previousSlug === 'string' &&
      /^[a-z0-9-]{2,80}$/.test(editionPreference.previousSlug) &&
      typeof editionPreference.preferred === 'boolean' &&
      Number.isSafeInteger(editionPreference.updatedAt) && editionPreference.updatedAt >= 0) {
    result.editionPreference = {
      previousSlug: editionPreference.previousSlug,
      preferred: editionPreference.preferred,
      updatedAt: editionPreference.updatedAt,
    };
  }
  return result;
}

export function encodeIdentification(value: StoredComicIdentification | undefined): string | undefined {
  const clean = cleanIdentification(value);
  if (!clean) return;
  const { coverDataUrl: _cover, ...details } = clean;
  const encoded = JSON.stringify(details);
  return encoded.length <= MAX_DETAILS ? encoded : undefined;
}

export function decodeIdentification(value: unknown, coverDataUrl?: unknown): StoredComicIdentification | undefined {
  if (typeof value !== 'string' || value.length > MAX_DETAILS) return;
  try {
    const data: unknown = JSON.parse(value);
    if (!data || typeof data !== 'object') return;
    return cleanIdentification({ ...data, coverDataUrl });
  } catch {
    return undefined;
  }
}

function newerEditionPreference(
  previous: ComicEditionPreference | undefined,
  next: ComicEditionPreference | undefined,
) {
  if (!previous) return next;
  if (!next || next.previousSlug !== previous.previousSlug || next.updatedAt <= previous.updatedAt) return previous;
  return next;
}

/** Keep metadata when chapters are relinked or a later scan reports weaker evidence. */
export function mergeStoredIdentification(
  previous: StoredComicIdentification | undefined,
  incoming: StoredComicIdentification | undefined,
): StoredComicIdentification | undefined {
  const base = cleanIdentification(previous);
  const update = cleanIdentification(incoming);
  if (!base) return update;
  if (!update) return base;
  const metadata = { ...base.metadata };
  const provenance = { ...base.provenance };
  const manual = new Set([...base.manual ?? [], ...update.manual ?? []]);
  for (const field of identificationFields) {
    const received = update.metadata[field];
    const origin = update.provenance?.[field];
    const human = update.manual?.includes(field) || origin?.source === 'manual';
    const locked = base.manual?.includes(field) || provenance[field]?.source === 'manual';
    if (!human && (received === undefined || locked ||
        (metadata[field] !== undefined && (origin?.confidence ?? 0) <= (provenance[field]?.confidence ?? 0)))) continue;
    if (received === undefined) delete metadata[field];
    else Object.assign(metadata, { [field]: received });
    if (origin) provenance[field] = origin;
    else delete provenance[field];
  }
  const fingerprints = [...new Set([update.fingerprint, ...update.fingerprints ?? [], base.fingerprint,
    ...base.fingerprints ?? []].filter(validFingerprint))].slice(0, 48);
  return cleanIdentification({
    metadata, provenance, manual: [...manual], fingerprint: fingerprints[0], fingerprints,
    coverDataUrl: update.coverDataUrl ?? base.coverDataUrl,
    editionPreference: newerEditionPreference(base.editionPreference, update.editionPreference),
  });
}

export function metadataFromSeries(series: SeriesEntry): ComicIdentificationMetadata {
  return {
    title: series.english_title,
    author: series.original_author || undefined,
    publisher: series.source_publisher || undefined,
    description: series.description || undefined,
    language: series.language ? savedLanguage(series.language) : undefined,
    ...series.identification?.metadata,
  };
}

/** Relinking and reimporting cannot change an already confirmed manual edit. */
export function mergeImportedIdentification(previous: StoredComicIdentification | undefined, incoming: StoredComicIdentification | undefined) {
  if (!previous || !incoming) return mergeStoredIdentification(previous, incoming);
  const editable = (field: Field) => !previous.manual?.includes(field) && previous.provenance?.[field]?.source !== 'manual';
  const keys = identificationFields.filter(editable);
  const metadata = Object.fromEntries(keys.map((field) => [field, incoming.metadata[field]]));
  const provenance = Object.fromEntries(keys.map((field) => [field, incoming.provenance?.[field]]));
  return mergeStoredIdentification(previous, { ...incoming, metadata, provenance, manual: incoming.manual?.filter(editable) });
}

/** Older entries have no provenance. A lookup may fill gaps without changing any existing details. */
export function previewLibraryIdentification(
  series: SeriesEntry,
  suggestion: ComicIdentificationMetadata,
  source: IdentificationSource = 'catalogue',
  confidence = 0.8,
): SeriesEntry {
  const existing = metadataFromSeries(series);
  const current = series.identification;
  const inferred = Object.fromEntries(identificationFields.flatMap((field) => {
    const value = suggestion[field];
    if (value === undefined || value === '' || current?.manual?.includes(field) || current?.provenance?.[field]?.source === 'manual') return [];
    if (existing[field] !== undefined && existing[field] !== '' && existing[field] !== 'und' && !current?.provenance?.[field]) return [];
    if (JSON.stringify(existing[field]) === JSON.stringify(value)) return [];
    return [[field, value]];
  })) as ComicIdentificationMetadata;
  if (!Object.keys(inferred).length) return series;
  const provenance: Provenance = {};
  for (const field of identificationFields) if (inferred[field] !== undefined) provenance[field] = {
    source, confidence, ...(source === 'catalogue' && { provider: 'Wikidata' }),
  };
  const identification = mergeStoredIdentification(current, { metadata: inferred, provenance });
  if (JSON.stringify(identification?.metadata) === JSON.stringify(current?.metadata)) return series;
  return withIdentification(series, identification);
}

export function manualIdentification(series: SeriesEntry, changes: ComicIdentificationMetadata): StoredComicIdentification | undefined {
  const existing = metadataFromSeries(series);
  const changed = identificationFields.filter((field) => Object.hasOwn(changes, field) &&
    JSON.stringify(changes[field] || undefined) !== JSON.stringify(existing[field] || undefined));
  if (!changed.length) return series.identification;
  const provenance: Provenance = {};
  for (const field of changed) provenance[field] = { source: 'manual', confidence: 1 };
  const metadata = Object.fromEntries(changed.map((field) => [field, changes[field]])) as ComicIdentificationMetadata;
  return mergeStoredIdentification(series.identification, { metadata, manual: changed, provenance });
}

/** An accepted duplicate lookup changes details without replacing the stored file's identity. */
export function identifyExistingDuplicate(series: SeriesEntry, incoming: StoredComicIdentification): SeriesEntry {
  const existing = metadataFromSeries(series);
  const current = series.identification;
  const safe = (field: Field) => !current?.manual?.includes(field) && current?.provenance?.[field]?.source !== 'manual' &&
    (current?.provenance?.[field] || existing[field] === undefined || existing[field] === '' || existing[field] === 'und');
  const metadata = Object.fromEntries(identificationFields.filter(safe).map((field) => [field, incoming.metadata[field]]));
  const identification = mergeStoredIdentification(current, {
    metadata,
    provenance: incoming.provenance,
    manual: incoming.manual?.filter(safe),
  });
  return withIdentification(series, identification);
}

/** Mirror approved public-facing details without changing a comic or chapter ID. */
export function withIdentification(series: SeriesEntry, identification: StoredComicIdentification | undefined): SeriesEntry {
  const data = identification?.metadata;
  if (!data) return series;
  const title = data.title || series.english_title;
  return {
    ...series,
    identification,
    english_title: title,
    series_title: series.series_title === series.english_title ? title : series.series_title,
    series_title_kana: series.series_title_kana === series.english_title ? title : series.series_title_kana,
    original_author: data.author ?? series.original_author,
    source_publisher: data.publisher ?? series.source_publisher,
    description: data.description ?? series.description,
    language: savedLanguage(data.language) ?? series.language,
  };
}

export function librarySeriesItem(series: SeriesEntry, progress?: SeriesProgressRecord) {
  const metadata = metadataFromSeries(series);
  // A reader's own collections remain the organising authority for those comics.
  if (series.collection) metadata.series = undefined;
  if (series.identification?.manual?.includes('series')) metadata.alternativeTitles = [];
  return {
    id: series.series_slug,
    metadata,
    series,
    read: series.chapter_count > 0 && (progress?.readChapters.length ?? 0) >= series.chapter_count,
  };
}

export function seriesCover(series: SeriesEntry): string {
  const thumbnail = series.identification?.coverDataUrl;
  return validCoverDataUrl(thumbnail) ? thumbnail : series.cover_image_url;
}
