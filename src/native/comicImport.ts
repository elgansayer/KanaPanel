import type { ChapterData, ChapterSummary, SeriesEntry, SeriesManifest } from '../types/reader';
import { ALLOWED_RAW_IMAGE_EXTS, naturalCompareFilenames } from '../utils/pdfUploadHelper';
import { DEVICE_PREFIX } from './devicePaths';

export interface ComicMeta {
  slug: string;
  title: string;
  author: string;
  chapterNumber: number;
  /** Where a processed comic came from. */
  sourceUrl?: string;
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

export function chapterIdFor(chapterNumber: number): string {
  return `chapter_${String(chapterNumber).padStart(4, '0')}`;
}

/** Page order for picked images: `page_2.png` before `page_10.png`. */
export function sortPages<T extends { name: string }>(files: T[]): T[] {
  return [...files].sort((a, b) => naturalCompareFilenames(a.name, b.name));
}

/** A chapter that simply shows the picked pages, with no text recognition. */
export function buildPlainChapter(meta: ComicMeta, pageUrls: string[]): ChapterData {
  const chapterId = chapterIdFor(meta.chapterNumber);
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
  previous: SeriesManifest | null,
  meta: ComicMeta,
  chapter: ChapterData,
  dataUrl: string
): SeriesManifest {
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
  ].sort((a, b) => a.chapter_number - b.chapter_number);
  return {
    series_slug: meta.slug,
    english_title: meta.title,
    series_title: meta.title,
    series_title_kana: meta.title,
    cover_image_url: previous?.cover_image_url || chapter.panels[0]?.image_url || '',
    generated_at: new Date().toISOString(),
    chapters,
  };
}

export function buildSeriesEntry(profileId: string, meta: ComicMeta, manifest: SeriesManifest): SeriesEntry {
  return {
    series_slug: meta.slug,
    english_title: meta.title,
    series_title: meta.title,
    series_title_kana: meta.title,
    cover_image_url: manifest.cover_image_url ?? '',
    source_site: 'On this device',
    start_url: meta.sourceUrl ?? '',
    manifest_url: `${DEVICE_PREFIX}${comicFolder(profileId, meta.slug)}/manifest.json`,
    chapter_count: manifest.chapters.length,
    source_type: 'uploaded',
    is_custom: true,
    original_author: meta.author || undefined,
  };
}

/** Replaces server image URLs with their saved copies. Every image must have one. */
export function rewritePanelImages(chapter: ChapterData, saved: Map<string, string>): ChapterData {
  return {
    ...chapter,
    panels: chapter.panels.map((panel) => {
      const local = saved.get(panel.image_url);
      if (!local) throw new Error('A page image was not saved on this device.');
      return { ...panel, image_url: local };
    }),
  };
}
