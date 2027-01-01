import type { ChapterData, SeriesEntry } from '../types/reader';
import { computeUploadTagging, hasFuriganaForTagging, inferTags, uploadHints } from './comicTags';

export interface PreparedUploadTagging {
  hints: ReturnType<typeof uploadHints>;
  inferred: ReturnType<typeof inferTags>;
}

export type UploadTagChapter = Pick<ChapterData, 'chapter_id' | 'chapter_number' | 'title' | 'tag_suggestions' | 'tag_confidence' | 'panel_order'> & {
  panels: Array<{
    panel_id: string;
    image_url: string;
    dialogues: Array<{
      original_jp: string;
      lang?: string;
      ocr_lang?: string;
      vertical?: boolean;
      hasRomanisation?: boolean;
      hasTranslation?: boolean;
      hasFurigana?: boolean;
    }>;
  }>;
};

export interface UploadTagRequest {
  series: Pick<SeriesEntry, 'english_title' | 'language'>;
  chapters: UploadTagChapter[];
}

export type UploadTagResponse = PreparedUploadTagging;

const WORKER_TIMEOUT_MS = 3_000;
const MAX_TAG_CHAPTERS = 80;
const MAX_TAG_PANELS = 2_400;
const MAX_TAG_LINES = 6_000;
const MAX_TAG_TEXT_CHARS = 500_000;

function minimalInput(series: SeriesEntry, chapters: readonly ChapterData[]): UploadTagRequest {
  let panelsLeft = MAX_TAG_PANELS;
  let linesLeft = MAX_TAG_LINES;
  let textLeft = MAX_TAG_TEXT_CHARS;
  return {
    series: { english_title: series.english_title.slice(0, 200), language: series.language },
    chapters: chapters.slice(0, MAX_TAG_CHAPTERS).map((chapter) => ({
      chapter_id: chapter.chapter_id,
      chapter_number: chapter.chapter_number,
      title: chapter.title,
      tag_suggestions: chapter.tag_suggestions,
      tag_confidence: chapter.tag_confidence,
      panel_order: chapter.panel_order,
      panels: chapter.panels.slice(0, panelsLeft).map((panel, panelIndex) => {
        panelsLeft -= 1;
        const dialogues = panel.dialogues.slice(0, linesLeft).map((line) => {
          linesLeft -= 1;
          const original_jp = (line.original_jp ?? '').slice(0, Math.max(0, textLeft));
          textLeft -= original_jp.length;
          return {
            original_jp,
            lang: line.lang,
            ocr_lang: line.ocr_lang,
            ...(line.vertical && { vertical: true }),
            ...(hasFuriganaForTagging(line) && { hasFurigana: true }),
            ...((line.romaji?.trim() || line.tokens?.some((token) => token.romaji?.trim())) && { hasRomanisation: true }),
            ...((line.translation_en?.trim() || Object.values(line.translations ?? {}).some((text) => text.trim())) && { hasTranslation: true }),
          };
        });
        return {
          panel_id: panel.panel_id || String(panelIndex),
          image_url: '',
          dialogues,
        };
      }),
    })),
  };
}

/** Compute upload hints away from the reader thread and only send text metadata to the worker. */
export function backgroundUploadTagging(series: SeriesEntry, chapters: readonly ChapterData[]): Promise<PreparedUploadTagging> {
  const input = minimalInput(series, chapters);
  return new Promise((resolve) => {
    const fallback = () => resolve(computeUploadTagging(input.series, input.chapters.map((chapter) => ({ ...chapter, panels: [] }))));
    if (typeof Worker === 'undefined') {
      setTimeout(fallback, 0);
      return;
    }

    let worker: Worker | undefined;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    let finished = false;
    const finish = (result?: UploadTagResponse) => {
      if (finished) return;
      finished = true;
      clearTimeout(timeout);
      worker?.terminate();
      if (result) resolve(result);
      else fallback();
    };
    try {
      worker = new Worker(new URL('./uploadTagWorker.ts', import.meta.url), { type: 'module' });
      worker.onmessage = ({ data }: MessageEvent<UploadTagResponse>) => finish(data);
      worker.onerror = () => finish();
      worker.onmessageerror = () => finish();
      timeout = setTimeout(() => finish(), WORKER_TIMEOUT_MS);
      worker.postMessage(input);
    } catch {
      finish();
    }
  });
}
