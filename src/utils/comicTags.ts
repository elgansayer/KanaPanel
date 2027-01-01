import type { SeriesEntry } from '../types/reader';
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

export const tagLabel = (code: string): string => {
  if (code.startsWith('language:')) return languageLabel(code.slice('language:'.length));
  return names[code] ? t(names[code]) : code;
};

export function cleanTags(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((id): id is string =>
    typeof id === 'string' && (COMIC_TAGS.includes(id) || languageTag(id.slice('language:'.length)) === id)
  ))];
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
  const [first, second] = [...votes].sort((a, b) => b[1] - a[1]);
  return { language: first && first[1] !== second?.[1] ? first[0] : undefined, tags: [...tags] };
}
