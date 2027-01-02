import { t } from '../i18n/messages';
import { isPageImage } from '../native/comicImport';
import { readComicCoverPage } from './identificationCoverPage';
import { openComicZip, type ComicZipIndex } from './identificationZip';
import { importPath, type ImportSource } from './importQueue';
import {
  comicImageType, readCbzComic, readEpubComic, readImageZipComic, readMokuroComic, readProcessedComic,
  type ComicFileEntry, type ComicImageSource, type PreparedComic,
} from './processedComic';

type Options = { signal?: AbortSignal; onProgress?: (done: number, total: number) => void };
interface LocalEntry {
  path: string;
  size: number;
  read(): Promise<Uint8Array<ArrayBuffer>>;
  picture: ComicImageSource;
}

const MAX_ENTRIES = 5000;
const MAX_TOTAL_BYTES = 300 * 1024 * 1024;
const MAX_ENTRY_BYTES = 20 * 1024 * 1024;
const MAX_DOCUMENT_BYTES = 32 * 1024 * 1024;
const IMAGE = /\.(webp|jpe?g|png)$/i;
const CHAPTER_DOCUMENT = /(?:^|\/)(manifest|data)\.json$/i;

const tooLarge = () => new RangeError(t('This comic file is too large. Split it into files with fewer chapters.'));
const unreadableArchive = () => new Error(t('This file is not a readable .zip file.'));

export function importPageFiles(source: ImportSource): File[] {
  return source.files.filter((file) => isPageImage(file.name));
}

/** Keep metadata sidecars local, including when retrying a restored import. */
export function conversionFiles(source: ImportSource): File[] {
  if (source.kind === 'pages') return importPageFiles(source);
  if (source.kind !== 'pdf') return [];
  const pdf = source.files.find((file) => /\.pdf$/i.test(file.name));
  return pdf ? [pdf] : [];
}

export function isUnprocessedImport(source: ImportSource & { processedArchive?: boolean }) {
  if (source.kind === 'archive') {
    return source.processedArchive !== true && !source.files.some((file) => /\.mokuro$/i.test(file.name));
  }
  return source.kind === 'pdf' || (source.kind === 'pages' && !source.files.some((file) => /\.mokuro$/i.test(file.name)));
}

/** Only a processed manifest can assign a stable account identity to a new import. */
export async function declaredImportSlug(source: ImportSource, archive?: ComicZipIndex): Promise<string | undefined> {
  const document = /(?:^|\/)manifest\.json$/i;
  const chapter = /(?:^|\/)data\.json$/i;
  let text: string | undefined;
  if (archive?.entries.some(({ name }) => chapter.test(name))) {
    const entry = archive.entries.find(({ name }) => document.test(name));
    const bytes = entry && await archive.read(entry, 1024 * 1024);
    if (bytes) text = new TextDecoder().decode(bytes);
  } else if (source.kind === 'processed' && source.files.some((file) => chapter.test(importPath(file)))) {
    const file = source.files.find((file) => document.test(importPath(file)) && file.size < 1024 * 1024);
    if (file) text = await file.text();
  }
  if (!text) return;
  try {
    const { series_slug: slug } = JSON.parse(text) as { series_slug?: unknown };
    if (typeof slug === 'string' && /^[a-z0-9-]{2,60}$/.test(slug)) return slug;
  } catch {
    // The full importer reports malformed chapter or manifest documents.
  }
}

function looseEntries(files: File[], signal?: AbortSignal): LocalEntry[] {
  if (files.length > MAX_ENTRIES || files.reduce((bytes, file) => bytes + file.size, 0) > MAX_TOTAL_BYTES) throw tooLarge();
  return files.map((file) => ({
    path: importPath(file),
    size: file.size,
    async read() {
      signal?.throwIfAborted();
      if (file.size > MAX_ENTRY_BYTES) throw tooLarge();
      return new Uint8Array(await file.arrayBuffer());
    },
    async picture(currentSignal) {
      currentSignal?.throwIfAborted();
      if (file.size > MAX_ENTRY_BYTES) throw tooLarge();
      return file;
    },
  }));
}

