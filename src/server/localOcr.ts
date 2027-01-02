import fs from 'node:fs';
import path from 'node:path';
import { createWorker } from 'tesseract.js';
import sharp from 'sharp';
import { ocrModelForLanguage } from '../utils/localOcrLanguages';
import { textDirection } from '../utils/languages';
import type { PageReading } from '../utils/pageReading';
import type { DialogueEntry, NormalizedBox2D } from '../types/reader';

export interface ServerLocalLine {
  text: string;
  confidence: number;
  /** Normalized [ymin, xmin, ymax, xmax], 0..1000. */
  bbox: NormalizedBox2D;
}

/** One Tesseract worker for a language, reused for every page of a reprocess job. */
export class ServerLocalOcr {
  private worker: Promise<Awaited<ReturnType<typeof createWorker>>> | null = null;

  constructor(private readonly language: string) {}

  private start() {
    if (!this.worker) {
      const cachePath = path.resolve(process.cwd(), 'data', 'cache', 'tesseract');
      fs.mkdirSync(cachePath, { recursive: true });
      this.worker = createWorker(ocrModelForLanguage(this.language), 1, {
        langPath: (process.env.KANAPANEL_TESSDATA_URL || 'https://tessdata.projectnaptha.com/4.0.0').replace(/\/+$/, ''),
        cachePath,
        logger: () => {},
      });
    }
    return this.worker;
  }

  async recognize<K>(pages: Array<{ key: K; buffer: Buffer }>): Promise<Map<K, ServerLocalLine[]>> {
    const output = new Map<K, ServerLocalLine[]>();
    if (pages.length === 0) return output;
    const worker = await this.start();
    for (const page of pages) {
      const meta = await sharp(page.buffer).metadata();
      const width = Math.max(1, meta.width || 1);
      const height = Math.max(1, meta.height || 1);
      const result = await worker.recognize(page.buffer, undefined, { blocks: true });
      const lines = result.data.blocks?.flatMap((block) => block.paragraphs).flatMap((paragraph) => paragraph.lines) ?? [];
      output.set(page.key, lines.flatMap((line) => {
        const text = line.text.trim();
        if (!text) return [];
        const x0 = Math.max(0, Math.min(width, line.bbox.x0));
        const y0 = Math.max(0, Math.min(height, line.bbox.y0));
        const x1 = Math.max(x0, Math.min(width, line.bbox.x1));
        const y1 = Math.max(y0, Math.min(height, line.bbox.y1));
        return [{
          text,
          confidence: line.confidence,
          bbox: [
            Math.round((y0 / height) * 1000),
            Math.round((x0 / width) * 1000),
            Math.round((y1 / height) * 1000),
            Math.round((x1 / width) * 1000),
          ] as NormalizedBox2D,
        }];
      }));
    }
    return output;
  }

  async close(): Promise<void> {
    const worker = this.worker;
    this.worker = null;
    if (!worker) return;
    try {
      await (await worker).terminate();
    } catch {
      // The worker is already gone.
    }
  }
}

/** Pages with no local text or any line below this confidence need cloud OCR. */
export const LOCAL_OCR_AI_CONFIDENCE = 65;

export type ServerOcrDirection = 'horizontal' | 'vertical' | 'rtl';

export function localLinesToDialogues(
  lines: ServerLocalLine[],
  language: string,
  direction: ServerOcrDirection,
): DialogueEntry[] {
  const sorted = [...lines].sort((a, b) => {
    if (direction === 'vertical') return (b.bbox[1] + b.bbox[3]) - (a.bbox[1] + a.bbox[3]) || a.bbox[0] - b.bbox[0];
    if (direction === 'rtl') return a.bbox[0] - b.bbox[0] || b.bbox[3] - a.bbox[3];
    return a.bbox[0] - b.bbox[0] || a.bbox[1] - b.bbox[1];
  });
  return sorted.map((line, index) => ({
    speaker_id: `ocr_${index + 1}`,
    lang: language,
    spaced_kana: line.text,
    original_jp: line.text,
    bbox: line.bbox,
    ...(direction === 'vertical' ? { vertical: true } : {}),
  }));
}

/** Server-side local OCR follows the same Japanese/vertical and RTL reading conventions as the app. */
export function localReadingDirection(language: string, direction: ServerOcrDirection): PageReading['direction'] {
  return direction === 'rtl' || direction === 'vertical' || textDirection(language) === 'rtl' ? 'rtl' : 'ltr';
}

/** A confident local page can be saved without calling AI; empty or uncertain pages cannot. */
export function localReadingNeedsAi(lines: ServerLocalLine[] | undefined, threshold = LOCAL_OCR_AI_CONFIDENCE): boolean {
  return !lines || lines.length === 0 || lines.some((line) => line.confidence < threshold);
}

export function localPageReading(lines: ServerLocalLine[], language: string, direction: ServerOcrDirection): PageReading {
  return {
    panelBoxes: [],
    dialogues: localLinesToDialogues(lines, language, direction),
    direction: localReadingDirection(language, direction),
  };
}
