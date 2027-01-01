import type { ChapterData, SeriesEntry } from '../types/reader';
import { msg, t } from '../i18n/messages';
import { cleanLanguage, JAPANESE, languageName } from './languages';
import { rubyReading } from './comicLine';
import { languageLabel } from '../i18n/languageNames';

const names: Record<string, string> = {
  cats: msg('Cats'),
  animals: msg('Animals'),
  cute: msg('Cute'),
  funny: msg('Funny'),
  adventure: msg('Adventure'),
  fantasy: msg('Fantasy'),
  friendship: msg('Friendship'),
  family: msg('Family'),
  food: msg('Food'),
  school: msg('School'),
  travel: msg('Travel'),
  everyday: msg('Everyday dialogue'),
  short: msg('Short read'),
  beginner: msg('Beginner-friendly'),
  comedy: msg('Comedy'),
  romance: msg('Romance'),
  horror: msg('Horror'),
  multilingual: msg('Multilingual'),
  intermediate: msg('Intermediate'),
  advanced: msg('Advanced'),
  'food-vocabulary': msg('Food vocabulary'),
  'transport-vocabulary': msg('Transport vocabulary'),
  'everyday-vocabulary': msg('Everyday vocabulary'),
  manga: msg('Manga'),
  webtoon: msg('Webtoon'),
  'comic-strip': msg('Comic strip'),
  'reading-rtl': msg('Right-to-left page progression'),
  'reading-ltr': msg('Left-to-right page progression'),
  'reading-vertical': msg('Vertical text orientation'),
  'reading-down': msg('Top-to-bottom page progression'),
  colour: msg('Colour'),
  monochrome: msg('Black and white'),
  'light-text': msg('Light text'),
  'dialogue-heavy': msg('Dialogue-heavy'),
  'moderate-text': msg('Moderate text'),
  'short-conversation': msg('Short conversations'),
  'large-text': msg('Large text'),
  furigana: msg('Furigana'),
  translations: msg('Translations'),
  romanisation: msg('Romanisation'),
};

export const COMIC_TAGS: readonly string[] = Object.keys(names);
export const MAX_CUSTOM_COMIC_TAGS = 20;
/** Enough room for every language currently offered in the reader. */
export const MAX_COMIC_LANGUAGE_TAGS = 303;

export function recognizedLanguage(code: unknown): string | undefined {
  const language = cleanLanguage(code);
  return language && languageName(language) !== language ? language : undefined;
}

export const languageTag = (code: unknown): string | undefined => {
  const language = recognizedLanguage(code);
  return language ? `language:${language}` : undefined;
};
export const uploadLanguageTags = (code: unknown): string[] => {
  const tag = languageTag(code);
  return tag ? [tag] : [];
};
export const autoUploadTags = (tags: unknown, suggestions: unknown, language: unknown): string[] =>
  cleanTags([
    ...(Array.isArray(tags) ? tags : []),
    ...(Array.isArray(suggestions) ? suggestions : []),
    ...uploadLanguageTags(language),
  ]);
/** Preserve saved reader choices and add only confident tags the reader has not dismissed. */
export function mergeAutoTags(existing: unknown, confident: unknown, removed: unknown): string[] {
  const dismissed = new Set(cleanTags(removed));
  return [...new Set([...cleanTags(existing), ...cleanTags(confident).filter((tag) => !dismissed.has(tag))])];
}

type ComicTagFields = Pick<SeriesEntry, 'tags' | 'tag_suggestions' | 'removed_tags'>;

/** Merge new evidence into the reader's latest choices without revisiting dismissals. */
export function mergeInferredTagFields(saved: ComicTagFields, inferred: { applied: string[]; suggestions: string[] }) {
  const removed_tags = cleanTags(saved.removed_tags);
  const tags = mergeAutoTags(saved.tags, inferred.applied, removed_tags);
  const tag_suggestions = cleanTags([...(saved.tag_suggestions ?? []), ...inferred.suggestions])
    .filter((tag) => !tags.includes(tag) && !removed_tags.includes(tag));
  return { tags, tag_suggestions, removed_tags };
}

/** Remember tags the reader removed or left unchecked during review. */
export function editTagCorrections(
  series: Pick<SeriesEntry, 'tags' | 'tag_suggestions' | 'removed_tags'>,
  selected: string[]
): string[] {
  return cleanTags([...(series.removed_tags ?? []), ...(series.tags ?? []), ...(series.tag_suggestions ?? [])])
    .filter((tag) => !selected.includes(tag) && !tag.startsWith('custom:'));
}

