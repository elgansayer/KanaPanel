import { unzipSync } from 'fflate';
import type { ChapterData } from '../types/reader';
import { hasSoundPanelFields, isSoundDialogue } from './chapterShape';
import { sanitizeAttributionUrl } from './pdfUploadHelper';
import { t } from '../i18n/messages';
import { naturalCompareFilenames } from './pdfUploadHelper';

/**
 * Version of the processed comic format written by `pipeline/process.py`, stored as `format_version`
 * in `manifest.json` and `data.json`. Raise both together, and only for a change that older readers
 * cannot open. Files without a number were made before versioning and count as version 1.
 */
export const PROCESSED_FORMAT_VERSION = 1;

const MAX_UNPACKED_BYTES = 300 * 1024 * 1024;
const MAX_ENTRIES = 5000;
const COMIC_FILE = /\.(json|webp|jpe?g|png|gif|avif|svg|xhtml?|opf|xml|mokuro)$/i;

export interface ComicFileEntry {
  path: string;
  bytes: Uint8Array<ArrayBuffer>;
}

export interface ProcessedComic {
  slug: string;
  title: string;
  author: string;
  sourceUrl: string;
  /** Panels' `image_url` values are paths into `images`. */
  chapters: ChapterData[];
  images: Map<string, Uint8Array<ArrayBuffer>>;
}

/** Converts a Mokuro annotation file and the matching CBZ pages to the reader's local format. */
export function readMokuroComic(mokuro: unknown, entries: ComicFileEntry[]): ProcessedComic {
  const root = mokuro as { title?: unknown; pages?: unknown } | null;
  if (!root || typeof root !== 'object' || !Array.isArray(root.pages) || !root.pages.length) {
    throw new Error('This Mokuro file has no pages.');
  }
  const files = new Map(entries.map((entry) => [entry.path.replaceAll('\\', '/').toLowerCase(), entry]));
  const images = new Map<string, Uint8Array<ArrayBuffer>>();
  const panels = root.pages.map((raw: any, index: number) => {
    const imgPath = typeof raw?.img_path === 'string' ? raw.img_path.replaceAll('\\', '/') : '';
    const name = imgPath.split('/').pop() ?? '';
    const exact = files.get(imgPath.toLowerCase());
    const matches = exact ? [exact] : entries.filter((item) => item.path.replaceAll('\\', '/').toLowerCase().endsWith(`/${imgPath.toLowerCase()}`));
    const entry = matches.length === 1 ? matches[0] : undefined;
    if (!entry || !/\.(webp|jpe?g|png)$/i.test(name)) throw new Error(`A Mokuro page image is missing: ${name || index + 1}`);
    const imagePath = `chapter_0001/${name}`;
    images.set(imagePath, entry.bytes);
    const width = Number(raw.img_width) || 1;
    const height = Number(raw.img_height) || 1;
    const dialogues = (Array.isArray(raw.blocks) ? raw.blocks : []).flatMap((block: any) => {
      if (!Array.isArray(block?.lines)) return [];
      const text = block.lines.filter((line: unknown) => typeof line === 'string').join('\n').trim();
      if (!text) return [];
      const box = Array.isArray(block.box) && block.box.length === 4 ? block.box : null;
      const lang = typeof block.lang === 'string' ? block.lang : typeof raw.lang === 'string' ? raw.lang : undefined;
      return [{ speaker_id: '', ...(lang ? { lang } : {}), spaced_kana: text, original_jp: text,
        ...(box ? { bbox: [Math.round(box[1] / height * 1000), Math.round(box[0] / width * 1000), Math.round(box[3] / height * 1000), Math.round(box[2] / width * 1000)] } : {}) }];
    });
    return { panel_id: `chapter_0001_p${String(index + 1).padStart(3, '0')}`, page_number: index + 1, image_url: imagePath, dialogues };
  });
  return { slug: '', title: typeof root.title === 'string' ? root.title : '', author: '', sourceUrl: '',
    chapters: [{ chapter_id: 'chapter_0001', chapter_number: 1, title: 'Chapter 1', panels }], images };
}

