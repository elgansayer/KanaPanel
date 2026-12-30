import type { SeriesEntry } from '../types/reader';
import { msg, t } from '../i18n/messages';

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
export const tagLabel = (code: string): string => t(names[code]);

export function cleanTags(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((id): id is string => COMIC_TAGS.includes(id)))];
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

export const comicTags = (comic: SeriesEntry) => cleanTags(comic.tags);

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
