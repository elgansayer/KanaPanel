import { createBrowserOcrWorker, type LocalOcrOptions } from './browserLocalOcr';
import type { LocalOcrBox, LocalOcrPage } from './localOcrTypes';

const LOW_CONFIDENCE = 65;
const MAX_REGIONS_PER_PAGE = 8;
const CROP_PADDING = 0.025;

export interface LocalOcrContextCorrection {
  pageNumber: number;
  boxIndex: number;
  originalText: string;
  before: string[];
  after: string[];
}

export interface AppliedLocalOcrCorrection {
  pageNumber: number;
  boxIndex: number;
  text: string;
}

/** Selects unclear lines only when two nearby reliable lines can constrain a correction. */
export function contextualLocalCorrections(pages: LocalOcrPage[]): LocalOcrContextCorrection[] {
  const output: LocalOcrContextCorrection[] = [];
  pages.forEach((page, pageIndex) => {
    page.boxes.forEach((box, boxIndex) => {
      if (box.confidence === undefined || box.confidence >= LOW_CONFIDENCE || !box.text.trim()) return;
      const before = page.boxes.slice(0, boxIndex)
        .filter((candidate) => (candidate.confidence ?? 0) >= LOW_CONFIDENCE && candidate.text.trim())
        .slice(-2).map((candidate) => candidate.text.trim());
      const after = page.boxes.slice(boxIndex + 1)
        .filter((candidate) => (candidate.confidence ?? 0) >= LOW_CONFIDENCE && candidate.text.trim())
        .slice(0, 2).map((candidate) => candidate.text.trim());
      if (before.length + after.length < 2) return;
      output.push({ pageNumber: pageIndex + 1, boxIndex, originalText: box.text.trim(), before, after });
    });
  });
  return output;
}

/** Applies only server-approved replacements to the exact low-confidence local line. */
export function applyContextualCorrections(
  pages: LocalOcrPage[],
  corrections: AppliedLocalOcrCorrection[],
): LocalOcrPage[] {
  const updated = pages.map((page) => ({ ...page, boxes: page.boxes.map((box) => ({ ...box })) }));
  for (const correction of corrections) {
    const page = updated[correction.pageNumber - 1];
    const box = page?.boxes[correction.boxIndex];
    if (!box || box.confidence === undefined || box.confidence >= LOW_CONFIDENCE || !correction.text.trim()) continue;
    box.text = correction.text.trim();
    box.confidence = LOW_CONFIDENCE;
    page.text = page.boxes.map((item) => item.text).join('\n');
  }
  return updated;
}

export function uncertainLocalBoxes(page: LocalOcrPage): LocalOcrBox[] {
  return page.boxes.filter((box) =>
    box.confidence !== undefined && Number.isFinite(box.confidence) && box.confidence < LOW_CONFIDENCE && box.width > 0 && box.height > 0
  ).slice(0, MAX_REGIONS_PER_PAGE);
}

/** Keeps confident local lines and adds AI lines that do not duplicate their text or geometry. */
export function mergeAiFallbackPage(local: LocalOcrPage, aiBoxes: LocalOcrBox[]): LocalOcrPage {
  const kept = local.boxes.filter((box) => (box.confidence ?? 0) >= LOW_CONFIDENCE);
  const merged = [...kept];
  for (const aiBox of aiBoxes) {
    const duplicate = kept.some((localBox) => {
      if (localBox.text.trim().toLocaleLowerCase() === aiBox.text.trim().toLocaleLowerCase()) return true;
      const left = Math.max(aiBox.x, localBox.x);
      const top = Math.max(aiBox.y, localBox.y);
      const right = Math.min(aiBox.x + aiBox.width, localBox.x + localBox.width);
      const bottom = Math.min(aiBox.y + aiBox.height, localBox.y + localBox.height);
      const intersection = Math.max(0, right - left) * Math.max(0, bottom - top);
      const smallerArea = Math.min(aiBox.width * aiBox.height, localBox.width * localBox.height);
      return smallerArea > 0 && intersection / smallerArea > 0.3;
    });
    if (!duplicate) merged.push(aiBox);
  }
  return { text: merged.map((box) => box.text).join('\n'), boxes: merged };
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

  const worker = options.worker ?? await createBrowserOcrWorker(language);
  const ownsWorker = !options.worker;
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
      if (options.signal?.aborted) throw new DOMException('OCR cancelled.', 'AbortError');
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
    if (ownsWorker) await worker.terminate();
  }
}
