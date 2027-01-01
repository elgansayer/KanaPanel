import type { ChapterData, SeriesEntry } from '../types/reader';
import { msg, t } from '../i18n/messages';
import { cleanLanguage } from './languages';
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
export const languageTag = (code: unknown): string | undefined => {
  const language = cleanLanguage(code);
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
  return cleanTags([...(Array.isArray(existing) ? existing : []), ...(Array.isArray(confident) ? confident.filter((tag) => !dismissed.has(tag)) : [])]);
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

/** Store language and personal tags in private fields while keeping public tag codes fixed. */
export function serializeUserTagFields(tags: unknown, removed: unknown) {
  const selected = cleanTags(tags);
  const corrections = cleanTags(removed);
  return {
    tags: selected.filter((tag) => !tag.startsWith('custom:') && !tag.startsWith('language:')),
    customTags: selected.filter((tag) => tag.startsWith('custom:')).map((tag) => tag.slice('custom:'.length)),
    languageTags: selected.filter((tag) => tag.startsWith('language:')).map((tag) => tag.slice('language:'.length)),
    removedLanguageTags: corrections.filter((tag) => tag.startsWith('language:')).map((tag) => tag.slice('language:'.length)),
    tagCorrections: corrections.filter((tag) => !tag.startsWith('language:') && !tag.startsWith('custom:')),
  };
}

/** Rebuild the reader's full tag list from a private Firestore comic record. */
export function restoreUserTagFields(fields: Record<string, unknown>) {
  return {
    tags: cleanTags([
      ...(Array.isArray(fields.tags) ? fields.tags : []),
      ...(Array.isArray(fields.languageTags) ? fields.languageTags.map((tag) => `language:${String(tag)}`) : []),
      ...(Array.isArray(fields.customTags) ? fields.customTags.map((tag) => `custom:${String(tag)}`) : []),
    ]),
    removed_tags: cleanTags([
      ...(Array.isArray(fields.tagCorrections) ? fields.tagCorrections : []),
      ...(Array.isArray(fields.removedLanguageTags) ? fields.removedLanguageTags.map((tag) => `language:${String(tag)}`) : []),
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

export function filterByTopics(comics: SeriesEntry[], tags: string[], collection: string, profileId = ''): SeriesEntry[] {
  if (!tags.length && !collection) return comics;
  const matches = comics.filter((comic) => {
    if (collection && collectionKey(comic, profileId) !== collection) return false;
    const assigned = comicTags(comic);
    return tags.every((tag) => assigned.includes(tag));
  });
  if (collection) matches.sort((a, b) => (a.collection_order || Infinity) - (b.collection_order || Infinity));
  return matches;
}

/** Prefer OCR language codes. Only infer an unlabelled line from distinctive script or several words. */
export function uploadHints(title: string, panels: readonly { dialogues: readonly { original_jp?: string; lang?: string }[] }[]) {
  const votes = new Map<string, number>();
  const tags = new Set<string>();
  const topics: Array<[string, RegExp]> = [
    ['cats', /\b(?:cats?|kittens?|gatos?|chats?)\b|猫|ねこ|고양이/iu],
    ['school', /\b(?:classroom|school|escuela|école)\b|学校|학교/iu],
    ['food', /\b(?:cooking|recipe|restaurant|kitchen|receta|cuisine)\b|料理|レストラン|요리/iu],
    ['fantasy', /\b(?:dragons?|wizards?|witches|魔法)\b|魔法|ドラゴン/iu],
    ['travel', /\b(?:travel|journey|voyage|viaje)\b|旅行|여행/iu],
    ['comedy', /\b(?:comedy|funny|joke|laugh)\b|コメディ|おもしろ|웃긴/iu],
    ['romance', /\b(?:romance|romantic|恋愛)\b|恋愛|ロマンス|로맨스/iu],
    ['horror', /\b(?:horror|scary|ghost|haunted)\b|ホラー|幽霊|怖い/iu],
    ['friendship', /\b(?:friendship|friends?)\b|友情|友だち|친구/iu],
    ['family', /\b(?:family|mother|father|sister|brother)\b|家族|母|父/iu],
    ['food-vocabulary', /\b(?:food|meal|cook|recipe|menu|eat)\b|食べ|料理|ごはん/iu],
    ['transport-vocabulary', /\b(?:train|bus|station|bicycle|travel)\b|電車|バス|駅/iu],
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
    const code = line.lang && line.lang !== 'und' ? line.lang :
      /[ぁ-ヿ]/u.test(text) ? 'ja' : /[가-힣]/u.test(text) ? 'ko' :
      /[ก-๛]/u.test(text) ? 'th' : /[א-ת]/u.test(text) ? 'he' :
      new Set(text.toLowerCase().match(/\b(the|and|you|this|that|are|with|have|what|your)\b/g)).size >= 2 ? 'en' : '';
    if (code) votes.set(code, (votes.get(code) ?? 0) + 1);
  }
  if (tags.has('cats')) tags.add('animals');
  const titleLower = title.toLocaleLowerCase();
  for (const [tag, pattern] of [
    ['manga', /\bmanga\b/iu], ['webtoon', /\bweb ?toon\b/iu], ['comic-strip', /\bcomic strip\b/iu],
  ] as const) if (pattern.test(title)) tags.add(tag);
  const lines = panels.flatMap((panel) => panel.dialogues).map((line) => line.original_jp ?? '').filter(Boolean);
  const shortLines = lines.filter((line) => line.trim().split(/\s+/u).length <= 8).length;
  if (lines.length >= 4 && shortLines / lines.length >= 0.8) tags.add('short-conversation');
  const [first, second] = [...votes].sort((a, b) => b[1] - a[1]);
  return { language: first && first[1] !== second?.[1] ? first[0] : undefined, tags: [...tags] };
}

export function inferTags(series: SeriesEntry, chapters: ChapterData[]): { applied: string[]; suggestions: string[] } {
  const hints = uploadHints(series.english_title, chapters.flatMap((chapter) => chapter.panels));
  const evidence = new Map<string, number>();
  const confidence = new Map<string, number>();
  for (const chapter of chapters) {
    const seen = new Set(chapter.tag_suggestions ?? []);
    for (const tag of seen) evidence.set(tag, (evidence.get(tag) ?? 0) + 1);
    for (const [tag, score] of Object.entries(chapter.tag_confidence ?? {})) confidence.set(tag, Math.max(confidence.get(tag) ?? 0, score));
  }
  const recurring = Math.max(2, Math.ceil(chapters.length / 2));
  const applied = new Set([...hints.tags, ...[...evidence].filter(([, count]) => count >= recurring).map(([tag]) => tag), ...[...confidence].filter(([, score]) => score >= 0.8).map(([tag]) => tag)].filter((tag) =>
    (evidence.get(tag) ?? 0) >= recurring || (confidence.get(tag) ?? 0) >= 0.8 ||
    (tag === 'school' || tag === 'food' || tag === 'cats' || tag === 'manga' || tag === 'webtoon') && new RegExp(`\\b${tag}\\b`, 'iu').test(series.english_title)
  ));
  const suggestions = new Set([...hints.tags, ...chapters.flatMap((chapter) => chapter.tag_suggestions ?? [])]);
  for (const tag of applied) suggestions.delete(tag);
  const languages = new Set(chapters.flatMap((chapter) => chapter.panels.flatMap((panel) => panel.dialogues
    .map((line) => cleanLanguage(line.lang)).filter((language): language is string => Boolean(language)))));
  if (!languages.size && series.language && series.language !== 'und') {
    const language = cleanLanguage(series.language);
    if (language) languages.add(language);
  }
  if (languages.size > 1) suggestions.add('multilingual');
  const dialogueLines = chapters.flatMap((chapter) => chapter.panels.flatMap((panel) => panel.dialogues));
  const textLines = dialogueLines.map((line) => ({ text: line.original_jp.trim(), language: line.lang })).filter((line) => line.text);
  if (textLines.length >= 4) {
    const words = textLines.map(({ text, language }) => {
      try {
        const segmenter = new Intl.Segmenter(language, { granularity: 'word' });
        return [...segmenter.segment(text)].filter((part) => part.isWordLike).length;
      } catch {
        return text.split(/\s+/u).filter(Boolean).length;
      }
    });
    const short = words.filter((count) => count <= 8).length / words.length;
    const long = words.filter((count) => count >= 18).length / words.length;
    if (short >= 0.8) suggestions.add('beginner');
    else if (long >= 0.6) suggestions.add('advanced');
    else suggestions.add('intermediate');
    if (short >= 0.8) suggestions.add('short-conversation');
    else if (long >= 0.6) suggestions.add('dialogue-heavy');
    else suggestions.add('moderate-text');
  }
  for (const language of languages) {
    const tag = languageTag(language);
    if (tag) applied.add(tag);
  }
  for (const exclusive of [
    ['beginner', 'intermediate', 'advanced'],
    ['reading-rtl', 'reading-ltr'],
    ['colour', 'monochrome'],
    ['light-text', 'moderate-text', 'dialogue-heavy'],
  ]) {
    const candidates = exclusive.filter((tag) => applied.has(tag));
    if (candidates.length < 2) continue;
    const scored = candidates.map((tag) => ({ tag, score: confidence.get(tag) ?? evidence.get(tag) ?? 0 }));
    const highest = Math.max(...scored.map(({ score }) => score));
    const winners = scored.filter(({ score }) => score === highest);
    if (winners.length === 1) {
      for (const { tag } of scored) if (tag !== winners[0].tag) {
        applied.delete(tag);
        suggestions.add(tag);
      }
    } else {
      for (const { tag } of scored) {
        applied.delete(tag);
        suggestions.add(tag);
      }
    }
  }
  return { applied: cleanTags([...applied]), suggestions: cleanTags([...suggestions]) };
}
