import { strToU8, zipSync } from 'fflate';
import type { ChapterData } from '../types/reader';

/** Packages one offline OCR chapter in KanaPanel's processed comic ZIP format. */
export async function buildLocalOcrExport(
  details: { slug: string; title: string; seriesTitle: string; author: string; sourceUrl: string },
  chapter: ChapterData,
  imagePaths: string[],
  pages: File[],
): Promise<Uint8Array<ArrayBuffer>> {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(details.slug)) throw new Error('The offline comic name is invalid.');
  if (!chapter.chapter_id || chapter.chapter_number < 1 || pages.length !== imagePaths.length || pages.length !== chapter.panels.length) {
    throw new Error('The offline comic is missing a page.');
  }
  const folder = details.slug;
  const chapterFolder = `${folder}/${chapter.chapter_id}`;
  const files: Record<string, Uint8Array> = {
    [`${folder}/manifest.json`]: strToU8(JSON.stringify({
      format_version: 1,
      series_slug: details.slug,
      series_title: details.seriesTitle,
      series_title_kana: details.seriesTitle,
      english_title: details.title,
      original_author: details.author,
      source_url: details.sourceUrl,
      chapters: [{ chapter_id: chapter.chapter_id, chapter_number: chapter.chapter_number, title: chapter.title, panel_count: chapter.panels.length }],
    })),
    [`${chapterFolder}/data.json`]: strToU8(JSON.stringify({ ...chapter, format_version: 1 })),
  };
  for (const [index, file] of pages.entries()) {
    const imageName = imagePaths[index].split('/').pop();
    if (!imageName || imageName !== chapter.panels[index].image_url.split('/').pop()) throw new Error('The offline comic image path is invalid.');
    files[`${chapterFolder}/${imageName}`] = new Uint8Array(await file.arrayBuffer());
  }
  return zipSync(files);
}
