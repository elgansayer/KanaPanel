import { AnnotationMode, getDocument, GlobalWorkerOptions, PDFDataRangeTransport, VerbosityLevel } from 'pdfjs-dist/legacy/build/pdf.mjs';
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';
import rendererUrl from 'pdfjs-dist/legacy/build/pdf.renderer.min.mjs?url';
import { t } from '../i18n/messages';
import { asRecord } from './identificationEmbedded';
import { compactMetadata, evidenceLanguage, languageFromLocalText, metadataText, type ComicIdentificationMetadata } from './identificationModel';
import { MAX_PDF_BYTES } from './pdfUploadHelper';

const MAX_LOCAL_PDF_PAGES = 600;
const MAX_RENDERED_BYTES = 180 * 1024 * 1024;
const directories = { cMapUrl: 'cmaps', standardFontDataUrl: 'standard_fonts', wasmUrl: 'wasm' } as const;
const assets = import.meta.glob<string>(
  '../../node_modules/pdfjs-dist/{cmaps,standard_fonts,wasm}/*.{bcmap,pfb,ttf,wasm,js}',
  { eager: true, import: 'default', query: '?url&no-inline' },
);

// PDF-supplied resource names are resolved only against known packaged assets.
class PdfResources {
  async fetch({ kind, filename }: { kind: keyof typeof directories; filename: string }) {
    const url = assets[`../../node_modules/pdfjs-dist/${directories[kind]}/${filename}`];
    if (!url) throw new Error('Unknown PDF resource');
    const response = await fetch(url);
    if (!response.ok) throw new Error('PDF resource unavailable');
    return new Uint8Array(await response.arrayBuffer());
  }
}

interface PdfOptions {
  signal?: AbortSignal;
  page?: number;
  onProgress?: (done: number, total: number) => void;
  onPage?: (page: File) => Promise<void>;
}

async function canvasBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/webp', 0.9));
  if (!blob) throw new Error(t('This PDF page could not be opened.'));
  return blob;
}

const PDF_CHUNK = 256 * 1024;

/** Feed PDF.js slices of the on-device file on demand. No document bytes become a URL or network request. */
class LocalPdfRanges extends PDFDataRangeTransport {
  private closed = false;
  constructor(private readonly file: File, initial: Uint8Array) {
    super(file.size, initial, false);
  }
  requestDataRange(begin: number, end: number) {
    void this.file.slice(begin, end).arrayBuffer().then((buffer) => {
      if (!this.closed) this.onDataRange(begin, new Uint8Array(buffer));
    }).catch(() => {
      if (!this.closed) this.onDataRange(begin, new Uint8Array());
    });
  }
  abort() { this.closed = true; }
}

async function openLocalPdf(file: File, signal?: AbortSignal) {
  if (file.size > MAX_PDF_BYTES) throw new Error(t('This comic file is too large. Split it into files with fewer chapters.'));
  const length = Math.min(file.size, PDF_CHUNK);
  const data = new Uint8Array(await file.slice(0, length).arrayBuffer());
  signal?.throwIfAborted();
  GlobalWorkerOptions.workerSrc = workerUrl;
  GlobalWorkerOptions.rendererSrc = rendererUrl;
  return getDocument({
    ...(length < file.size ? { range: new LocalPdfRanges(file, data) } : { data }),
    rangeChunkSize: PDF_CHUNK,
    disableStream: true,
    disableAutoFetch: true,
    BinaryDataFactory: PdfResources,
    useWorkerFetch: false,
    enableXfa: false,
    verbosity: VerbosityLevel.ERRORS,
    maxImageSize: 40_000_000,
    canvasMaxAreaInBytes: 64 * 1024 * 1024,
  });
}