/** Only this fixed vocabulary can be persisted to shared listings and supplied by OCR. */
export function publicTagCodes(value: unknown): string[] {
  return cleanTags(value).filter((tag) => COMIC_TAGS.includes(tag));
}

export const tagLabel = (code: string): string => {
  if (code.startsWith('language:')) return languageLabel(code.slice('language:'.length));
  if (code.startsWith('custom:')) return code.slice('custom:'.length).replace(/-/g, ' ');
  return names[code] ? t(names[code]) : code;
};

/** Convert a reader-entered label into a bounded, stable custom tag. */
export function customTag(value: string): string | undefined {
  const slug = value.normalize('NFKC').trim().toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 40).replace(/-$/g, '');
  return slug ? `custom:${slug}` : undefined;
}

export function cleanTags(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((id): id is string =>
    typeof id === 'string' && (COMIC_TAGS.includes(id) || languageTag(id.slice('language:'.length)) === id ||
      (id.startsWith('custom:') && customTag(id.slice('custom:'.length)) === id))
  ))];
}

/** The account stores language separately. Language facets can be rebuilt when loading a comic. */
export function accountComicTags(value: unknown): string[] {
  return cleanTags(value).filter((tag) => COMIC_TAGS.includes(tag));
}

/** Store language and personal tags in private fields while keeping public tag codes fixed. */
export function serializeUserTagFields(tags: unknown, removed: unknown) {
  const selected = cleanTags(tags);
  const corrections = cleanTags(removed);
  const languageCodes = (values: string[]) => values.filter((tag) => tag.startsWith('language:'))
    .slice(0, MAX_COMIC_LANGUAGE_TAGS).map((tag) => tag.slice('language:'.length));
  return {
    tags: publicTagCodes(selected),
    customTags: selected.filter((tag) => tag.startsWith('custom:')).map((tag) => tag.slice('custom:'.length)),
    languageTags: languageCodes(selected),
    removedLanguageTags: languageCodes(corrections),
    tagCorrections: publicTagCodes(corrections),
  };
}

/** Rebuild the reader's full tag list from a private Firestore comic record. */
export function restoreUserTagFields(fields: Record<string, unknown>) {
  return {
    tags: cleanTags([
      ...(Array.isArray(fields.tags) ? fields.tags : []),
      ...(Array.isArray(fields.languageTags) ? fields.languageTags.filter((tag) => typeof tag === 'string').map((tag) => `language:${tag}`) : []),
      ...(Array.isArray(fields.customTags) ? fields.customTags.filter((tag) => typeof tag === 'string').map((tag) => `custom:${tag}`) : []),
    ]),
    removed_tags: cleanTags([
      ...(Array.isArray(fields.tagCorrections) ? fields.tagCorrections : []),
      ...(Array.isArray(fields.removedLanguageTags) ? fields.removedLanguageTags.filter((tag) => typeof tag === 'string').map((tag) => `language:${tag}`) : []),
    ]),
  };
}

// The same reading order applies to each translation. Start with greetings and counting.
const lessons = [
  'hello-cat', 'three-fish', 'red-blue', 'water-please', 'cat-in-box',
  'cat-clock', 'windy-day-cat', 'cat-goes-left', 'fish-shop', 'sleepy-cat',
];

const topics: Record<string, string[]> = {
  'rainy-day-cat': ['friendship'],
  'hungry-cat': ['food', 'funny'],
  'lost-hat': ['funny'],
  'hello-cat': ['friendship'],
  'three-fish': ['food', 'funny'],
  'red-blue': ['friendship'],
  'water-please': ['friendship'],
  'cat-in-box': ['funny'],
  'cat-clock': ['food'],
  'windy-day-cat': ['friendship'],
  'cat-goes-left': ['food'],
  'fish-shop': ['food', 'funny'],
  'sleepy-cat': ['food', 'funny'],
  'mountain-camping-cat': ['adventure', 'travel'],
  'cafe-cat': ['food', 'funny'],
};

export function galleryTopics(slug: string, language: string) {
  const story = slug.slice('free-'.length, -language.length - 1);
  const extra = topics[story];
  if (!extra) return {};
  const position = lessons.indexOf(story);
  const tags = ['cats', 'animals', 'cute', 'short', 'everyday', ...extra];
  if (position < 0) return { tags };
  return { tags: [...tags, 'beginner'], collection: msg('Start with cats'), collection_order: position + 1 };
}

export const comicTags = (comic: Pick<SeriesEntry, 'tags' | 'tag_suggestions'>) => cleanTags(comic.tags ?? comic.tag_suggestions);

