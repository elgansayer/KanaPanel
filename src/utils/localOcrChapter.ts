import type { ChapterData } from '../types/reader';
import { uploadChapterId } from './uploadSuggestions';

export interface LocalOcrRegion {
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface LocalOcrPageResult {
  text: string;
  boxes: LocalOcrRegion[];
}

export function buildLocalOcrChapter(
  files: File[],
  pages: LocalOcrPageResult[],
  options: { language: string; direction: 'horizontal' | 'vertical' | 'rtl'; number: number; volume?: number; title: string },
): { chapter: ChapterData; imagePaths: string[] } {
  if (files.length !== pages.length || files.length === 0) throw new Error('Each comic page needs one OCR result.');
  const chapterId = uploadChapterId(options.number, options.volume);
  const vertical = options.direction === 'vertical';
  const imagePaths = files.map((file, index) => {
    const extension = file.name.split('.').pop()?.toLowerCase() ?? '';
    const safeExtension = /^[a-z0-9]{1,5}$/.test(extension) ? extension : 'jpg';
    return `${chapterId}/page_${String(index + 1).padStart(4, '0')}.${safeExtension}`;
  });
  const panels = pages.map((page, index) => {
    const ordered = [...page.boxes].sort((a, b) => {
      if (vertical) return (b.x + b.width / 2) - (a.x + a.width / 2) || a.y - b.y;
      if (options.direction === 'rtl') return a.y - b.y || b.x - a.x;
      return a.y - b.y || a.x - b.x;
    });
    return {
      panel_id: `${chapterId}_page_${String(index + 1).padStart(4, '0')}`,
      page_number: index + 1,
      panel_index: 0,
      image_url: imagePaths[index],
      dialogues: ordered.filter((box) => box.text.trim()).map((box, lineIndex) => {
        const x = Math.max(0, Math.min(1, box.x));
        const y = Math.max(0, Math.min(1, box.y));
        const width = Math.max(0, Math.min(1 - x, box.width));
        const height = Math.max(0, Math.min(1 - y, box.height));
        const text = box.text.trim();
        return {
          speaker_id: `ocr_${index + 1}_${lineIndex + 1}`,
          lang: options.language,
          spaced_kana: text,
          original_jp: text,
          page_bbox: [Math.round(y * 1000), Math.round(x * 1000), Math.round((y + height) * 1000), Math.round((x + width) * 1000)] as [number, number, number, number],
          vertical,
        };
      }),
    };
  });
  return {
    chapter: {
      chapter_id: chapterId,
      chapter_number: options.number,
      title: options.title,
      local_ocr: true,
      panel_split_mode: 'none',
      panels,
    },
    imagePaths,
  };
}
