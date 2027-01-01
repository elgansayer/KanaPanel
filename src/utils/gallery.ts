import { cleanTags, galleryTopics } from './comicTags';
/**
 * KanaPanel's own free comics, which come with the website and with the phone app. `npm run gallery` draws
 * them, and writes `public/gallery/` and the list in `src/gallery.json`.
 */
import list from '../gallery.json';
import { GALLERY_PREFIX } from '../native/devicePaths';
import type { PublishedStory } from './publishedGallery';
import { menuLanguage, setStoryTexts, storyText } from '../i18n/messages';
import type { SeriesEntry } from '../types/reader';
import { isReadersLanguage, JAPANESE, languageName, UNKNOWN_LANGUAGE } from './languages';

const entries = (rows: typeof list, prefix: string): SeriesEntry[] => rows.map(({ slug, language, english, title, reading }) => ({
  series_slug: slug,
  english_title: english,
  series_title: title,
  series_title_kana: reading ?? title,
  cover_image_url: `${prefix}${slug}/panel_1.webp`,
  source_site: 'KanaPanel',
  start_url: '',
  manifest_url: `${prefix}${slug}/manifest.json`,
  chapter_count: 1,
  source_type: 'bundled',
  original_author: 'KanaPanel',
  language,
  is_gallery: true,
  ...galleryTopics(slug, language),
}));

export const GALLERY_COMICS: readonly SeriesEntry[] = entries(list, GALLERY_PREFIX);
const bundled = new Set(list.map(({ slug }) => slug));
let publishedTitles = new Set<string>();

export function onlineGallery(stories: PublishedStory[], language: string): SeriesEntry[] {
  const texts = new Map<string, string>();
  const comics = stories.flatMap(({ id, editions, texts: localized }) => {
    const fresh = editions.filter(({ slug }) => !bundled.has(slug));
    if (!fresh.length) return [];
    for (const [key, value] of Object.entries(localized)) texts.set(key, value);
    return entries(fresh, `/data/gallery/${id}/`);
  });
  publishedTitles = new Set(comics.map((comic) => comic.english_title));
  setStoryTexts(language, texts);
  return comics;
}

const OWN_TITLES = new Set(list.map(({ english }) => english));

/** A comic's title in the menus. KanaPanel's own comics have one in the language of the menus. */
export function comicName(title: string): string {
  if (!OWN_TITLES.has(title)) return publishedTitles.has(title) ? storyText(title) : title;
  return list.find(({ english, language }) => english === title && language === menuLanguage())?.title ?? storyText(title);
}

/** The language of a comic, or null when nobody knows it. Comics from before 1.3.0 are Japanese. */
export const seriesLanguage = (series: Pick<SeriesEntry, 'language'>): string | null =>
  series.language === UNKNOWN_LANGUAGE ? null : series.language || JAPANESE;

export function comicLanguageCodes(series: Pick<SeriesEntry, 'language' | 'tags'>): string[] {
  const primary = seriesLanguage(series);
  const additional = cleanTags(series.tags).flatMap((tag) => tag.startsWith('language:') ? [tag.slice(9)] : []);
  return [...new Set(primary ? [primary, ...additional] : additional)];
}

/** The languages of these comics, by name, with the reader's own one first. */
export function comicLanguages(series: ReadonlyArray<Pick<SeriesEntry, 'language' | 'tags'>>, reader: string): string[] {
  const languages = new Set(series.flatMap(comicLanguageCodes));
  const first = (code: string) => (isReadersLanguage(code, reader) ? 0 : 1);
  return [...languages].sort((a, b) => first(a) - first(b) || languageName(a).localeCompare(languageName(b), 'en'));
}

/** The comics in any selected language (empty for all) that have the words in their title, author or publisher. */
export function findComics(series: readonly SeriesEntry[], languages: readonly string[], words: string): SeriesEntry[] {
  const query = words.trim().normalize('NFKC').toLowerCase();
  return series.filter(
    (s) =>
      (!languages.length || comicLanguageCodes(s).some((language) => languages.includes(language))) &&
      [s.english_title, comicName(s.english_title), s.series_title, s.series_title_kana, s.source_site, s.original_author,
        s.source_publisher, s.created_by_name, s.identification?.metadata.series, s.identification?.metadata.isbn,
        ...(s.identification?.metadata.alternativeTitles ?? []), ...(s.identification?.metadata.artists ?? [])].some(
        (text) => (text ?? '').normalize('NFKC').toLowerCase().includes(query)
      )
  );
}

/** Put a reader's own shared uploads with their profile comics, showing only one copy when synced. */
export function partitionProfileComics(series: readonly SeriesEntry[], profileId: string): {
  mine: SeriesEntry[];
  shared: SeriesEntry[];
} {
  const privateSlugs = new Set(series.filter((item) => !item.is_gallery && !item.is_community).map((item) => item.series_slug));
  return {
    mine: series.filter((item) =>
      !item.is_gallery && (!item.is_community || (
        item.created_by_uid === profileId && !privateSlugs.has(item.account_slug ?? '')
      ))
    ),
    shared: series.filter((item) => item.is_community && item.created_by_uid !== profileId),
  };
}

/** Comics that the reader can read without a translation come first. */
export function readersLanguageFirst(series: readonly SeriesEntry[], reader: string): SeriesEntry[] {
  const order = comicLanguages(series, reader);
  const place = (s: SeriesEntry) => {
    const at = order.indexOf(seriesLanguage(s) ?? '');
    return at < 0 ? order.length : at;
  };
  return [...series].sort((a, b) => place(a) - place(b));
}
