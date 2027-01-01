import { PAGE_IMAGE_FIELDS, type ChapterData, type ChapterSummary, type PanelData, type SeriesEntry, type SeriesManifest } from '../types/reader';
import { makeFirestoreSafeId } from '../utils/gigaviewer';
import { mainLanguage } from '../utils/comicLine';
import { UNKNOWN_LANGUAGE } from '../utils/languages';
import { cleanIdentification, mergeImportedIdentification, withIdentification, type StoredComicIdentification } from '../utils/libraryIdentification';
import { ALLOWED_RAW_IMAGE_EXTS, naturalCompareFilenames } from '../utils/pdfUploadHelper';
import { uploadChapterId } from '../utils/uploadSuggestions';
import { compareChapters } from '../utils/ordering';
import { DEVICE_PREFIX } from './devicePaths';

export interface ComicMeta {
  slug: string;
  title: string;
  author: string;
  chapterNumber: number;
  volume?: number;
  /** Where a processed comic came from. */
  sourceUrl?: string;
  identification?: StoredComicIdentification;
  coverImageUrl?: string;
  editionUploadToken?: string;
}

/** The list of chapters in a comic's folder. It also keeps what the app's list of comics shows. */
export interface ComicManifest extends SeriesManifest {
  original_author?: string;
  identification?: StoredComicIdentification;
  pageReplacementId?: string;
  editionUploadToken?: string;
  /** Language of the comic's text. Missing in comics from before 1.3.0, whose text is Japanese. */
  language?: string;
}

export type DeviceComics = Map<string, ComicManifest>;

/** Titles that differ only in letter case, letter width or spaces are the same comic. */
export function comicTitleKey(title: string): string {
  return title.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
}

/**
 * Folder name of a comic on this device; the same title always gives the same name. Letters that cannot
 * be in the name are kept apart by a hash, or "鬼滅の刃 10" and "進撃の巨人 10" would both be "10".
 */
export function comicSlug(title: string): string {
  const key = comicTitleKey(title);
  const ascii = key.replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48);
  if (ascii.length >= 2 && !/[^\x00-\x7f]/.test(key)) return ascii;
  return makeFirestoreSafeId(ascii.slice(0, 24).replace(/-+$/, '') || 'manga', key).replace('_', '-');
}

/** The folder a comic belongs in. Comics added by older versions keep the folder they have. */
export function folderFor(comics: DeviceComics, title: string, fileSlug = ''): string {
  if (fileSlug) return comicSlug(fileSlug); // The file's own slug, so adding a newer file updates the same comic
  const key = comicTitleKey(title);
  for (const [slug, comic] of comics) if (comicTitleKey(comic.series_title) === key) return slug;
  return comicSlug(title);
}

/** The title a comic was imported with, even after the reader renames its details. */
export function relinkTitle(manifest: SeriesManifest | null | undefined, series: SeriesEntry | null | undefined): string {
  return manifest?.series_title || series?.english_title || '';
}

export function safeSegment(value: string): string {
  return value.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80) || 'x';
}

export function isPageImage(name: string): boolean {
  return ALLOWED_RAW_IMAGE_EXTS.has(name.slice(name.lastIndexOf('.')).toLowerCase());
}

export function comicFolder(profileId: string, slug: string): string {
  return `${safeSegment(profileId)}/${safeSegment(slug)}`;
}

export const chapterIdFor = uploadChapterId;

/** Page order for picked images: `page_2.png` before `page_10.png`. */
export function sortPages<T extends { name: string }>(files: T[]): T[] {
  return [...files].sort((a, b) => naturalCompareFilenames(a.name, b.name));
}

/** A chapter that simply shows the picked pages, with no text recognition. */
export function buildPlainChapter(meta: ComicMeta, pageUrls: string[]): ChapterData {
  const chapterId = chapterIdFor(meta.chapterNumber, meta.volume);
  return {
    chapter_id: chapterId,
    chapter_number: meta.chapterNumber,
    title: `Chapter ${meta.chapterNumber}`,
    panel_split_mode: 'none',
    panels: pageUrls.map((url, i) => ({
      panel_id: `${chapterId}_p${String(i + 1).padStart(3, '0')}`,
      page_number: i + 1,
      panel_index: 1,
      image_url: url,
      alt: `${meta.title}, chapter ${meta.chapterNumber}, page ${i + 1}`,
      dialogues: [],
    })),
  };
}