/** Rank available comics by the number of applied tags they share, keeping library order for ties. */
export function similarComics(comic: SeriesEntry, available: readonly SeriesEntry[]): SeriesEntry[] {
  const tags = new Set(cleanTags(comic.tags));
  if (!tags.size) return [];

  return available.flatMap((candidate) => {
    if (candidate.series_slug === comic.series_slug) return [];
    const shared = cleanTags(candidate.tags).filter((tag) => tags.has(tag)).length;
    return shared ? [{ candidate, shared }] : [];
  }).sort((a, b) => b.shared - a.shared).map(({ candidate }) => candidate);
}

export function collectionName(comic: SeriesEntry): string {
  const name = comic.collection?.trim() ?? '';
  return comic.is_gallery ? t(name) : name;
}

// A reader's collection should never include somebody else's identically named submissions.
export function collectionKey(comic: SeriesEntry, profileId = ''): string {
  const name = comic.collection?.trim();
  if (!name) return '';
  const own = !comic.is_community || comic.created_by_uid === profileId;
  const owner = comic.is_gallery ? 'gallery' : own ? 'mine' : 'shared:' + comic.created_by_uid;
  return JSON.stringify([owner, name]);
}

export const COMIC_READING_LEVELS = ['beginner', 'intermediate', 'advanced'] as const;
type ReadingLevel = (typeof COMIC_READING_LEVELS)[number];

/** Applied reader choices take priority over a single, undismissed estimate. */
export function comicReadingLevel(comic: SeriesEntry): ReadingLevel | undefined {
  const tags = cleanTags(comic.tags);
  const applied = COMIC_READING_LEVELS.filter((level) => tags.includes(level));
  if (applied.length) return applied.length === 1 ? applied[0] : undefined;
  const hints = cleanTags(comic.tag_suggestions);
  const removed = cleanTags(comic.removed_tags);
  const estimated = COMIC_READING_LEVELS.filter((level) => hints.includes(level) && !removed.includes(level));
  return estimated.length === 1 ? estimated[0] : undefined;
}

export function filterByTopics(comics: SeriesEntry[], tags: string[], collection: string, profileId = ''): SeriesEntry[] {
  if (!tags.length && !collection) return comics;
  const isDifficulty = (tag: string) => COMIC_READING_LEVELS.some((level) => level === tag);
  const topics = tags.filter((tag) => !isDifficulty(tag));
  const difficulties = tags.filter(isDifficulty);
  const matches = comics.filter((comic) => {
    if (collection && collectionKey(comic, profileId) !== collection) return false;
    const assigned = comicTags(comic);
    if (!topics.every((tag) => assigned.includes(tag))) return false;
    if (!difficulties.length) return true;
    const applied = cleanTags(comic.tags);
    const level = comicReadingLevel(comic);
    return difficulties.every((tag) => applied.includes(tag) || level === tag);
  });
  if (collection) matches.sort((a, b) => (a.collection_order || Infinity) - (b.collection_order || Infinity));
  return matches;
}

/** Prefer OCR language codes. Only infer an unlabelled line from distinctive script or several words. */
function evidenceLanguage(line: { original_jp?: string; lang?: string; ocr_lang?: string }): string | undefined {
  const text = line.original_jp?.trim();
  if (!text || !/\p{L}/u.test(text)) return undefined;
  const language = line.ocr_lang ?? line.lang;
  if (language && language !== 'und') return recognizedLanguage(language);
  if (/[ぁ-ヿ]/u.test(text)) return 'ja';
  if (/[가-힣]/u.test(text)) return 'ko';
  if (/\p{Script=Thai}/u.test(text)) return 'th';
  if (/[א-ת]/u.test(text)) return 'he';
  return new Set(text.toLowerCase().match(/\b(the|and|you|this|that|are|with|have|what|your)\b/g)).size >= 2 ? 'en' : undefined;
}