/** Opens a CBZ by itself as a chapter of whole-page images. */
export function readCbzComic(entries: ComicFileEntry[], title = ''): ProcessedComic {
  const pages = entries.filter((entry) => /\.(webp|jpe?g|png)$/i.test(entry.path) && !entry.path.replaceAll('\\', '/').startsWith('__MACOSX/'))
    .sort((a, b) => naturalCompareFilenames(a.path, b.path));
  if (!pages.length) throw new Error('This CBZ has no page images.');
  const images = new Map<string, Uint8Array<ArrayBuffer>>();
  const panels = pages.map((entry, index) => {
    const name = entry.path.split('/').pop() ?? `page_${index + 1}.jpg`;
    const imagePath = `chapter_0001/${String(index + 1).padStart(4, '0')}_${name}`;
    images.set(imagePath, entry.bytes);
    return { panel_id: `chapter_0001_p${String(index + 1).padStart(3, '0')}`, page_number: index + 1,
      image_url: imagePath, dialogues: [] };
  });
  return { slug: '', title, author: '', sourceUrl: '',
    chapters: [{ chapter_id: 'chapter_0001', chapter_number: 1, title: 'Chapter 1', panels }], images };
}

/** Opens a ZIP of images or images plus a .mokuro annotation file. */
export function readImageZipComic(entries: ComicFileEntry[], title = ''): ProcessedComic {
  const annotation = entries.find((entry) => /\.mokuro$/i.test(entry.path));
  if (annotation) {
    let json: unknown;
    try { json = JSON.parse(new TextDecoder().decode(annotation.bytes)); }
    catch { throw new Error('The Mokuro file is damaged.'); }
    return readMokuroComic(json, entries.filter((entry) => entry !== annotation));
  }
  return readCbzComic(entries, title);
}

