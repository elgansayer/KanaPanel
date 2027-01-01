import { createWorker } from 'tesseract.js';
import type { LocalOcrBox, LocalOcrOptions, LocalOcrPage } from './browserLocalOcr';

const LOW_CONFIDENCE = 65;
const MAX_REGIONS_PER_PAGE = 8;
const CROP_PADDING = 0.025;

export function uncertainLocalBoxes(page: LocalOcrPage): LocalOcrBox[] {
  return page.boxes.filter((box) =>
    box.confidence !== undefined && Number.isFinite(box.confidence) && box.confidence < LOW_CONFIDENCE && box.width > 0 && box.height > 0
  ).slice(0, MAX_REGIONS_PER_PAGE);
}

/** Re-reads only low-confidence local OCR crops at 2x resolution. It never calls a cloud service. */
export async function retryBrowserLocalRegions(
  files: File[],
  pages: LocalOcrPage[],
  language: string,
  options: LocalOcrOptions = {},
): Promise<LocalOcrPage[]> {
  const targets = pages.flatMap((page, pageIndex) => uncertainLocalBoxes(page).map((box) => ({ pageIndex, box })));
  if (!targets.length) return pages;
  if (options.signal?.aborted) throw new DOMException('OCR cancelled.', 'AbortError');

  const code = ({
    ja: 'jpn', en: 'eng', zh: 'chi_sim', 'zh-hant': 'chi_tra', ko: 'kor', th: 'tha', ar: 'ara',
    es: 'spa', fr: 'fra', de: 'deu', it: 'ita', pt: 'por', ru: 'rus', vi: 'vie', hi: 'hin',
  } as Record<string, string>)[language.toLowerCase()];
  if (!code) throw new Error(`Browser OCR does not support ${language} yet.`);
  const worker = await createWorker(code, 1);
  try {
    const updated = pages.map((page) => ({ ...page, boxes: [...page.boxes] }));
    let done = 0;
    for (const { pageIndex, box } of targets) {
      if (options.signal?.aborted) throw new DOMException('OCR cancelled.', 'AbortError');
      const file = files[pageIndex];
      if (!file) continue;
      const bitmap = await createImageBitmap(file);
      const imageWidth = bitmap.width;
      const imageHeight = bitmap.height;
      const left = Math.max(0, Math.floor((box.x - CROP_PADDING) * imageWidth));
      const top = Math.max(0, Math.floor((box.y - CROP_PADDING) * imageHeight));
      const right = Math.min(imageWidth, Math.ceil((box.x + box.width + CROP_PADDING) * imageWidth));
      const bottom = Math.min(imageHeight, Math.ceil((box.y + box.height + CROP_PADDING) * imageHeight));
      const cropWidth = Math.max(1, right - left);
      const cropHeight = Math.max(1, bottom - top);
      const canvas = document.createElement('canvas');
      canvas.width = cropWidth * 2;
      canvas.height = cropHeight * 2;
      const context = canvas.getContext('2d');
      if (!context) {
        bitmap.close();
        continue;
      }
      context.drawImage(bitmap, left, top, cropWidth, cropHeight, 0, 0, canvas.width, canvas.height);
      bitmap.close();
      const result = await worker.recognize(canvas);
      const text = result.data.text.trim();
      const confidence = result.data.confidence;
      if (text && Number.isFinite(confidence) && confidence > (box.confidence ?? 0)) {
        const oldIndex = updated[pageIndex].boxes.indexOf(box);
        const replacement: LocalOcrBox = {
          text,
          x: left / imageWidth,
          y: top / imageHeight,
          width: cropWidth / imageWidth,
          height: cropHeight / imageHeight,
          confidence,
        };
        if (oldIndex >= 0) updated[pageIndex].boxes[oldIndex] = replacement;
      }
      done += 1;
      options.onProgress?.(done, targets.length);
    }
    return updated;
  } finally {
    await worker.terminate();
  }
}