/** Obtain exact page count and an optional small first-page thumbnail before import. */
export async function readLocalPdfPreview(file: File, signal?: AbortSignal): Promise<{
  metadata: ComicIdentificationMetadata;
  cover?: Blob;
  textLanguage?: string;
}> {
  const task = await openLocalPdf(file, signal);
  let cancelPage: (() => void) | undefined;
  const coverCanvas = document.createElement('canvas');
  const abort = () => {
    cancelPage?.();
    void task.destroy().catch(() => {});
  };
  const timer = setTimeout(abort, 12000);
  signal?.addEventListener('abort', abort, { once: true });
  try {
    const pdf = await task.promise;
    const [document, prefs] = await Promise.all([
      pdf.getMetadata().catch(() => undefined),
      pdf.getViewerPreferences().catch(() => undefined),
    ]);
    const info = asRecord(document?.info);
    const embedded = document?.metadata;
    const field = (name: string, limit?: number) => {
      const value = embedded?.get(name);
      return metadataText(Array.isArray(value) ? value.filter((item) => typeof item === 'string').join(', ') : value, limit);
    };
    const pdfDirection = prefs instanceof Map ? prefs.get('Direction') : asRecord(prefs).Direction;
    const date = /^\d{4}(?:-\d{2})?(?:-\d{2})?/.exec(field('dc:date') ?? '')?.[0];
    const language = evidenceLanguage(field('dc:language') ?? info.Language);
    const metadata = compactMetadata({
      title: field('dc:title') ?? metadataText(info.Title),
      author: field('dc:creator') ?? metadataText(info.Author),
      publisher: field('dc:publisher'),
      description: field('dc:description', 3000) ?? metadataText(info.Subject, 3000),
      language,
      direction: pdfDirection === 'R2L' ? 'rtl' : pdfDirection === 'L2R' ? 'ltr' : undefined,
      publicationDate: date,
      publicationYear: date ? Number(date.slice(0, 4)) : undefined,
      pageCount: pdf.numPages,
    });
    let cover: Blob | undefined;
    let textLanguage: string | undefined;
    try {
      const first = await pdf.getPage(1);
      const original = first.getViewport({ scale: 1 });
      const viewport = first.getViewport({ scale: 480 / Math.max(original.width, original.height) });
      coverCanvas.width = Math.max(1, Math.ceil(viewport.width));
      coverCanvas.height = Math.max(1, Math.ceil(viewport.height));
      const render = first.render({ viewport, canvas: coverCanvas, annotationMode: AnnotationMode.DISABLE });
      cancelPage = () => render.cancel();
      const coverWork = render.promise.then(() => canvasBlob(coverCanvas), () => undefined).catch(() => undefined);
      const languageWork = !language ? first.getTextContent().then((content) =>
        languageFromLocalText(content.items.slice(0, 50).flatMap((item) => 'str' in item ? [item.str.slice(0, 200)] : [])),
      () => undefined) : Promise.resolve(undefined);
      [cover, textLanguage] = await Promise.all([coverWork, languageWork]);
      first.cleanup();
    } catch { signal?.throwIfAborted(); }
    signal?.throwIfAborted();
    return { metadata, cover, textLanguage };
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', abort);
    coverCanvas.width = 0;
    coverCanvas.height = 0;
    await task.destroy().catch(() => {});
  }
}

/** Renders a comic locally, with a single bounded canvas and no PDF scripts or external assets. */
export async function renderPdfPages(file: File, options: PdfOptions = {}): Promise<File[]> {
  const { signal, page, onProgress, onPage } = options;
  if (file.size > MAX_PDF_BYTES) throw new Error(t('This comic file is too large. Split it into files with fewer chapters.'));
  signal?.throwIfAborted();
  const task = await openLocalPdf(file, signal);
  const canvas = document.createElement('canvas');
  const results: File[] = [];
  let renderedBytes = 0;
  let cancelPage: (() => void) | undefined;
  const cancel = () => {
    cancelPage?.();
    void task.destroy().catch(() => {});
  };
  signal?.addEventListener('abort', cancel, { once: true });
  try {
    const pdf = await task.promise;
    if (page !== undefined && (page < 1 || page > pdf.numPages)) return [];
    if (page === undefined && pdf.numPages > MAX_LOCAL_PDF_PAGES) {
      throw new RangeError(t('This comic file is too large. Split it into files with fewer chapters.'));
    }
    for (let index = page ?? 1; index <= (page ?? pdf.numPages); index += 1) {
      signal?.throwIfAborted();
      const pdfPage = await pdf.getPage(index);
      const original = pdfPage.getViewport({ scale: 1 });
      const target = page === undefined ? 2200 : 1000;
      const viewport = pdfPage.getViewport({ scale: target / Math.max(original.width, original.height) });
      canvas.width = Math.max(1, Math.ceil(viewport.width));
      canvas.height = Math.max(1, Math.ceil(viewport.height));
      const render = pdfPage.render({ viewport, canvas, annotationMode: AnnotationMode.DISABLE });
      cancelPage = () => render.cancel();
      await render.promise;
      cancelPage = undefined;
      const blob = await canvasBlob(canvas);
      renderedBytes += blob.size;
      if (renderedBytes > MAX_RENDERED_BYTES) throw new RangeError(t('This comic file is too large. Split it into files with fewer chapters.'));
      const ext = blob.type === 'image/webp' ? 'webp' : 'png';
      const image = new File([blob], `page_${String(index).padStart(4, '0')}.${ext}`, { type: blob.type });
      if (onPage) await onPage(image);
      else results.push(image);
      pdfPage.cleanup();
      onProgress?.(index, pdf.numPages);
    }
    return results;
  } catch (error) {
    signal?.throwIfAborted();
    if (error instanceof RangeError) throw error;
    if ((error as { name?: string })?.name === 'PasswordException') throw new Error(t('This PDF is locked with a password.'));
    throw new Error(t('This PDF could not be opened.'));
  } finally {
    signal?.removeEventListener('abort', cancel);
    canvas.width = 0;
    canvas.height = 0;
    await task.destroy().catch(() => {});
  }
}
