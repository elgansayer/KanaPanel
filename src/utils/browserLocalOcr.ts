import { createWorker } from 'tesseract.js';

export interface LocalOcrBox {
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
  confidence?: number;
}

export interface LocalOcrPage {
  text: string;
  boxes: LocalOcrBox[];
}

export interface LocalOcrOptions {
  signal?: AbortSignal;
  onProgress?: (done: number, total: number) => void;
  worker?: Awaited<ReturnType<typeof createBrowserOcrWorker>>;
}

export const languageCodes: Record<string, string> = {
  ja: 'jpn', en: 'eng', zh: 'chi_sim', 'zh-hant': 'chi_tra', ko: 'kor',
  th: 'tha', ar: 'ara', es: 'spa', fr: 'fra', de: 'deu', it: 'ita',
  pt: 'por', ru: 'rus', vi: 'vie', hi: 'hin',
};

/** Creates a worker using the app's bundled Tesseract runtime for both full-page and crop passes. */
export async function createBrowserOcrWorker(language: string) {
  const code = languageCodes[language.toLowerCase()];
  if (!code) throw new Error(`Browser OCR does not support ${language} yet.`);
  const runtimeBase = `${import.meta.env.BASE_URL}tesseract/`;
  return createWorker(code, 1, {
    workerPath: `${runtimeBase}worker.min.js`,
    corePath: runtimeBase,
    langPath: 'https://tessdata.projectnaptha.com/4.0.0',
    workerBlobURL: false,
  });
}

/** Tesseract runs in a worker. Images are passed to the local worker and never sent to an API. */
export async function recognizeBrowserPages(
  files: File[],
  language: string,
  options: LocalOcrOptions = {},
): Promise<LocalOcrPage[]> {
  if (options.signal?.aborted) throw new DOMException('OCR cancelled.', 'AbortError');
  const worker = options.worker ?? await createBrowserOcrWorker(language);
  const ownsWorker = !options.worker;
  try {
    const pages: LocalOcrPage[] = [];
    for (const [index, file] of files.entries()) {
      if (options.signal?.aborted) throw new DOMException('OCR cancelled.', 'AbortError');
      const result = await worker.recognize(file, undefined, { blocks: true });
      if (options.signal?.aborted) throw new DOMException('OCR cancelled.', 'AbortError');
      const bitmap = await createImageBitmap(file);
      const imageWidth = bitmap.width;
      const imageHeight = bitmap.height;
      bitmap.close();
      const lines = result.data.blocks?.flatMap((block) => block.paragraphs).flatMap((p) => p.lines) ?? [];
      pages.push({
        text: result.data.text.trim(),
        boxes: lines.filter((line) => line.text.trim()).map((line) => ({
          text: line.text.trim(),
          x: Math.max(0, line.bbox.x0 / imageWidth),
          y: Math.max(0, line.bbox.y0 / imageHeight),
          width: Math.max(0, (line.bbox.x1 - line.bbox.x0) / imageWidth),
          height: Math.max(0, (line.bbox.y1 - line.bbox.y0) / imageHeight),
          confidence: line.confidence,
        })),
      });
      options.onProgress?.(index + 1, files.length);
    }
    return pages;
  } finally {
    if (ownsWorker) await worker.terminate();
  }
}

export function browserOcrSupports(language: string): boolean {
  return language in languageCodes;
}
