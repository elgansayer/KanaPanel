import { t } from '../i18n/messages';
import { isPageImage } from '../native/comicImport';
import { importPath, type ImportSource } from './importQueue';
import {
  readCbzComic, readEpubComic, readImageZipComic, readMokuroComic, readProcessedComic, unzipComic,
  type ComicFileEntry, type ProcessedComic,
} from './processedComic';

type Options = { signal?: AbortSignal; onProgress?: (done: number, total: number) => void };

export function importPageFiles(source: ImportSource): File[] {
  return source.files.filter((file) => isPageImage(file.name));
}

export function isUnprocessedImport(source: ImportSource) {
  return source.kind === 'pdf' || (source.kind === 'pages' && !source.files.some((file) => /\.mokuro$/i.test(file.name)));
}

async function looseFiles(files: File[], options: Options): Promise<ComicFileEntry[]> {
  const entries: ComicFileEntry[] = [];
  const limit = 300 * 1024 * 1024;
  if (files.length > 5000 || files.reduce((bytes, file) => bytes + file.size, 0) > limit) {
    throw new Error(t('This comic file is too large. Split it into files with fewer chapters.'));
  }
  for (const file of files) {
    options.signal?.throwIfAborted();
    entries.push({ path: importPath(file), bytes: new Uint8Array(await file.arrayBuffer()) });
    options.onProgress?.(entries.length, files.length);
  }
  return entries;
}

async function renderPdf(file: File, options: Options & { page?: number } = {}) {
  const { renderPdfPages } = await import('./importPdf');
  return renderPdfPages(file, options);
}

export async function prepareComicImport(source: ImportSource, title: string, options: Options = {}): Promise<ProcessedComic> {
  if (source.kind === 'unsupported') throw new Error(t('KanaPanel cannot open this kind of file.'));
  if (source.kind === 'pdf') {
    return readImageZipComic(await looseFiles(await renderPdf(source.files[0], options), options), title);
  }
  const mokuro = source.files.find((file) => /\.mokuro$/i.test(file.name));
  const entries = source.kind === 'archive'
    ? await unzipComic(source.files[0])
    : await looseFiles(source.files, options);
  options.signal?.throwIfAborted();
  if (mokuro) return readMokuroComic(JSON.parse(await mokuro.text()), entries);
  if (source.kind === 'processed' || entries.some(({ path }) => /(?:^|\/)(?:manifest|data)\.json$/i.test(path))) {
    return readProcessedComic(entries);
  }
  if (/\.epub$/i.test(source.name) || entries.some(({ path }) => /^META-INF\/container\.xml$/i.test(path))) {
    return readEpubComic(entries, title);
  }
  return /\.cbz$/i.test(source.name) && !entries.some(({ path }) => /\.mokuro$/i.test(path))
    ? readCbzComic(entries, title) : readImageZipComic(entries, title);
}

/** Retrieves a reader-selected page without uploading any part of the comic. */
export async function importCoverPage(source: ImportSource, page: number): Promise<Blob | undefined> {
  if (source.kind === 'pdf') return (await renderPdf(source.files[0], { page }))[0];
  if (source.kind === 'pages') return importPageFiles(source)[page - 1];
  const comic = await prepareComicImport(source, source.name);
  for (const chapter of comic.chapters) {
    const pages = [...new Map(chapter.panels.map((panel) => [panel.page_number, panel.image_url])).values()];
    if (page > pages.length) {
      page -= pages.length;
      continue;
    }
    const path = pages[page - 1];
    const bytes = comic.images.get(path);
    if (!bytes) return;
    const type = /\.png$/i.test(path) ? 'image/png' : /\.webp$/i.test(path) ? 'image/webp' : 'image/jpeg';
    return new Blob([bytes], { type });
  }
}
