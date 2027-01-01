import type { ChapterData, DialogueEntry, NormalizedBox2D, PanelData } from '../types/reader';
import { chapterIdFor, comicSlug } from '../native/comicImport';
import { UNKNOWN_LANGUAGE } from './languages';
import { normalizeBox2d } from './panelSplitter';
import type { ComicFileEntry, ComicImageSource, ProcessedComic } from './processedComic';

/**
 * Reader for the .mokuro JSON format written by kha-white/mokuro.
 *
 * Schema source (master, commit 9f79b1281066f953ec6e5d1e7086c401fa8da159):
 * https://github.com/kha-white/mokuro/blob/master/mokuro/mokuro_generator.py
 * https://github.com/kha-white/mokuro/blob/master/mokuro/manga_page_ocr.py
 *
 * A .mokuro file has `version`, `title`, `title_uuid`, `volume`, `volume_uuid` and `pages`.
 * Each page has `img_path`, `img_width`, `img_height` and `blocks`. Each block has a pixel
 * `box` [x1, y1, x2, y2], `vertical`, `font_size`, `lines_coords` and `lines` (strings).
 * The parser also accepts a line written as `{ text }`, which older or converted files may use.
 */

export type MokuroBox = [number, number, number, number];
export type MokuroPageStatus = 'matched' | 'mismatched' | 'missing' | 'duplicate';

export interface MokuroMeta {
  version: string;
  title: string;
  titleUuid: string;
  volume: string;
  volumeUuid: string;
}

export interface MokuroPageMatch {
  index: number;
  imgPath: string;
  image: string | null;
  status: MokuroPageStatus;
}

export interface MokuroPreview {
  importable: boolean;
  pages: MokuroPageMatch[];
  matched: number;
  missing: string[];
  duplicate: string[];
  mismatched: string[];
  unmatchedImages: string[];
}

export interface MokuroParseOptions {
  chapterId?: string;
  chapterNumber?: number;
  chapterTitle?: string;
}

export interface MokuroParseResult {
  chapter: ChapterData;
  preview: MokuroPreview;
  meta: MokuroMeta;
}

export interface MokuroWriteOptions {
  version?: string;
  title?: string;
  titleUuid?: string;
  volume?: string;
  volumeUuid?: string;
}

export interface MokuroBlockWrite {
  box?: MokuroBox;
  vertical: boolean;
  lines: string[];
}

export interface MokuroPageWrite {
  img_path: string;
  img_width: number;
  img_height: number;
  blocks: MokuroBlockWrite[];
}

export interface MokuroDocumentWrite {
  version: string;
  title: string;
  title_uuid: string;
  volume: string;
  volume_uuid: string;
  pages: MokuroPageWrite[];
}

interface ParsedPage {
  imgPath: string;
  imgWidth?: number;
  imgHeight?: number;
  blocks: {
    box?: MokuroBox;
    vertical?: boolean;
    lines: string[];
  }[];
}

interface ParsedMokuro {
  meta: MokuroMeta;
  pages: ParsedPage[];
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);

const text = (value: unknown): string => (typeof value === 'string' ? value : '');

const nbsp = (value: unknown): number | undefined => {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : undefined;
};

/** Kana identifies Japanese without guessing a language for kanji-only or other text. */
const hasKana = (value: string): boolean => /[\u3040-\u30ff\u31f0-\u31ff\uff66-\uff9f]/u.test(value);

