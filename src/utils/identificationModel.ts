import type { SeriesEntry } from '../types/reader';
import { cleanLanguage } from './languages';

export interface ComicIdentificationMetadata {
  title?: string;
  alternativeTitles?: string[];
  author?: string;
  artists?: string[];
  series?: string;
  volume?: string;
  chapter?: string;
  edition?: string;
  publicationYear?: number;
  publicationDate?: string;
  publisher?: string;
  isbn?: string;
  language?: string;
  originalLanguage?: string;
  region?: string;
  direction?: 'ltr' | 'rtl' | 'vertical';
  pageCount?: number;
  description?: string;
  genres?: string[];
  tags?: string[];
  identifiers?: Record<string, string>;
}

export type IdentificationSource = 'filename' | 'folder' | 'pdf' | 'epub' | 'comicinfo' | 'mokuro' | 'kanapanel'
  | 'existing' | 'text' | 'catalogue' | 'ai' | 'manual';

export type IdentificationProvenance = Partial<Record<keyof ComicIdentificationMetadata, {
  source: IdentificationSource;
  confidence: number;
  provider?: string;
}>>;

interface IdentificationDetails {
  metadata: ComicIdentificationMetadata;
  provenance?: IdentificationProvenance;
  manual?: (keyof ComicIdentificationMetadata)[];
  fingerprint?: string;
  coverDataUrl?: string;
}

export interface LocalComicIdentification extends IdentificationDetails {
  provenance: IdentificationProvenance;
  fingerprint: string;
  cover?: Blob;
}

export function metadataText(value: unknown, limit = 250): string | undefined {
  const text = typeof value === 'string' ? value.replace(/[\p{Cc}\u202a-\u202e\u2066-\u2069]/gu, ' ').replace(/\s+/g, ' ').trim() : '';
  return text.slice(0, limit) || undefined;
}

export function compactMetadata(fields: ComicIdentificationMetadata): ComicIdentificationMetadata {
  return Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined &&
    value !== '' && (!Array.isArray(value) || value.length > 0))) as ComicIdentificationMetadata;
}

export function setEvidence(
  target: Pick<LocalComicIdentification, 'metadata' | 'provenance'>,
  fields: ComicIdentificationMetadata,
  source: IdentificationSource,
  confidence: number,
  provider?: string,
): void {
  for (const field of Object.keys(compactMetadata(fields)) as (keyof ComicIdentificationMetadata)[]) {
    if ((target.provenance[field]?.confidence ?? -1) >= confidence) continue;
    Object.assign(target.metadata, { [field]: fields[field] });
    target.provenance[field] = { source, confidence, ...(provider && { provider }) };
  }
}

/** Manual fields include explicitly cleared values, and every accepted value retains its own source. */
export function mergeComicIdentification<T extends IdentificationDetails>(
  base: T, incoming: IdentificationDetails,
): T {
  const metadata = { ...base.metadata };
  const provenance = { ...base.provenance };
  const manual = new Set([...(base.manual ?? []), ...(incoming.manual ?? [])]);
  for (const field of new Set([
    ...Object.keys(incoming.metadata) as (keyof ComicIdentificationMetadata)[], ...incoming.manual ?? [],
  ])) {
    const evidence = incoming.provenance?.[field];
    const previous = provenance[field];
    const isManualEdit = evidence?.source === 'manual' || incoming.manual?.includes(field);
    if (!isManualEdit && (manual.has(field) || previous?.source === 'manual')) continue;
    if (!isManualEdit && (previous?.confidence ?? -1) > (evidence?.confidence ?? 0)) continue;
    const value = incoming.metadata[field];
    if (value === undefined || value === '') delete metadata[field];
    else Object.assign(metadata, { [field]: value });
    if (isManualEdit) {
      provenance[field] = { source: 'manual', confidence: 1 };
      manual.add(field);
    } else if (evidence) provenance[field] = evidence;
    else delete provenance[field];
  }
  return {
    ...base,
    metadata,
    provenance,
    ...(manual.size ? { manual: [...manual] } : {}),
    ...(base.fingerprint || incoming.fingerprint ? { fingerprint: base.fingerprint || incoming.fingerprint } : {}),
    ...(incoming.coverDataUrl ? { coverDataUrl: incoming.coverDataUrl } : {}),
  };
}