export function uploadHints(title: string, panels: readonly { dialogues: readonly { original_jp?: string; lang?: string; ocr_lang?: string }[] }[]) {
  const votes = new Map<string, number>();
  const tags = new Set<string>();
  const topics: Array<[string, RegExp]> = [
    ['cats', /\b(?:cats?|kittens?|gatos?|chats?)\b|猫|ねこ|고양이/iu],
    ['school', /\b(?:classroom|school|escuela|école)\b|学校|학교/iu],
    ['food', /\b(?:cooking|recipe|restaurant|kitchen|receta|cuisine)\b|料理|レストラン|요리/iu],
    ['fantasy', /\b(?:dragons?|wizards?|witches|魔法)\b|魔法|ドラゴン/iu],
    ['travel', /\b(?:travel|journey|voyage|viaje)\b|旅行|여행/iu],
    ['comedy', /\b(?:comedy|funny|joke|laugh)\b|コメディ|おもしろ|웃긴/iu],
    ['adventure', /\b(?:adventures?|aventuras?|expedition|quest)\b|冒険|모험|ผจญภัย|مغامرة/iu],
    ['romance', /\b(?:romance|romantic|恋愛)\b|恋愛|ロマンス|로맨스/iu],
    ['horror', /\b(?:horror|scary|ghost|haunted)\b|ホラー|幽霊|怖い/iu],
    ['friendship', /\b(?:friendship|friends?)\b|友情|友だち|친구/iu],
    ['family', /\b(?:family|mother|father|sister|brother)\b|家族|母|父/iu],
    ['food-vocabulary', /\b(?:food|meal|cook|recipe|menu|eat)\b|食べ|料理|ごはん|อาหาร|مطعم/iu],
    ['transport-vocabulary', /\b(?:train|bus|station|bicycle|travel)\b|電車|バス|駅|รถไฟ|قطار/iu],
  ];
  const hits = new Map<string, number>();
  const inspect = (text: string, weight: number) => {
    for (const [tag, pattern] of topics) {
      if (!pattern.test(text)) continue;
      const n = (hits.get(tag) ?? 0) + weight;
      hits.set(tag, n);
      if (n >= 2) tags.add(tag);
    }
  };
  inspect(title, 2);
  for (const panel of panels) for (const line of panel.dialogues) {
    const text = line.original_jp ?? '';
    inspect(text, 1);
    const code = evidenceLanguage(line);
    if (code) votes.set(code, (votes.get(code) ?? 0) + 1);
  }
  if (tags.has('cats')) tags.add('animals');
  for (const [tag, pattern] of [
    ['manga', /\bmanga\b/iu], ['webtoon', /\bweb ?toon\b/iu], ['comic-strip', /\bcomic strip\b/iu],
  ] as const) if (pattern.test(title)) tags.add(tag);
  const [first, second] = [...votes].sort((a, b) => b[1] - a[1]);
  return { language: first && first[1] !== second?.[1] ? first[0] : undefined, tags: [...tags] };
}

type TaggingLine = Pick<ChapterData['panels'][number]['dialogues'][number], 'original_jp' | 'lang' | 'ocr_lang'> & {
  vertical?: boolean;
  hasRomanisation?: boolean;
  hasTranslation?: boolean;
  hasFurigana?: boolean;
  tokens?: ChapterData['panels'][number]['dialogues'][number]['tokens'];
};

export function hasFuriganaForTagging(line: TaggingLine): boolean {
  if (line.lang && cleanLanguage(line.lang) !== JAPANESE) return false;
  return Boolean(line.hasFurigana || line.tokens?.some((token) =>
    token.surface && line.original_jp?.includes(token.surface) && rubyReading(token.surface, token.kana)
  ));
}

type TaggingChapter = Pick<ChapterData, 'chapter_id' | 'tag_suggestions' | 'tag_confidence' | 'panel_order'> & {
  panels: readonly { dialogues: readonly TaggingLine[] }[];
};

export function computeUploadTagging(series: Pick<SeriesEntry, 'english_title' | 'language'>, chapters: readonly TaggingChapter[]) {
  const hints = uploadHints(series.english_title, chapters.flatMap((chapter) => chapter.panels));
  return { hints, inferred: inferTags(series, chapters, hints) };
}