/** Reads and validates the document structure. Image pairing happens separately. */
export function readMokuroDocument(raw: unknown): ParsedMokuro {
  if (!isObject(raw)) throw new Error('This is not a Mokuro file.');
  if (!Array.isArray(raw.pages)) throw new Error('This Mokuro file has no pages list.');
  const meta: MokuroMeta = {
    version: text(raw.version),
    title: text(raw.title),
    titleUuid: text(raw.title_uuid),
    volume: text(raw.volume),
    volumeUuid: text(raw.volume_uuid),
  };
  const pages: ParsedPage[] = raw.pages.map((page, pageIndex) => {
    if (!isObject(page) || !text(page.img_path).trim()) {
      throw new Error('This Mokuro file has a page with no image path.');
    }
    const rawBlocks = page.blocks;
    if (rawBlocks != null && !Array.isArray(rawBlocks)) {
      throw new Error('This Mokuro file has a page with a damaged block list.');
    }
    const blocks = (Array.isArray(rawBlocks) ? rawBlocks : []).flatMap((block) => {
      if (!isObject(block)) return [];
      const lines = Array.isArray(block.lines)
        ? block.lines.map((line) =>
            typeof line === 'string' ? line : isObject(line) ? text(line.text) : ''
          )
        : [];
      const box =
        Array.isArray(block.box) && block.box.length === 4 && block.box.every((v) => Number.isFinite(Number(v)))
          ? (block.box.map(Number) as MokuroBox)
          : undefined;
      const vertical = typeof block.vertical === 'boolean' ? block.vertical : undefined;
      return [{
        ...(box ? { box } : {}),
        ...(vertical !== undefined ? { vertical } : {}),
        lines,
      }];
    });
    return {
      imgPath: text(page.img_path),
      imgWidth: nbsp(page.img_width),
      imgHeight: nbsp(page.img_height),
      blocks,
    };
  });
  return { meta, pages };
}

const normalizeKey = (value: string): string =>
  value.replaceAll('\\', '/').replace(/^\.?\//, '').replace(/\/+/g, '/').toLowerCase();

const baseName = (value: string): string => value.replaceAll('\\', '/').split('/').pop() ?? '';

const stemOf = (value: string): string => {
  const base = baseName(value).toLowerCase();
  const dot = base.lastIndexOf('.');
  return dot > 0 ? base.slice(0, dot) : base;
};

const extensionOf = (value: string): string => {
  const base = baseName(value).toLowerCase();
  const dot = base.lastIndexOf('.');
  return dot > 0 ? base.slice(dot + 1) : '';
};

function uniqueImages(images: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const image of images) {
    const key = normalizeKey(image);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(image);
  }
  return out;
}

function matchPages(document: ParsedMokuro, imagePaths: readonly string[]): MokuroPreview {
  const images = uniqueImages(imagePaths);
  const byPath = new Map<string, string>();
  const byBase = new Map<string, string[]>();
  const byStem = new Map<string, string[]>();
  for (const image of images) {
    byPath.set(normalizeKey(image), image);
    const base = baseName(image).toLowerCase();
    const baseList = byBase.get(base) ?? [];
    baseList.push(image);
    byBase.set(base, baseList);
    const stem = stemOf(image);
    const stemList = byStem.get(stem) ?? [];
    stemList.push(image);
    byStem.set(stem, stemList);
  }

  const missing: string[] = [];
  const duplicate: string[] = [];
  const mismatched: string[] = [];
  const seenPagePaths = new Set<string>();
  const usedImages = new Set<string>();
  const pages: MokuroPageMatch[] = [];

  for (const [i, page] of document.pages.entries()) {
    const pageKey = normalizeKey(page.imgPath);
    let image: string | null = null;
    let extensionMismatch = false;
    let duplicatePage = false;

    if (seenPagePaths.has(pageKey)) {
      duplicatePage = true;
      duplicate.push(page.imgPath);
    }
    seenPagePaths.add(pageKey);

    const exact = byPath.get(pageKey);
    if (exact) {
      image = exact;
    } else {
      const base = baseName(page.imgPath).toLowerCase();
      const sameBase = byBase.get(base) ?? [];
      if (sameBase.length === 1) {
        image = sameBase[0];
      } else if (sameBase.length > 1) {
        duplicate.push(`${page.imgPath}: ${sameBase.join(', ')}`);
        duplicatePage = true;
      } else {
        const sameStem = byStem.get(stemOf(page.imgPath)) ?? [];
        if (sameStem.length === 1 && extensionOf(sameStem[0]) !== extensionOf(page.imgPath)) {
          image = sameStem[0];
          extensionMismatch = true;
          mismatched.push(`${page.imgPath} -> ${image}`);
        } else if (sameStem.length > 1) {
          duplicate.push(`${page.imgPath}: ${sameStem.join(', ')}`);
          duplicatePage = true;
        }
      }
    }

    let status: MokuroPageStatus;
    if (!image) {
      status = duplicatePage ? 'duplicate' : 'missing';
      if (!duplicatePage) missing.push(page.imgPath);
    } else if (duplicatePage || usedImages.has(image)) {
      if (!duplicatePage) duplicate.push(`${page.imgPath} -> ${image}`);
      status = 'duplicate';
    } else if (extensionMismatch) {
      status = 'mismatched';
    } else {
      status = 'matched';
    }
    if (image) usedImages.add(image);

    pages.push({ index: i + 1, imgPath: page.imgPath, image, status });
  }

  const usedOriginal = new Set(pages.map((page) => (page.image ? normalizeKey(page.image) : '')).filter(Boolean));
  const extraImages = images.filter((image) => !usedOriginal.has(normalizeKey(image)));
  mismatched.push(...extraImages);

  return {
    importable: document.pages.length > 0 && missing.length === 0 && duplicate.length === 0,
    pages,
    matched: pages.filter((page) => page.image !== null && page.status !== 'duplicate').length,
    missing,
    duplicate,
    mismatched,
    unmatchedImages: extraImages,
  };
}

