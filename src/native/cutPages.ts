import type { ChapterData, NormalizedBox2D, PanelData } from '../types/reader';
import {
  assignDialoguesToDetectedPanels,
  box2dToPixelRect,
  detectPanelBoxesFromGrayscale,
  findWholePageIndexes,
  sortPanelBoxes,
} from '../utils/panelSplitter';
import { replaceChapter, saveImage } from './comicStore';
import { DEVICE_PREFIX, resolveMediaUrl } from './devicePaths';
import { isBrowserComicFile, readBrowserComicFile } from './browserComicFiles';

/** Wide enough to see the gaps between panels, small enough for a phone. */
const DETECT_WIDTH = 480;

function draw(image: ImageBitmap, x: number, y: number, w: number, h: number, scale: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(w * scale));
  canvas.height = Math.max(1, Math.round(h * scale));
  const context = canvas.getContext('2d', { willReadFrequently: scale < 1 });
  if (!context) throw new Error('This device could not open the picture.');
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, x, y, w, h, 0, 0, canvas.width, canvas.height);
  return canvas;
}

function findBoxes(image: ImageBitmap): NormalizedBox2D[] {
  const small = draw(image, 0, 0, image.width, image.height, Math.min(1, DETECT_WIDTH / image.width));
  const { data } = small.getContext('2d')!.getImageData(0, 0, small.width, small.height);
  const gray = new Uint8Array(small.width * small.height);
  for (let i = 0; i < gray.length; i += 1) {
    gray[i] = Math.round(0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2]);
  }
  return detectPanelBoxesFromGrayscale(gray, small.width, small.height);
}

/** Cuts the pages of a comic that is saved on this device. Nothing leaves the device. */
export async function cutDeviceChapter(
  chapter: ChapterData,
  dataUrl: string,
  /** The side its pages are read from. */
  direction: 'rtl' | 'ltr',
  onProgress: (done: number, total: number) => void
): Promise<ChapterData> {
  const folder = dataUrl.slice(DEVICE_PREFIX.length).replace(/\/[^/]*$/, '');
  const wholePages = findWholePageIndexes(chapter.panels);
  const panels: PanelData[] = [];
  let done = 0;
  for (const [i, page] of chapter.panels.entries()) {
    if (!wholePages.has(i)) {
      panels.push(page);
      continue;
    }
    onProgress(done, wholePages.size);
    const blob = isBrowserComicFile(page.image_url)
      ? await readBrowserComicFile(page.image_url)
      : await (await fetch(resolveMediaUrl(page.image_url))).blob();
    const image = await createImageBitmap(blob);
    const boxes = sortPanelBoxes(findBoxes(image), direction);
    const original = { page_image_url: page.page_image_url || page.image_url };
    if (boxes.length < 2) {
      panels.push({ ...page, ...original, is_panel_cut: true });
    } else {
      const lines = assignDialoguesToDetectedPanels(page.dialogues, boxes);
      for (const [n, box] of boxes.entries()) {
        const { left, top, width, height } = box2dToPixelRect(box, image.width, image.height, 4);
        const picture = await new Promise<Blob | null>((resolve) =>
          draw(image, left, top, width, height, 1).toBlob(resolve, 'image/jpeg', 0.9)
        );
        if (!picture) throw new Error('A panel could not be saved on this device.');
        const number = String(n + 1).padStart(2, '0');
        panels.push({
          ...page,
          ...original,
          panel_id: `${page.panel_id}_c${number}`,
          page_number: page.page_number ?? i + 1,
          panel_index: n + 1,
          image_url: await saveImage(folder, `cut_${String(i + 1).padStart(3, '0')}_${number}.jpg`, picture),
          alt: `${page.alt ?? `Page ${i + 1}`}, panel ${n + 1}`,
          is_panel_cut: true,
          panel_bbox: box,
          dialogues: lines[n] ?? [],
        });
      }
    }
    image.close();
    done += 1;
  }
  const cut: ChapterData = { ...chapter, panels, panel_split_mode: 'gutter', panel_order: direction, updated_at: Date.now() };
  await replaceChapter(cut, dataUrl);
  return cut;
}
