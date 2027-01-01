import { naturalCompareFilenames } from './pdfUploadHelper';
import {
  directionFromMetadata, evidenceLanguage, languageFromLocalText, ordinal, parseComicFilename, setEvidence,
  type LocalComicIdentification,
} from './identificationModel';
import {
  asRecord, comicInfoMetadata, epubDocumentImages, epubMetadata, epubPackagePath, externalOpfMetadata, kanapanelMetadata, mokuroMetadata,
} from './identificationEmbedded';
import { COMIC_COVER_EXT, resizeComicCover } from './identificationCover';
import { openComicZip, type ComicZipIndex } from './identificationZip';
import { pdfMetadata } from './identificationPdf';
import { matchExistingComicSeries, type LibraryIdentificationEntry } from './identificationLibrary';

export * from './identificationModel';
export * from './identificationLibrary';
export { resizeComicCover } from './identificationCover';
export type { StoredComicIdentification } from './libraryIdentification';

const ARCHIVE = /\.(?:zip|cbz|epub)$/i;
const PAGE = /\.(?:png|jpe?g|webp|gif|avif)$/i;
const EMBEDDED_LIMIT = 2 * 1024 * 1024;
const DIALOGUE_LIMIT = 8 * 1024 * 1024;
const CHUNK = 4 * 1024 * 1024;
const COVER_LIMIT = 20 * 1024 * 1024;

export interface IdentifyComicOptions {
  signal?: AbortSignal;
  folder?: string;
  library?: readonly LibraryIdentificationEntry[];
  archiveIndex?: ComicZipIndex;
}

type IndexedEntry = ComicZipIndex['entries'][number];
const decoded = new TextDecoder();

async function fromEntry(zip: ComicZipIndex, entry: IndexedEntry | undefined, limit = EMBEDDED_LIMIT): Promise<string> {
  const bytes = entry && await zip.read(entry, limit);
  return bytes ? decoded.decode(bytes) : '';
}

const jsonRecord = (text: string) => {
  try { return asRecord(JSON.parse(text)); } catch { return {}; }
};

function sourcePath(file: { name: string; webkitRelativePath?: string }): string {
  return file.webkitRelativePath || file.name;
}
function orderedImages<T extends { name: string; webkitRelativePath?: string }>(files: readonly T[]): T[] {
  return files.filter((entry) => PAGE.test(entry.name)).sort((a, b) => naturalCompareFilenames(sourcePath(a), sourcePath(b)));
}