/** Converts a Mokuro pixel box [x1, y1, x2, y2] to KanaPanel's normalized [ymin, xmin, ymax, xmax]. */
export function mokuroBoxToNormalized(box: MokuroBox, width: number, height: number): NormalizedBox2D | null {
  if (!(width > 0) || !(height > 0)) return null;
  const [x1, y1, x2, y2] = box;
  return normalizeBox2d(
    [(Math.min(y1, y2) / height) * 1000, (Math.min(x1, x2) / width) * 1000, (Math.max(y1, y2) / height) * 1000, (Math.max(x1, x2) / width) * 1000],
    0
  );
}

/** Converts a normalized [ymin, xmin, ymax, xmax] box back to page pixels [x1, y1, x2, y2]. */
export function normalizedToMokuroBox(box: NormalizedBox2D, width: number, height: number): MokuroBox {
  const clamp = (value: number, max: number) => Math.max(0, Math.min(max, Math.round(value)));
  return [
    clamp((box[1] / 1000) * width, width),
    clamp((box[0] / 1000) * height, height),
    clamp((box[3] / 1000) * width, width),
    clamp((box[2] / 1000) * height, height),
  ];
}

/** Builds the chapter data and page-mapping preview from parsed Mokuro JSON. */
export function parseMokuro(
  raw: unknown,
  imagePaths: readonly string[],
  options: MokuroParseOptions = {}
): MokuroParseResult {
  const document = readMokuroDocument(raw);
  const preview = matchPages(document, imagePaths);
  const chapterNumber = options.chapterNumber ?? 1;
  const chapterId = options.chapterId ?? chapterIdFor(chapterNumber);
  const title = options.chapterTitle ?? (document.meta.volume || document.meta.title || `Chapter ${chapterNumber}`);

  const panels: PanelData[] = document.pages.map((page, pageIndex) => {
    const match = preview.pages[pageIndex];
    const dialogues: DialogueEntry[] = page.blocks.map((block, blockIndex) => {
      const joined = block.lines.join('\n');
      const bbox =
        block.box && page.imgWidth && page.imgHeight
          ? mokuroBoxToNormalized(block.box, page.imgWidth, page.imgHeight)
          : null;
      const entry: DialogueEntry = {
        speaker_id: `Speaker ${blockIndex + 1}`,
        ...(hasKana(joined) ? {} : { lang: UNKNOWN_LANGUAGE }),
        spaced_kana: joined,
        original_jp: joined,
        ...(bbox ? { bbox } : {}),
        ...(block.vertical !== undefined ? { vertical: block.vertical } : {}),
        ...(block.box ? { mokuro_box: block.box } : {}),
      };
      return entry;
    });
    return {
      panel_id: `${chapterId}_p${String(pageIndex + 1).padStart(3, '0')}`,
      page_number: pageIndex + 1,
      panel_index: 1,
      image_url: match.image ?? page.imgPath,
      alt: `${document.meta.title || title}, page ${pageIndex + 1}`,
      ...(page.imgWidth ? { img_width: page.imgWidth } : {}),
      ...(page.imgHeight ? { img_height: page.imgHeight } : {}),
      dialogues,
    };
  });

  return {
    chapter: {
      chapter_id: chapterId,
      chapter_number: chapterNumber,
      title,
      panel_split_mode: 'none',
      panels,
    },
    preview,
    meta: document.meta,
  };
}