async function archiveEntries(file: File, signal?: AbortSignal): Promise<LocalEntry[]> {
  let archive: Awaited<ReturnType<typeof openComicZip>>;
  try { archive = await openComicZip(file, signal); }
  catch {
    signal?.throwIfAborted();
    throw unreadableArchive();
  }
  return archive.entries.map((entry) => {
    async function read() {
      signal?.throwIfAborted();
      if (entry.size > MAX_ENTRY_BYTES) throw tooLarge();
      try {
        const bytes = await archive.read(entry, MAX_ENTRY_BYTES);
        if (bytes) return bytes;
        throw unreadableArchive();
      } catch {
        signal?.throwIfAborted();
        throw unreadableArchive();
      }
    }
    return {
      path: entry.name,
      size: entry.size,
      read,
      async picture(currentSignal) {
        currentSignal?.throwIfAborted();
        const bytes = await read();
        currentSignal?.throwIfAborted();
        return new Blob([bytes], { type: comicImageType(entry.name) });
      },
    };
  });
}

async function preparePackagedComic(source: ImportSource, title: string, signal?: AbortSignal): Promise<PreparedComic> {
  const catalog = source.kind === 'archive' ? await archiveEntries(source.files[0], signal) : looseEntries(source.files, signal);
  const sidecar = source.files.find((file) => /\.mokuro$/i.test(file.name));
  const processed = source.kind === 'processed' || catalog.some(({ path }) => CHAPTER_DOCUMENT.test(path));
  const epub = /\.epub$/i.test(source.name) || catalog.some(({ path }) => /^META-INF\/container\.xml$/i.test(path));
  const entries: ComicFileEntry<ComicImageSource>[] = catalog.filter(({ path }) => IMAGE.test(path))
    .map((entry) => ({ path: entry.path, bytes: entry.picture }));
  // Keep only the structure needed to discover chapters and image paths. Image contents are opened by the writer.
  const documents = sidecar ? [] : catalog.filter(({ path }) =>
    processed ? CHAPTER_DOCUMENT.test(path) : epub ? /\.(xhtml?|opf|xml)$/i.test(path) : /\.mokuro$/i.test(path));
  if (documents.reduce((total, entry) => total + entry.size, sidecar?.size ?? 0) > MAX_DOCUMENT_BYTES) throw tooLarge();
  for (const entry of documents) entries.push({ path: entry.path, bytes: await entry.read() });
  signal?.throwIfAborted();
  if (sidecar) {
    if (sidecar.size > MAX_ENTRY_BYTES) throw tooLarge();
    const annotation = JSON.parse(await sidecar.text());
    signal?.throwIfAborted();
    return readMokuroComic(annotation, entries);
  }
  if (processed) return readProcessedComic(entries);
  if (epub) return readEpubComic(entries, title);
  return /\.cbz$/i.test(source.name) && !documents.length
    ? readCbzComic(entries, title) : readImageZipComic(entries, title);
}

/** A consumer writes or uploads the comic before its input reader is released. */
export async function withPreparedComicImport<T>(
  source: ImportSource,
  title: string,
  { signal }: Options,
  consume: (comic: PreparedComic) => Promise<T>,
): Promise<T> {
  signal?.throwIfAborted();
  if (source.kind === 'unsupported') throw new Error(t('KanaPanel cannot open this kind of file.'));
  if (source.kind !== 'pdf') return consume(await preparePackagedComic(source, title, signal));
  const { openPdfPageReader } = await import('./importPdf');
  const pdf = await openPdfPageReader(source.files[0], signal);
  try {
    const entries = Array.from({ length: pdf.total }, (_, index): ComicFileEntry<ComicImageSource> => ({
      path: 'page_' + String(index + 1).padStart(4, '0') + '.webp',
      bytes: async (currentSignal) => {
        currentSignal?.throwIfAborted();
        return pdf.read(index + 1);
      },
    }));
    return await consume(readCbzComic(entries, title));
  } finally { await pdf.close(); }
}

/** Retrieves a reader-selected page without uploading any part of the comic. */
export async function importCoverPage(source: ImportSource, page: number, signal?: AbortSignal): Promise<Blob | undefined> {
  if (!Number.isSafeInteger(page) || page < 1) return;
  if (source.kind === 'pdf') {
    const { renderPdfPages } = await import('./importPdf');
    return (await renderPdfPages(source.files[0], { page, signal }))[0];
  }
  return readComicCoverPage(source, page, signal);
}