export function metadataFromSeries(entry: SeriesEntry): ComicIdentificationMetadata {
  return compactMetadata({
    title: metadataText(entry.english_title) ?? metadataText(entry.series_title),
    alternativeTitles: entry.series_title && entry.series_title !== entry.english_title ? [entry.series_title] : undefined,
    author: metadataText(entry.original_author),
    series: metadataText(entry.collection),
    description: metadataText(entry.description, 3000),
    publisher: metadataText(entry.source_publisher),
    language: cleanLanguage(entry.language) ?? undefined,
    tags: entry.tags,
  });
}

const FLAGS = new Set([
  'au', 'br', 'ca', 'cn', 'de', 'es', 'fr', 'gb', 'hk', 'in', 'it', 'jp', 'kr', 'mx', 'ru', 'tw', 'uk', 'us',
]);
const NAME_LANGUAGES: Record<string, string> = {
  english: 'en', japanese: 'ja', español: 'es', spanish: 'es', português: 'pt', portuguese: 'pt',
  français: 'fr', french: 'fr', deutsch: 'de', german: 'de', arabic: 'ar', thai: 'th',
  korean: 'ko', chinese: 'zh', 日本語: 'ja', 한국어: 'ko', ไทย: 'th', العربية: 'ar', 中文: 'zh',
};

export function evidenceLanguage(value: unknown): string | undefined {
  if (typeof value !== 'string') return;
  return cleanLanguage(NAME_LANGUAGES[value.trim().toLowerCase()] ?? value) ?? undefined;
}

export function evidenceRegion(value: unknown): string | undefined {
  if (typeof value !== 'string') return;
  try { return new Intl.Locale(value.trim().replaceAll('_', '-')).region; }
  catch { return; }
}

export function directionFromMetadata(value: unknown): ComicIdentificationMetadata['direction'] {
  if (typeof value !== 'string') return;
  switch (value.toLowerCase().replace(/[^a-z]/g, '')) {
    case 'rtl': case 'righttoleft': case 'yesandrighttoleft': return 'rtl';
    case 'ltr': case 'lefttoright': return 'ltr';
    case 'vertical': case 'verticalscroll': case 'verticalscrolling': case 'scroll': return 'vertical';
  }
}

export function cleanIsbn(value: unknown): string | undefined {
  if (typeof value !== 'string') return;
  const code = value.replace(/^(?:urn:)?isbn(?:-1[03])?:?\s*/i, '').replace(/[\s-]/g, '').toUpperCase();
  if (/^(?:978|979)\d{10}$/.test(code)) {
    const sum = [...code].reduce((total, digit, index) => total + Number(digit) * (index % 2 ? 3 : 1), 0);
    if (sum % 10 === 0) return code;
  }
  if (/^\d{9}[\dX]$/.test(code) &&
    [...code].reduce((total, digit, index) => total + (digit === 'X' ? 10 : Number(digit)) * (10 - index), 0) % 11 === 0) {
    const base = '978' + code.slice(0, 9);
    const sum = [...base].reduce((total, digit, index) => total + Number(digit) * (index % 2 ? 3 : 1), 0);
    return base + ((10 - sum % 10) % 10);
  }
}

const DECIMAL_ZERO = [0x30, 0x660, 0x6f0, 0x966, 0x9e6, 0xe50, 0xff10];
export function normalizeDigits(value: string): string {
  return value.replace(/\p{Nd}/gu, (char) => {
    const point = char.codePointAt(0)!;
    const base = DECIMAL_ZERO.find((zero) => point >= zero && point <= zero + 9);
    return base === undefined ? char : String(point - base);
  });
}

export function ordinal(value: unknown): string | undefined {
  if (typeof value !== 'string' && typeof value !== 'number') return;
  const clean = normalizeDigits(String(value).normalize('NFKC').trim()).replace(/[–—〜～]/g, '-').replace(/[,٫]/g, '.');
  if (!/^\d{1,6}(?:\.\d{1,6})?(?:\s*-\s*\d{1,6}(?:\.\d{1,6})?)?$/.test(clean)) return;
  return clean.split('-').map((part) => part.trim().replace(/^0+(?=\d)/, '')).join('-');
}

