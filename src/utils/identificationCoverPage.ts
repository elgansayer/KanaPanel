import type { ImportSource } from './importQueue';
import { importPath } from './importQueue';
import { asRecord, epubDocumentImages, epubMetadata, epubPackagePath } from './identificationEmbedded';
import { openComicZip } from './identificationZip';
import { previewMokuro } from './mokuro';
import { naturalCompareFilenames } from './pdfUploadHelper';

const IMAGE = /\.(?:png|jpe?g|webp)$/i;
const MAX_IMAGE = 20 * 1024 * 1024;
const MAX_TEXT = 20 * 1024 * 1024;
const MAX_BOOK_STRUCTURE = 2 * 1024 * 1024;
const MAX_PAGE_DOCUMENT = 1024 * 1024;
const text = new TextDecoder();

interface SourcePages {
  paths: string[];
  readText(path: string, limit: number): Promise<string | undefined>;
  readImage(path: string): Promise<Blob | undefined>;
}

async function coverSource(source: ImportSource, signal?: AbortSignal): Promise<SourcePages> {
  if (source.kind === 'archive') {
    const archive = await openComicZip(source.files[0], signal);
    const byPath = new Map(archive.entries.map((entry) => [entry.name, entry]));
    return {
      paths: [...byPath.keys()],
      async readText(path, limit) {
        const entry = byPath.get(path);
        const bytes = entry && await archive.read(entry, limit);
        return bytes && text.decode(bytes);
      },
      async readImage(path) {
        const entry = byPath.get(path);
        const bytes = entry && await archive.read(entry, MAX_IMAGE);
        if (!bytes) return;
        const type = /\.png$/i.test(path) ? 'image/png' : /\.webp$/i.test(path) ? 'image/webp' : 'image/jpeg';
        return new Blob([bytes], { type });
      },
    };
  }
  const files = new Map(source.files.map((file) => [importPath(file), file]));
  return {
    paths: [...files.keys()],
    async readText(path, limit) {
      signal?.throwIfAborted();
      const file = files.get(path);
      return file && file.size <= limit ? file.text() : undefined;
    },
    async readImage(path) {
      signal?.throwIfAborted();
      const file = files.get(path);
      return file && file.size <= MAX_IMAGE ? file : undefined;
    },
  };
}

async function processedPage(source: SourcePages, chapters: string[], page: number) {
  const allPaths = new Set(source.paths.filter((path) => IMAGE.test(path)));
  const chapterPages: { chapter: number; pages: string[] }[] = [];
  for (const path of chapters) {
    const raw = await source.readText(path, MAX_TEXT);
    if (!raw) continue;
    const data = asRecord(JSON.parse(raw));
    if (!Array.isArray(data.panels) || typeof data.chapter_number !== 'number') continue;
    const folder = path.slice(0, path.lastIndexOf('/') + 1);
    const pages = new Map<string | number, { path: string; fullPage: boolean }>();
    for (const [index, item] of data.panels.entries()) {
      const panel = asRecord(item);
      const key = typeof panel.page_number === 'number' ? panel.page_number : 'panel:' + index;
      if (pages.get(key)?.fullPage) continue;
      for (const [priority, reference] of [panel.source_page_url, panel.page_image_url, panel.uncut_image_url, panel.image_url].entries()) {
        if (typeof reference !== 'string') continue;
        const name = reference.split(/[?#]/)[0].replaceAll('\\', '/').split('/').at(-1);
        const image = folder + name;
        if (allPaths.has(image)) {
          pages.set(key, { path: image, fullPage: priority < 3 });
          break;
        }
      }
    }
    chapterPages.push({ chapter: data.chapter_number, pages: [...pages.values()].map((entry) => entry.path) });
  }
  chapterPages.sort((a, b) => a.chapter - b.chapter);
  for (const chapter of chapterPages) {
    if (page <= chapter.pages.length) return chapter.pages[page - 1];
    page -= chapter.pages.length;
  }
}

async function epubPage(source: SourcePages, page: number) {
  const valid = new Set(source.paths.filter((path) => IMAGE.test(path)));
  const pack = epubPackagePath(await source.readText('META-INF/container.xml', MAX_BOOK_STRUCTURE) ?? '');
  if (!pack) return;
  const opf = await source.readText(pack, MAX_BOOK_STRUCTURE);
  if (!opf) return;
  const { spine } = epubMetadata(opf, pack);
  for (const item of spine) {
    const candidates = item.image ? [item.path]
      : epubDocumentImages(await source.readText(item.path, MAX_PAGE_DOCUMENT) ?? '', item.path);
    for (const path of candidates) {
      if (valid.has(path) && --page === 0) return path;
    }
  }
}

/** Finds a requested page through the relevant local format and reads just that one image. */
export async function readComicCoverPage(source: ImportSource, page: number, signal?: AbortSignal): Promise<Blob | undefined> {
  if (!Number.isSafeInteger(page) || page < 1 || source.kind === 'unsupported' || source.kind === 'pdf') return;
  const pages = await coverSource(source, signal);
  const imagePaths = pages.paths.filter((path) => IMAGE.test(path)).sort(naturalCompareFilenames);
  const chapters = pages.paths.filter((path) => /(?:^|\/)data\.json$/i.test(path));
  const containsEpub = pages.paths.includes('META-INF/container.xml');
  const looseMokuro = source.files.find((file) => /\.mokuro$/i.test(file.name));
  const packagedMokuro = pages.paths.find((path) => /\.mokuro$/i.test(path));
  let selected: string | undefined;
  if (chapters.length) selected = await processedPage(pages, chapters, page);
  else if (containsEpub || /\.epub$/i.test(source.name)) selected = await epubPage(pages, page);
  else if (looseMokuro || packagedMokuro) {
    const annotation = looseMokuro && looseMokuro.size <= MAX_TEXT ? await looseMokuro.text()
      : packagedMokuro ? await pages.readText(packagedMokuro, MAX_TEXT) : undefined;
    if (annotation) selected = previewMokuro(JSON.parse(annotation), imagePaths).pages[page - 1]?.image ?? undefined;
  } else selected = imagePaths[page - 1];
  signal?.throwIfAborted();
  return selected ? pages.readImage(selected) : undefined;
}