/** Exact file bytes, streamed in bounded slices. For a folder, the reader's page order is part of its identity. */
export async function fingerprintComic(files: readonly File[], signal?: AbortSignal): Promise<string> {
  signal?.throwIfAborted();
  if (!globalThis.crypto?.subtle || !files.length) return '';
  const pages = orderedImages(files);
  const rest = files.filter((file) => !PAGE.test(file.name)).sort((a, b) => naturalCompareFilenames(sourcePath(a), sourcePath(b)));
  const fingerprints: ArrayBuffer[] = [];
  for (const file of [...pages, ...rest]) {
    signal?.throwIfAborted();
    const chunkHashes = new Uint8Array(8 + Math.ceil(file.size / CHUNK) * 32);
    new DataView(chunkHashes.buffer).setBigUint64(0, BigInt(file.size));
    for (let start = 0; start < file.size; start += CHUNK) {
      const bytes = await file.slice(start, start + CHUNK).arrayBuffer();
      signal?.throwIfAborted();
      const digest = await crypto.subtle.digest('SHA-256', bytes);
      chunkHashes.set(new Uint8Array(digest), 8 + (start / CHUNK) * 32);
    }
    fingerprints.push(await crypto.subtle.digest('SHA-256', chunkHashes));
  }
  const list = new Uint8Array(fingerprints.length * 32);
  fingerprints.forEach((digest, i) => list.set(new Uint8Array(digest), i * 32));
  const result = await crypto.subtle.digest('SHA-256', list);
  signal?.throwIfAborted();
  return 'sha256-v1:' + Array.from(new Uint8Array(result), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function applyDialogueSample(result: LocalComicIdentification, chapter: Record<string, unknown>): void {
  const panels = Array.isArray(chapter.panels) ? chapter.panels.slice(0, 100) : [];
  const languages = new Map<string, number>();
  const samples: string[] = [];
  for (const raw of panels) {
    const lines = asRecord(raw).dialogues;
    if (!Array.isArray(lines)) continue;
    for (const line of lines.slice(0, 20)) {
      const info = asRecord(line);
      const language = evidenceLanguage(info.lang);
      if (language) languages.set(language, (languages.get(language) ?? 0) + 1);
      if (typeof info.original_jp === 'string') samples.push(info.original_jp.slice(0, 200));
    }
  }
  const ranked = [...languages].sort((a, b) => b[1] - a[1]);
  const language = ranked[0] && ranked[0][1] > (ranked[1]?.[1] ?? 0)
    ? ranked[0][0] : languageFromLocalText(samples);
  setEvidence(result, { language }, 'text', 0.80);
  const direction = directionFromMetadata(chapter.reading_direction ?? chapter.panel_order);
  setEvidence(result, { direction }, 'kanapanel', 0.90);
}

async function inspectArchive(zip: ComicZipIndex, result: LocalComicIdentification): Promise<Blob | undefined> {
  const entries = zip.entries;
  const byPath = new Map(entries.map((entry) => [entry.name, entry]));
  const findBase = (name: string) => entries.find((item) => item.name.split('/').at(-1)?.toLowerCase() === name);
  const images = orderedImages(entries);
  let cover: IndexedEntry | undefined;
  let first = images[0];
  const opfName = epubPackagePath(await fromEntry(zip, byPath.get('META-INF/container.xml')));
  if (opfName) {
    const epub = epubMetadata(await fromEntry(zip, byPath.get(opfName)), opfName);
    setEvidence(result, epub.metadata, 'epub', 0.94);
    cover = epub.coverPath ? byPath.get(epub.coverPath) : undefined;
    const paths: string[] = [];
    const completeSpine = epub.spine.length <= 24 || epub.spine.every((item) => item.image);
    for (const item of completeSpine ? epub.spine : epub.spine.slice(0, 8)) {
      if (item.image) paths.push(item.path);
      else paths.push(...epubDocumentImages(await fromEntry(zip, byPath.get(item.path), 256 * 1024), item.path));
    }
    const pages = paths.filter((path) => byPath.has(path) && PAGE.test(path));
    if (completeSpine && pages.length) setEvidence(result, { pageCount: pages.length }, 'epub', 0.95);
    first = (pages[0] && byPath.get(pages[0])) || first;
  }
  const comicInfo = findBase('comicinfo.xml');
  if (comicInfo) {
    const info = comicInfoMetadata(await fromEntry(zip, comicInfo));
    setEvidence(result, info.metadata, 'comicinfo', 0.97);
    if (info.coverIndex !== undefined) cover ??= images[info.coverIndex];
  }
  const annotation = entries.find((item) => /\.mokuro$/i.test(item.name));
  if (annotation) {
    const annotationData = jsonRecord(await fromEntry(zip, annotation, DIALOGUE_LIMIT));
    setEvidence(result, mokuroMetadata(annotationData), 'mokuro', 0.91);
    const path = Array.isArray(annotationData.pages) ? asRecord(annotationData.pages[0]).img_path : undefined;
    if (typeof path === 'string') first = byPath.get(path.replaceAll('\\', '/')) ?? first;
  }
  const manifestFile = findBase('manifest.json');
  if (manifestFile) {
    const manifest = jsonRecord(await fromEntry(zip, manifestFile));
    const isKanaPanel = typeof manifest.series_title === 'string' && Array.isArray(manifest.chapters);
    if (isKanaPanel) {
      setEvidence(result, kanapanelMetadata(manifest), 'kanapanel', 0.98);
      if (typeof manifest.cover_image_url === 'string') {
        const coverName = manifest.cover_image_url.split(/[?#]/)[0].replaceAll('\\', '/');
        cover ??= byPath.get(coverName) ?? findBase(coverName.split('/').at(-1)?.toLowerCase() ?? '');
      }
      const firstChapter = findBase('data.json');
      if (firstChapter) {
        const chapter = jsonRecord(await fromEntry(zip, firstChapter, DIALOGUE_LIMIT));
        applyDialogueSample(result, chapter);
        if ((manifest.chapters as unknown[]).length === 1) {
          setEvidence(result, { chapter: ordinal(chapter.chapter_number) }, 'kanapanel', 0.99);
          if (Array.isArray(chapter.panels)) {
            const pageNumbers = chapter.panels.map((panel) => asRecord(panel).page_number);
            if (pageNumbers.length && pageNumbers.every((number) => typeof number === 'number' && number > 0)) {
              setEvidence(result, { pageCount: new Set(pageNumbers).size }, 'kanapanel', 0.99);
            }
          }
        }
      }
    }
  }
  if (images.length && !opfName && !manifestFile) {
    setEvidence(result, { pageCount: images.length }, annotation ? 'mokuro' : comicInfo ? 'comicinfo' : 'existing', 0.98);
  }
  const namedCover = images.find((image) => /(?:^|\/)(?:front(?:[-_ ]?cover)?|cover|folder)\.[^/]+$/i.test(image.name));
  for (const item of new Set([cover, namedCover, first])) {
    if (!item || !COMIC_COVER_EXT.test(item.name)) continue;
    const bytes = await zip.read(item, COVER_LIMIT);
    if (!bytes) continue;
    const image = await resizeComicCover(new Blob([bytes]));
    if (image) return image;
  }
}

function identificationName(files: readonly File[], folder?: string): string | undefined {
  return files.find((item) => !PAGE.test(item.name) && !/^(?:comicinfo\.xml|manifest\.json|data\.json)$/i.test(item.name))?.name
    ?? folder ?? files[0]?.name;
}

/** Read only local documents. Missing or unreadable metadata never prevents the original importer from opening a file. */
export async function identifyComic(files: readonly File[], options: IdentifyComicOptions = {}): Promise<LocalComicIdentification> {
  const { signal } = options;
  signal?.throwIfAborted();
  const sidecars = files.filter((file) => /\.opf$/i.test(file.name));
  files = files.filter((file) => !/\.opf$/i.test(file.name));
  const firstPage = orderedImages(files)[0];
  const relativePath = firstPage?.webkitRelativePath?.split('/').slice(0, -1).join('/');
  const folder = options.folder || relativePath;
  const name = identificationName(files, folder);
  const result: LocalComicIdentification = { metadata: {}, provenance: {}, fingerprint: '' };
  if (name) setEvidence(result, parseComicFilename(name), name === folder ? 'folder' : 'filename', 0.60);
  if (folder) setEvidence(result, parseComicFilename(folder), 'folder', 0.58);
  const document = files.find((file) => ARCHIVE.test(file.name) || /\.pdf$/i.test(file.name));
  try {
    if (document && ARCHIVE.test(document.name)) {
      result.cover = await inspectArchive(options.archiveIndex ?? await openComicZip(document, signal), result);
    } else if (document) {
      setEvidence(result, await pdfMetadata(document, signal), 'pdf', 0.90);
      if (typeof window !== 'undefined' && typeof window.document !== 'undefined') {
        const { readLocalPdfPreview } = await import('./importPdf');
        const preview = await readLocalPdfPreview(document, signal);
        setEvidence(result, preview.metadata, 'pdf', 0.96);
        setEvidence(result, { language: preview.textLanguage }, 'text', 0.80);
        if (preview.cover) result.cover = await resizeComicCover(preview.cover);
      }
    } else {
      const annotation = files.find((file) => /\.mokuro$/i.test(file.name));
      if (annotation && annotation.size <= DIALOGUE_LIMIT) {
        setEvidence(result, mokuroMetadata(jsonRecord(await annotation.text())), 'mokuro', 0.91);
      }
      const comicInfo = files.find((file) => /^comicinfo\.xml$/i.test(file.name));
      const info = comicInfo && comicInfo.size <= EMBEDDED_LIMIT ? comicInfoMetadata(await comicInfo.text()) : undefined;
      if (info) setEvidence(result, info.metadata, 'comicinfo', 0.97);
      const manifestFile = files.find((file) => /^manifest\.json$/i.test(file.name));
      const firstChapter = files.find((file) => /^data\.json$/i.test(file.name));
      if (manifestFile && manifestFile.size <= EMBEDDED_LIMIT) {
        setEvidence(result, kanapanelMetadata(jsonRecord(await manifestFile.text())), 'kanapanel', 0.98);
      }
      if (firstChapter && firstChapter.size <= DIALOGUE_LIMIT) {
        const chapter = jsonRecord(await firstChapter.text());
        applyDialogueSample(result, chapter);
        if (files.filter((file) => /^data\.json$/i.test(file.name)).length === 1) {
          setEvidence(result, { chapter: ordinal(chapter.chapter_number) }, 'kanapanel', 0.99);
          if (Array.isArray(chapter.panels)) {
            const pageNumbers = chapter.panels.map((panel) => asRecord(panel).page_number);
            if (pageNumbers.length && pageNumbers.every((number) => typeof number === 'number' && number > 0)) {
              setEvidence(result, { pageCount: new Set(pageNumbers).size }, 'kanapanel', 0.99);
            }
          }
        }
      }
      const images = orderedImages(files);
      const cover = images[info?.coverIndex ?? 0];
      if (cover) result.cover = await resizeComicCover(cover);
      if (images.length && !firstChapter) setEvidence(result, { pageCount: images.length }, 'existing', 0.98);
    }
  } catch {
    signal?.throwIfAborted();
    // The original importer remains responsible for validation and reader-facing format errors.
  }
  if (sidecars.length === 1 && sidecars[0].size <= EMBEDDED_LIMIT) {
    signal?.throwIfAborted();
    try {
      const metadata = externalOpfMetadata(await sidecars[0].text());
      setEvidence(result, metadata, 'epub', 0.88, 'OPF');
    } catch {
      signal?.throwIfAborted();
    }
  }
  const existing = options.library && matchExistingComicSeries(result.metadata, options.library);
  if (existing) setEvidence(result, existing, 'existing', 0.64);
  result.fingerprint = await fingerprintComic(files, signal);
  signal?.throwIfAborted();
  return result;
}
