import { t } from '../i18n/messages';
import { recognizeNativeLocalPage, supportsNativeLocalOcr } from '../native/localOcr';
import type { CloudQuotaStatus } from '../types/reader';
import { createBrowserOcrWorker, recognizeBrowserPages } from './browserLocalOcr';
import type { LocalOcrPage } from './localOcrTypes';
import { runConversion, type ConversionProgress } from './conversionClient';
import { buildLocalOcrChapter } from './localOcrChapter';
import { applyContextualCorrections, contextualLocalCorrections, mergeAiFallbackPage, retryBrowserLocalRegions, uncertainLocalBoxes } from './localOcrRetry';
import { importPageFiles, isUnprocessedImport } from './prepareComicImport';
import type { ImportSource } from './importQueue';
import { groupUploadPages } from './uploadSuggestions';

export type LocalOcrOptions = {
  ocrLanguage: string;
  ocrDirection: 'horizontal' | 'vertical' | 'rtl';
  allowCloudFallback: boolean;
  allowUncertainAiFallback: boolean;
  allowTextCorrection: boolean;
};

export const defaultLocalOcrOptions: LocalOcrOptions = {
  ocrLanguage: '', ocrDirection: 'horizontal', allowCloudFallback: false,
  allowUncertainAiFallback: false, allowTextCorrection: false,
};

export function canRecognizeImport(source: ImportSource) {
  if (source.kind !== 'pages' || !isUnprocessedImport(source)) return false;
  const pages = importPageFiles(source);
  return pages.length > 0 && pages.length === source.files.length &&
    pages.every((file) => /\.(png|jpe?g|webp)$/i.test(file.name)) &&
    !groupUploadPages(pages, (file) => file.webkitRelativePath || file.name).hasMixedChapters;
}

export async function recognizeImportPages(pages: File[], options: LocalOcrOptions & {
  readerLanguage?: string;
  chapterNumber: number;
  volume?: number;
  signal: AbortSignal;
  uid?: string;
  nativeOnly?: boolean;
  setStatusMessage: (message: string) => void;
  preview: (pages: File[], recognized: LocalOcrPage[]) => void;
  setProgress?: (progress: ConversionProgress) => void;
  setQuota?: (quota: CloudQuotaStatus) => void;
}) {
  const { ocrLanguage, ocrDirection, allowCloudFallback, allowUncertainAiFallback, allowTextCorrection,
    signal, uid, nativeOnly, readerLanguage = '', chapterNumber, volume, setStatusMessage, preview,
    setProgress = () => {}, setQuota } = options;
  if (!ocrLanguage) throw new Error(t('Choose the language printed on the pages.'));
  signal.throwIfAborted();
  let recognized: LocalOcrPage[] = [];
  preview(pages, []);
  const useNativeOcr = supportsNativeLocalOcr(ocrLanguage);
  if (nativeOnly && !useNativeOcr) throw new Error(t('Local OCR for this language is not available on this device.'));
  const browserWorker = useNativeOcr ? undefined : await createBrowserOcrWorker(ocrLanguage);
  try {
    signal.throwIfAborted();
    for (const [index, file] of pages.entries()) {
      signal.throwIfAborted();
      setStatusMessage(t('Reading page {done} of {total} on this device.', { done: index + 1, total: pages.length }));
      const page = useNativeOcr
        ? await recognizeNativeLocalPage(file, ocrLanguage)
        : (await recognizeBrowserPages([file], ocrLanguage, { signal: signal, worker: browserWorker }))[0];
      signal.throwIfAborted();
      recognized.push(page);
      preview(pages, [...recognized]);
    }
    if (!useNativeOcr) {
      recognized = await retryBrowserLocalRegions(pages, recognized, ocrLanguage, {
        signal: signal,
        worker: browserWorker,
        onProgress: (done, total) => setStatusMessage(t('Checking unclear text {done} of {total}.', { done, total })),
      });
    }
    signal.throwIfAborted();
  } finally {
    await browserWorker?.terminate();
  }
  preview(pages, [...recognized]);
  const contextualCorrections = allowTextCorrection ? contextualLocalCorrections(recognized) : [];
  const fallbackIndexes = recognized.flatMap((page, index) => {
    const noText = page.boxes.length === 0 && allowCloudFallback;
    const uncertain = allowUncertainAiFallback && uncertainLocalBoxes(page).length > 0;
    return noText || uncertain ? [index] : [];
  });
  if (uid && (fallbackIndexes.length > 0 || contextualCorrections.length > 0)) {
    setStatusMessage(contextualCorrections.length > 0
      ? t('Sending unclear OCR lines and nearby clear lines as text to Google Gemini, as you allowed. Page images are sent only if you also allowed image fallback. This uses one conversion.')
      : t('Sending only pages with missing or unclear text to AI, as you allowed. Clear local text stays in the comic. This uses one conversion.'));
    const fallbackForm = new FormData();
    fallbackForm.append('language', readerLanguage);
    fallbackForm.append('sourceLanguage', ocrLanguage);
    fallbackForm.append('corrections', JSON.stringify(contextualCorrections));
    fallbackForm.append('pageNumbers', JSON.stringify(fallbackIndexes.map((index) => index + 1)));
    fallbackForm.append('uncertainBoxIndices', JSON.stringify(Object.fromEntries(fallbackIndexes.map((index) => [
      String(index + 1), uncertainLocalBoxes(recognized[index]).map((box) => recognized[index].boxes.indexOf(box)),
    ]))));
    fallbackIndexes.forEach((index) => fallbackForm.append('files', pages[index], pages[index].name));
    const fallbackResponse = await runConversion('/api/upload/cloud-ocr/selected-pages', { body: fallbackForm }, setProgress, true, undefined, { uid, signal });
    signal.throwIfAborted();
    const fallbackPayload = await fallbackResponse.json();
    if (fallbackPayload.quota) setQuota?.(fallbackPayload.quota as CloudQuotaStatus);
    if (!fallbackResponse.ok) throw new Error(fallbackPayload.error || t('AI could not read the pages with no recognized text.'));
    if (allowTextCorrection && Array.isArray(fallbackPayload.corrections)) {
      recognized = applyContextualCorrections(recognized, fallbackPayload.corrections as Array<{ pageNumber: number; boxIndex: number; text: string }>);
    }
    const fallbackPages = Array.isArray(fallbackPayload.pages) ? fallbackPayload.pages as Array<{ pageNumber: number; dialogues?: Array<{ original_jp?: string; bbox?: [number, number, number, number] }> }> : [];
    for (const fallbackPage of fallbackPages) {
      const index = Number(fallbackPage.pageNumber) - 1;
      if (!Number.isInteger(index) || index < 0 || index >= recognized.length || !fallbackIndexes.includes(index)) continue;
      const boxes = (fallbackPage.dialogues ?? []).flatMap((line) => {
        if (typeof line.original_jp !== 'string' || !line.original_jp.trim()) return [];
        const [y0, x0, y1, x1] = line.bbox ?? [0, 0, 0, 0];
        return [{ text: line.original_jp, x: x0 / 1000, y: y0 / 1000, width: Math.max(0, x1 - x0) / 1000, height: Math.max(0, y1 - y0) / 1000 }];
      });
      if (boxes.length > 0) {
        recognized[index] = mergeAiFallbackPage(recognized[index], boxes);
      }
    }
    preview(pages, [...recognized]);
  }
  signal.throwIfAborted();
  return buildLocalOcrChapter(pages, recognized, {
    language: ocrLanguage, direction: ocrDirection, number: chapterNumber, volume, title: `Chapter ${chapterNumber}`,
  });
}