/** Adds the chapter to the comic's manifest, replacing an earlier copy of the same chapter. */
export function mergeChapterIntoManifest(
  previous: ComicManifest | null,
  meta: ComicMeta,
  chapter: ChapterData,
  dataUrl: string
): ComicManifest {
  const summary: ChapterSummary = {
    chapter_id: chapter.chapter_id,
    chapter_number: chapter.chapter_number,
    title: chapter.title,
    title_kana: chapter.title_kana,
    panel_count: chapter.panels.length,
    data_url: dataUrl,
    has_spaced_kana: chapter.panels.some((p) => p.dialogues.length > 0),
  };
  const chapters = [
    ...(previous?.chapters ?? []).filter((c) => c.chapter_id !== summary.chapter_id),
    summary,
  ].sort(compareChapters);
  const identification = mergeImportedIdentification(previous?.identification, meta.identification);
  return {
    series_slug: meta.slug,
    english_title: meta.title,
    series_title: meta.title,
    series_title_kana: meta.title,
    cover_image_url: meta.coverImageUrl || previous?.cover_image_url || chapter.panels[0]?.image_url || '',
    original_author: meta.author || previous?.original_author,
    identification,
    source_url: meta.sourceUrl || previous?.source_url,
    language: mainLanguage(chapter.panels) ?? previous?.language,
    generated_at: new Date().toISOString(),
    pageReplacementId: previous?.pageReplacementId,
    editionUploadToken: previous?.editionUploadToken ?? meta.editionUploadToken,
    chapters,
  };
}

export function buildSeriesEntry(profileId: string, meta: ComicMeta, manifest: ComicManifest): SeriesEntry {
  return withIdentification({
    series_slug: meta.slug,
    english_title: meta.title,
    series_title: meta.title,
    series_title_kana: meta.title,
    cover_image_url: manifest.cover_image_url ?? '',
    source_site: 'On this device',
    start_url: meta.sourceUrl || manifest.source_url || '',
    manifest_url: `${DEVICE_PREFIX}${comicFolder(profileId, meta.slug)}/manifest.json`,
    chapter_count: manifest.chapters.length,
    source_type: 'uploaded',
    can_restore_pages: Boolean(manifest.pageReplacementId),
    is_custom: true,
    language: manifest.language ?? (manifest.chapters.some((c) => c.has_spaced_kana) ? undefined : UNKNOWN_LANGUAGE),
    original_author: meta.author || manifest.original_author,
  }, cleanIdentification(manifest.identification));
}

/** The number to offer for the next chapter of a comic. */
export function nextChapterNumber(chapters: { chapter_number: number }[]): number {
  return Math.min(9999, chapters.reduce((max, c) => Math.max(max, Math.floor(c.chapter_number)), 0) + 1);
}

function rewriteOriginalImages(panel: PanelData, rewrite: (url: string) => string | undefined): PanelData {
  for (const field of PAGE_IMAGE_FIELDS) {
    const url = panel[field];
    if (typeof url === 'string' && url) panel[field] = rewrite(url);
  }
  return panel;
}

/**
 * A chapter's pictures are always beside its `data.json`. Their saved addresses may be old, because a
 * comic moves into the account when the reader signs in.
 */
export function imagesBeside(dataUrl: string, chapter: ChapterData): ChapterData {
  if (!dataUrl.startsWith(DEVICE_PREFIX) || !Array.isArray(chapter.panels)) return chapter;
  const folder = dataUrl.slice(0, dataUrl.lastIndexOf('/') + 1);
  const beside = (url: string): string =>
    url.startsWith(DEVICE_PREFIX) ? folder + url.slice(url.lastIndexOf('/') + 1) : url;
  return {
    ...chapter,
    panels: chapter.panels.map((panel) => typeof panel?.image_url === 'string'
      ? rewriteOriginalImages({ ...panel, image_url: beside(panel.image_url) }, beside)
      : panel),
  };
}

/** Replaces image URLs with their saved copies. The reader's panel pictures are required. */
export function rewritePanelImages(chapter: ChapterData, saved: Map<string, string>): ChapterData {
  return {
    ...chapter,
    panels: chapter.panels.map((panel) => {
      const local = saved.get(panel.image_url);
      if (!local) throw new Error('A page image was not saved on this device.');
      return rewriteOriginalImages({ ...panel, image_url: local }, (url) => saved.get(url));
    }),
  };
}