export function inferTags(
  series: Pick<SeriesEntry, 'english_title' | 'language'>,
  chapters: readonly TaggingChapter[],
  hints = uploadHints(series.english_title, chapters.flatMap((chapter) => chapter.panels))
): { applied: string[]; suggestions: string[] } {
  const evidence = new Map<string, number>();
  const confidence = new Map<string, number>();
  for (const chapter of chapters) {
    const seen = publicTagCodes(chapter.tag_suggestions);
    for (const tag of seen) evidence.set(tag, (evidence.get(tag) ?? 0) + 1);
    for (const [tag, score] of Object.entries(chapter.tag_confidence ?? {})) {
      if (COMIC_TAGS.includes(tag) && Number.isFinite(score) && score >= 0.55 && score <= 1) {
        confidence.set(tag, Math.max(confidence.get(tag) ?? 0, score));
      }
    }
  }
  const recurring = Math.max(2, Math.ceil(chapters.length / 2));
  const suggestions = new Set([...hints.tags, ...evidence.keys(), ...confidence.keys()]);
  const titleTags = new Set(uploadHints(series.english_title, []).tags.filter((tag) => tag !== 'animals'));
  const applied = new Set([...suggestions].filter((tag) =>
    (evidence.get(tag) ?? 0) >= recurring || (confidence.get(tag) ?? 0) >= 0.8 || titleTags.has(tag)
  ));
  const panels = chapters.flatMap((chapter) => chapter.panels);
  const lines = panels.flatMap((panel) => panel.dialogues).filter((line) => line.original_jp?.trim());
  const languages = new Map<string, number>();
  for (const line of lines) {
    const language = evidenceLanguage(line);
    if (language) languages.set(language, (languages.get(language) ?? 0) + 1);
  }
  if (!languages.size && series.language && series.language !== 'und') {
    const language = recognizedLanguage(series.language);
    if (language) languages.set(language, 0);
  }
  if (languages.size > 1) suggestions.add('multilingual');
  if ([...languages.values()].filter((count) => count >= 2).length > 1) applied.add('multilingual');
  if (lines.some((line) => line.vertical)) applied.add('reading-vertical');
  if (lines.some(hasFuriganaForTagging)) applied.add('furigana');
  if (lines.some((line) => line.hasTranslation || ('translation_en' in line && line.translation_en) ||
    ('translations' in line && line.translations && Object.values(line.translations).some(Boolean)))) applied.add('translations');
  if (lines.some((line) => line.hasRomanisation || ('romaji' in line && line.romaji))) applied.add('romanisation');
  if (lines.length >= 4) {
    const segmenters = new Map<string | undefined, Intl.Segmenter>();
    const words = lines.map((line) => {
      const text = line.original_jp.trim();
      const language = evidenceLanguage(line);
      try {
        let segmenter = segmenters.get(language);
        if (!segmenter) {
          segmenter = new Intl.Segmenter(language, { granularity: 'word' });
          segmenters.set(language, segmenter);
        }
        return [...segmenter.segment(text)].filter((part) => part.isWordLike).length;
      } catch {
        return text.split(/\s+/u).filter(Boolean).length;
      }
    });
    const short = words.filter((count) => count > 0 && count <= 8).length / words.length;
    const long = words.filter((count) => count >= 18).length / words.length;
    if (short >= 0.8) suggestions.add('beginner');
    else if (long >= 0.6) suggestions.add('advanced');
    else suggestions.add('intermediate');
    if (short >= 0.8) {
      suggestions.add('short-conversation');
      suggestions.add('everyday-vocabulary');
    }
    const wordsPerPanel = words.reduce((total, count) => total + count, 0) / panels.length;
    suggestions.add(wordsPerPanel <= 8 ? 'light-text' : wordsPerPanel >= 24 ? 'dialogue-heavy' : 'moderate-text');
  }
  for (const language of languages.keys()) {
    const tag = languageTag(language);
    if (tag) applied.add(tag);
  }
  const pageProgressions = ['reading-rtl', 'reading-ltr', 'reading-down'];
  const pageOrders = new Set(chapters.flatMap(({ panel_order }) =>
    panel_order === 'ltr' ? ['reading-ltr'] : panel_order === 'rtl' ? ['reading-rtl'] : []
  ));
  if (pageOrders.size) {
    for (const tag of pageProgressions) if (applied.delete(tag)) suggestions.add(tag);
    for (const tag of pageOrders) {
      if (pageOrders.size === 1) applied.add(tag);
      else suggestions.add(tag);
    }
  }
  for (const exclusive of [
    ['beginner', 'intermediate', 'advanced'],
    pageProgressions,
    ['manga', 'webtoon', 'comic-strip'],
    ['colour', 'monochrome'],
    ['light-text', 'moderate-text', 'dialogue-heavy'],
  ]) {
    const candidates = exclusive.filter((tag) => applied.has(tag));
    if (candidates.length < 2) continue;
    const scored = candidates.map((tag) => ({ tag, score: confidence.get(tag) ?? 0, count: evidence.get(tag) ?? 0 }))
      .sort((a, b) => b.score - a.score || b.count - a.count);
    const [first, second] = scored;
    const winner = first.score === second.score && first.count === second.count ? undefined : first.tag;
    for (const { tag } of scored) if (tag !== winner) {
      applied.delete(tag);
      suggestions.add(tag);
    }
  }
  for (const tag of applied) suggestions.delete(tag);
  return { applied: cleanTags([...applied]), suggestions: cleanTags([...suggestions]) };
}