const SUPPORTED_EXTENSION = /\.(?:kanapanel\.zip|cbz|zip|epub|pdf|mokuro|jpe?g|png|webp|gif|avif)$/i;
const NUMBER = String.raw`\d{1,6}(?:[.,٫]\d{1,6})?(?:\s*[-–—〜～]\s*\d{1,6}(?:[.,٫]\d{1,6})?)?`;
const VOLUME_PREFIX = 'vol(?:ume|umen)?|tome|tom|tomo|band|cilt|권|卷|巻|том|เล่ม|المجلد|جلد';
const CHAPTER_PREFIX = 'ch(?:apter)?|cap[ií]tulo|chapitre|kapitel|ตอน(?:ที่)?|الفصل|глава|hoofdstuk|b[oö]l[uü]m|episode|ep|章|話|话|화';

function namedNumber(stem: string, names: string): RegExpMatchArray | null {
  return stem.match(new RegExp(String.raw`(?:^|[\s#[(·:／\-])(?:\s*|\s*第)(?:${names})\.?\s*#?\s*(${NUMBER})(?=$|[^\p{L}\p{N}])`, 'iu'));
}

export function parseComicFilename(filename: string): ComicIdentificationMetadata {
  let stem = normalizeDigits(filename.split(/[\\/]/).pop()?.normalize('NFKC').replace(SUPPORTED_EXTENSION, '') ?? '')
    .replaceAll('_', ' ').replace(/\s+/g, ' ').trim();
  if (!stem || /^(?:(?:p(?:age)?|scan|img)[-.\s]*)?\d+(?:[-.\s]\d+)*$/i.test(stem)) return {};
  const details: ComicIdentificationMetadata = {};
  stem = stem.replace(/\s*[\[(]([^()[\]]{1,55})[\])]\s*/g, (whole, marker: string) => {
    const value = marker.trim();
    const lower = value.toLowerCase();
    if (/^(?:18|19|20|21)\d\d$/.test(value)) details.publicationYear = Number(value);
    else if (/^(?:omnibus|deluxe|collector'?s|special|digital|deluxe edition|collector'?s edition|special edition)$/i.test(value)) details.edition = value;
    else if (cleanIsbn(value)) details.isbn = cleanIsbn(value);
    else if (NAME_LANGUAGES[lower] || /^(?:[a-z]{2,3}[-_](?:[A-Z]{2}|\d{3}|[A-Z][a-z]{3})(?:[-_][A-Z]{2})?)$/.test(value)
      || /^(?:en|ja|ko|zh|yue|ar|th|es|pt|fr|de|it|ru|he|hi|vi|id|tl|nl|sv|tr|pl|uk|fi|cs|da|no|el|ms|bn|fa|ur)$/i.test(value)) {
      details.language = evidenceLanguage(value);
      details.region ??= evidenceRegion(value);
    } else if (FLAGS.has(lower)) details.region ??= value.toUpperCase();
    else if (/^(?:rtl|ltr|vertical)$/i.test(value)) details.direction = directionFromMetadata(value);
    else {
      const field = /^([\p{L} ]+):\s*(\S.+)$/iu.exec(value);
      const label = field?.[1].trim().toLowerCase();
      const content = metadataText(field?.[2]);
      const byline = /^(?:by|byline)\s+(\S.*)$/i.exec(value);
      if (byline) details.author = metadataText(byline[1]);
      else if (content && ['by', 'author', 'writer', '作者'].includes(label ?? '')) details.author = content;
      else if (content && ['artist', 'illustrator', 'art by', '作画', '作畫'].includes(label ?? '')) {
        details.artists = [...details.artists ?? [], content];
      } else if (content && ['alt', 'alternate title', 'aka', 'alternative title'].includes(label ?? '')) {
        details.alternativeTitles = [...details.alternativeTitles ?? [], content];
      } else if (content && label === 'edition') details.edition = content;
      else return whole;
    }
    return ' ';
  });
  const byline = stem.match(/\s+(?:by|par|por|von|โดย|بقلم|автор)\s+(.+)$/iu);
  if (byline && /\p{L}/u.test(byline[1])) {
    details.author ??= metadataText(byline[1]);
    stem = stem.slice(0, byline.index);
  }
  const cjkVolume = stem.match(new RegExp(String.raw`(?:第\s*)?(${NUMBER})\s*(?:巻|卷|권|集|冊|册)`, 'u'));
  const cjkChapter = stem.match(new RegExp(String.raw`(?:第\s*)?(${NUMBER})\s*(?:章|話|话|화|回|節|节)`, 'u'));
  const issue = stem.match(new RegExp(String.raw`(?:^|\s)#\s*(${NUMBER})(?=$|[^\p{L}\p{N}])`, 'u'));
  const compact = (prefix: string) => namedNumber(stem, prefix);
  const vol = cjkVolume ?? namedNumber(stem, VOLUME_PREFIX) ?? compact('v');
  const chapter = cjkChapter ?? namedNumber(stem, CHAPTER_PREFIX) ?? issue ?? compact('c');
  const omnibus = stem.match(new RegExp(String.raw`\b(omnibus|integral|intégrale|合集|合本)(?:\s+(${NUMBER}))?`, 'iu'));
  details.volume = ordinal(vol?.at(-1) ?? omnibus?.[2]);
  details.chapter = ordinal(chapter?.at(-1));
  details.edition ??= metadataText(omnibus?.[1]);
  const markers = [vol, chapter, omnibus].filter((item): item is RegExpMatchArray => Boolean(item && item.index !== undefined));
  const volumeStart = Math.min(...markers.map((match) => match.index!));
  const title = (Number.isFinite(volumeStart) ? stem.slice(0, volumeStart) || stem : stem)
    .replace(/^[\s_[-]+|[\s._:[(\-–—]+$/g, '').trim();
  const aliases = title.split(/\s+(?:=|\|)\s+/u).map((part) => metadataText(part)).filter((part): part is string => Boolean(part));
  details.title = aliases[0] ?? metadataText(stem);
  if (aliases.length > 1) details.alternativeTitles = [...new Set([...aliases.slice(1), ...details.alternativeTitles ?? []])];
  if (Number.isFinite(volumeStart) && volumeStart > 0) details.series = aliases[0];
  return compactMetadata(details);
}

// These scripts supply strong signals. Han, Latin, Cyrillic and Arabic-derived scripts require more evidence.
export function languageFromLocalText(samples: string[]): string | undefined {
  const text = samples.join(' ').slice(0, 8000);
  const editions: [string, RegExp][] = [
    ['ja', /[\p{Script=Hiragana}\p{Script=Katakana}]/gu], ['ko', /\p{Script=Hangul}/gu],
    ['th', /\p{Script=Thai}/gu], ['he', /\p{Script=Hebrew}/gu], ['el', /\p{Script=Greek}/gu],
    ['hy', /\p{Script=Armenian}/gu], ['ka', /\p{Script=Georgian}/gu], ['km', /\p{Script=Khmer}/gu],
    ['lo', /\p{Script=Lao}/gu], ['si', /\p{Script=Sinhala}/gu], ['gu', /\p{Script=Gujarati}/gu],
    ['ta', /\p{Script=Tamil}/gu], ['te', /\p{Script=Telugu}/gu], ['ml', /\p{Script=Malayalam}/gu],
  ];
  const ranked = editions.map(([code, script]) => ({ code, count: (text.match(script) ?? []).length }))
    .sort((a, b) => b.count - a.count);
  if (ranked[0].count >= 3 && ranked[0].count >= ranked[1].count * 4) return ranked[0].code;
  const arabicWords = text.match(/(?<!\p{L})(?:هذا|هذه|الذي|التي|ليست|لماذا|ماذا|هناك|ليس|أين)(?!\p{L})/gu);
  if (arabicWords && new Set(arabicWords).size >= 2) return 'ar';
}