function xmlAttrs(tag: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  for (const match of tag.matchAll(/([\w:-]+)\s*=\s*(["'])(.*?)\2/g)) attrs[match[1].toLowerCase()] = match[3]
    .replaceAll('&amp;', '&').replaceAll('&quot;', '"').replaceAll('&#39;', "'").replaceAll('&lt;', '<').replaceAll('&gt;', '>');
  return attrs;
}
function zipPath(base: string, href: string): string {
  const decoded = decodeURIComponent(href.split(/[?#]/)[0]).replaceAll('\\', '/');
  const parts = `${base}/${decoded}`.split('/');
  const clean: string[] = [];
  for (const part of parts) { if (!part || part === '.') continue; if (part === '..') clean.pop(); else clean.push(part); }
  return clean.join('/');
}
function xmlText(bytes: Uint8Array<ArrayBuffer>): string { return new TextDecoder('utf-8', { fatal: false }).decode(bytes); }

/** Reads EPUB image order from the OPF spine and resolves only image references inside the archive. */
export function readEpubComic(entries: ComicFileEntry[], title = ''): ProcessedComic {
  const byPath = new Map(entries.map((entry) => [entry.path.replace(/^\.\//, ''), entry]));
  const container = byPath.get('META-INF/container.xml');
  if (!container) throw new Error(t('This EPUB is missing its book structure file.'));
  const rootfile = /<rootfile\b[^>]*>/i.exec(xmlText(container.bytes))?.[0];
  const opfPath = rootfile ? xmlAttrs(rootfile)['full-path'] : undefined;
  if (!opfPath || !byPath.has(opfPath)) throw new Error('This EPUB has no readable book package.');
  const opf = xmlText(byPath.get(opfPath)!.bytes);
  const opfDir = opfPath.includes('/') ? opfPath.slice(0, opfPath.lastIndexOf('/')) : '';
  const manifest = new Map<string, { path: string; type: string }>();
  const itemRegex = /<item\b[^>]*>/gi;
  for (const match of opf.matchAll(itemRegex)) {
    const attr = xmlAttrs(match[0]);
    if (attr.id && attr.href) manifest.set(attr.id, { path: zipPath(opfDir, attr.href), type: attr['media-type'] ?? '' });
  }
  const spine = /<spine\b[^>]*>([\s\S]*?)<\/spine>/i.exec(opf)?.[1] ?? '';
  const refs = [...spine.matchAll(/<itemref\b[^>]*>/gi)].map((match) => xmlAttrs(match[0])['idref']).filter((id): id is string => !!id);
  const ordered: string[] = [];
  for (const id of refs) {
    const item = manifest.get(id); if (!item) continue;
    if (/^image\//i.test(item.type)) { ordered.push(item.path); continue; }
    const doc = byPath.get(item.path); if (!doc || !/xhtml|html/i.test(item.type)) continue;
    const html = xmlText(doc.bytes);
    for (const match of html.matchAll(/<[^>]+>/g)) {
      const tagName = /^<\s*([\w:.-]+)/.exec(match[0])?.[1].toLowerCase() ?? '';
      if (tagName !== 'img' && tagName !== 'image' && !tagName.endsWith(':image')) continue;
      const attr = xmlAttrs(match[0]);
      const src = attr.src ?? attr.href ?? attr['xlink:href'];
      if (src && !/^(?:[a-z]+:|\/\/|data:)/i.test(src)) ordered.push(zipPath(item.path.includes('/') ? item.path.slice(0, item.path.lastIndexOf('/')) : '', src));
    }
  }
  const pages = ordered.map((path) => byPath.get(path)).filter((entry): entry is ComicFileEntry => !!entry && /\.(?:webp|jpe?g|png)$/i.test(entry.path));
  if (!pages.length) {
    const hasText = refs.some((id) => /xhtml|html/i.test(manifest.get(id)?.type ?? ''));
    throw new Error(hasText ? 'This EPUB contains text pages but no supported page images.' : 'This EPUB has no supported comic page images.');
  }
  const images = new Map<string, Uint8Array<ArrayBuffer>>();
  const panels = pages.map((entry, index) => {
    const ext = entry.path.match(/\.[^.]+$/)?.[0] ?? '.png';
    const imagePath = `chapter_0001/${String(index + 1).padStart(4, '0')}${ext}`;
    images.set(imagePath, entry.bytes);
    return { panel_id: `chapter_0001_p${String(index + 1).padStart(3, '0')}`, page_number: index + 1, image_url: imagePath, dialogues: [] };
  });
  return { slug: '', title, author: '', sourceUrl: '', chapters: [{ chapter_id: 'chapter_0001', chapter_number: 1, title: 'Chapter 1', panels }], images };
}

/** Explains why a file of this format version cannot be opened, or returns null when it can. */
export function formatVersionError(json: unknown): string | null {
  const version = (json as { format_version?: unknown } | null)?.format_version ?? 1;
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) {
    return 'This processed comic has an invalid format version.';
  }
  return version > PROCESSED_FORMAT_VERSION
    ? t('This comic is made for a newer KanaPanel (format {version}, not {known}). Update KanaPanel and try again.', { version, known: PROCESSED_FORMAT_VERSION })
    : null;
}

export async function unzipComic(file: Blob): Promise<ComicFileEntry[]> {
  const tooLarge = () => new Error('This comic file is too large. Split it into files with fewer chapters.');
  if (file.size > MAX_UNPACKED_BYTES) throw tooLarge();
  const zipped = new Uint8Array(await file.arrayBuffer());
  let bytes = 0;
  let count = 0;
  let overLimit = false;
  let unpacked: Record<string, Uint8Array>;
  try {
    unpacked = unzipSync(zipped, {
      filter: ({ name, originalSize }) => {
        if (overLimit || !COMIC_FILE.test(name) || name.startsWith('__MACOSX/')) return false;
        bytes += originalSize;
        count += 1;
        overLimit = bytes > MAX_UNPACKED_BYTES || count > MAX_ENTRIES;
        return !overLimit;
      },
    });
  } catch {
    throw new Error('This file is not a readable .zip file.');
  }
  if (overLimit) throw tooLarge();
  return Object.entries(unpacked).map(([path, data]) => ({ path, bytes: data as Uint8Array<ArrayBuffer> }));
}

function text(value: unknown, max: number): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

function parseJson(entry: ComicFileEntry): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(new TextDecoder().decode(entry.bytes));
    if (value && typeof value === 'object' && !Array.isArray(value)) return value as Record<string, unknown>;
  } catch {
    // Reported below.
  }
  throw new Error(t('This file is damaged: {file}', { file: entry.path }));
}

/** Checks a whole processed comic before anything is saved. */
export function readProcessedComic(entries: ComicFileEntry[]): ProcessedComic {
  const byPath = new Map(entries.map((e) => [e.path, e.bytes]));
  const images = new Map<string, Uint8Array<ArrayBuffer>>();
  const chapters = new Map<string, ChapterData>();
  let manifest: Record<string, unknown> = {};

  for (const entry of entries) {
    const slash = entry.path.lastIndexOf('/') + 1;
    const name = entry.path.slice(slash);
    if (name !== 'manifest.json' && name !== 'data.json') continue;
    const json = parseJson(entry);
    const versionError = formatVersionError(json);
    if (versionError) throw new Error(versionError);
    if (name === 'manifest.json') {
      manifest = json;
      continue;
    }

    const id = text(json.chapter_id, 80).replace(/[^a-zA-Z0-9_-]/g, '_');
    const number = json.chapter_number;
    if (!id || typeof number !== 'number' || !Number.isFinite(number)) {
      throw new Error(t('This file has no chapter ID or number: {file}', { file: entry.path }));
    }
    if (chapters.has(id)) throw new Error(t('The file has two chapters with the same name: {name}. Add one comic at a time.', { name: id }));
    if (!Array.isArray(json.panels) || json.panels.length === 0) throw new Error(t('This file has no panels: {file}', { file: entry.path }));

    const folder = entry.path.slice(0, slash);
    const panels = json.panels.map((panel: Record<string, unknown> | null, i) => {
      const file = String(panel?.image_url ?? '').split(/[?#]/)[0].split('/').pop() ?? '';
      const path = folder + file;
      const data = COMIC_FILE.test(file) && !/\.json$/i.test(file) ? byPath.get(path) : undefined;
      if (!data) throw new Error(t('An image is missing: {file}', { file: `${folder}${file || i + 1}` }));
      if (!Array.isArray(panel?.dialogues) || !panel.dialogues.every(isSoundDialogue)) {
        throw new Error(t('Panel {panelNumber} has damaged text: {file}', { panelNumber: i + 1, file: entry.path }));
      }
      if (!hasSoundPanelFields(panel)) throw new Error(t('Panel {panelNumber} is damaged: {file}', { panelNumber: i + 1, file: entry.path }));
      images.set(path, data);
      return {
        ...panel,
        panel_id: text(panel.panel_id, 200) || `${id}_p${String(i + 1).padStart(3, '0')}`,
        image_url: path,
      };
    });
    chapters.set(id, {
      ...json,
      chapter_id: id,
      chapter_number: number,
      title: text(json.title, 200) || `Chapter ${number}`,
      title_kana: text(json.title_kana, 250) || undefined,
      panels,
    } as ChapterData);
  }

  if (chapters.size === 0) {
    throw new Error('No processed chapters found. Choose the .kanapanel.zip file made by the KanaPanel pipeline.');
  }
  return {
    slug: text(manifest.series_slug, 60),
    title: text(manifest.english_title, 160) || text(manifest.series_title, 160),
    author: text(manifest.original_author, 160),
    sourceUrl: sanitizeAttributionUrl(text(manifest.source_url, 500), 500),
    chapters: [...chapters.values()].sort((a, b) => a.chapter_number - b.chapter_number),
    images,
  };
}