/** Parses the text of a .mokuro file. Incomplete page mappings are reported, not thrown. */
export function readMokuroJson(
  jsonText: string,
  imagePaths: readonly string[],
  options: MokuroParseOptions = {}
): MokuroParseResult {
  let raw: unknown;
  try {
    raw = JSON.parse(jsonText);
  } catch {
    throw new Error('This .mokuro file is not valid JSON.');
  }
  return parseMokuro(raw, imagePaths, options);
}

/** The preview alone, for a UI that already read the JSON. */
export function previewMokuro(raw: unknown, imagePaths: readonly string[]): MokuroPreview {
  return matchPages(readMokuroDocument(raw), imagePaths);
}

/**
 * Turns a .mokuro volume and its page files into the same local format as a processed comic.
 * Call only when `parseMokuro` reports `preview.importable`; missing images throw here.
 */
const MOKURO_IMAGE_FILE = /\.(png|jpe?g|webp)$/i;

export function mokuroToProcessedComic<Image extends ComicImageSource>(
  raw: unknown,
  entries: readonly ComicFileEntry<Image>[],
  options: MokuroParseOptions & { title?: string; author?: string; slug?: string } = {}
): { comic: ProcessedComic<Image>; preview: MokuroPreview; meta: MokuroMeta } {
  const imageEntries = entries.filter((entry) => MOKURO_IMAGE_FILE.test(entry.path));
  const imagePaths = imageEntries.map((entry) => entry.path);
  const parsed = parseMokuro(raw, imagePaths, options);
  if (!parsed.preview.importable) {
    if (parsed.preview.missing.length > 0) {
      throw new Error('A Mokuro page image is missing, so this volume cannot be imported.');
    }
    throw new Error('This Mokuro volume has duplicated pages, so it cannot be imported.');
  }
  const byPath = new Map(imageEntries.map((entry) => [entry.path, entry.bytes]));
  const images = new Map<string, Image>();
  for (const page of parsed.preview.pages) {
    if (!page.image) continue;
    const bytes = byPath.get(page.image);
    if (!bytes) throw new Error('A page image is missing from this Mokuro file.');
    images.set(page.image, bytes);
  }
  const title = options.title?.trim() || parsed.meta.title || parsed.meta.volume || 'Mokuro comic';
  const slug = options.slug?.trim() || comicSlug(title);
  return {
    comic: {
      slug,
      title,
      author: options.author?.trim() ?? '',
      sourceUrl: '',
      chapters: [parsed.chapter],
      images,
    },
    preview: parsed.preview,
    meta: parsed.meta,
  };
}

/**
 * Writes a chapter back in the upstream .mokuro format, using the page sizes recorded when it was
 * parsed. Fields that are not part of the format (romaji, tokens, translations, speaker names)
 * are not written.
 */
export function writeMokuro(chapter: ChapterData, options: MokuroWriteOptions = {}): MokuroDocumentWrite {
  const pages: MokuroPageWrite[] = chapter.panels.map((panel, panelIndex) => {
    const width = panel.img_width;
    const height = panel.img_height;
    const blocks: MokuroBlockWrite[] = panel.dialogues.map((dialogue) => {
      let box: MokuroBox | undefined;
      if (dialogue.mokuro_box) {
        box = dialogue.mokuro_box;
      } else if (dialogue.bbox) {
        if (!width || !height) {
          throw new Error('This page has no recorded image size, so its text boxes cannot be written.');
        }
        box = normalizedToMokuroBox(dialogue.bbox, width, height);
      }
      return {
        ...(box ? { box } : {}),
        vertical: dialogue.vertical === true,
        lines: dialogue.original_jp === '' && dialogue.spaced_kana !== '' ? [dialogue.spaced_kana] : dialogue.original_jp.split('\n'),
      };
    });
    return {
      img_path: baseName(panel.image_url) || `page_${String(panelIndex + 1).padStart(3, '0')}`,
      img_width: width ?? 0,
      img_height: height ?? 0,
      blocks,
    };
  });
  return {
    version: options.version ?? '1.0',
    title: options.title ?? chapter.title,
    title_uuid: options.titleUuid ?? '',
    volume: options.volume ?? chapter.title,
    volume_uuid: options.volumeUuid ?? '',
    pages,
  };
}
