import type { ChapterData } from '../types/reader';

const COMIC_FILE_EXTENSION = /\.(?:pdf|png|jpe?g|webp|gif|epub|zip|cbz|mokuro)$/i;
const CHAPTER_MARKER = /(?:\b(?:chapter|ch|episode|ep)\s*[-.]?\s*([0-9]+)\b|(?:الفصل|الحلقة|ตอน(?:ที่)?)\s*([0-9]+)|第\s*([0-9]+)\s*[話话章回])/giu;
const VOLUME_MARKER = /(?:\b(?:volume|vol)\s*[-.]?\s*([0-9]+)\b|(?:المجلد|เล่ม(?:ที่)?)\s*([0-9]+)|第\s*([0-9]+)\s*[巻卷])/giu;

function asciiDigits(text: string): string {
  return text.normalize('NFKC').replace(/[٠-٩۰-۹๐-๙]/gu, (digit) => String(digit.codePointAt(0)! & 15));
}

export function validVolume(value: unknown): number | undefined {
  const amount = typeof value === 'string' && /^\d+$/u.test(value) ? Number(value) : value;
  return typeof amount === 'number' && Number.isInteger(amount) && amount >= 1 && amount <= 9999 ? amount : undefined;
}

/** Volume stays in the stable chapter ID, including on older clients and account sync. */
export function uploadChapterId(chapter: number, volume?: number): string {
  return `chapter_${String(chapter).padStart(4, '0')}${volume ? `_v${String(volume).padStart(4, '0')}` : ''}`;
}

export function chapterVolume(chapterId: string): number | undefined {
  return validVolume(/^chapter_\d{4,5}_v(\d{4})$/u.exec(chapterId)?.[1]);
}

export function placeUploadedChapter(chapter: ChapterData, chapterNumber: number, volume?: number): ChapterData {
  const title = chapter.title === `Chapter ${chapter.chapter_number}` ? `Chapter ${chapterNumber}` : chapter.title;
  const titleKana = chapter.title_kana === chapter.title ? title : chapter.title_kana;
  return { ...chapter, chapter_id: uploadChapterId(chapterNumber, volume), chapter_number: chapterNumber, title, title_kana: titleKana };
}

/** Suggest safe, editable metadata from a selected file name without sending it anywhere. */
export function suggestComicMetadata(filename: string): { title: string; author: string } {
  const leafName = filename.replaceAll('\\', '/').split('/').pop() ?? '';
  const stem = leafName
    .replace(COMIC_FILE_EXTENSION, '')
    .replace(/[._]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const bracketedCredit = stem.match(/^\[([^\]]{2,60})\]\s+(.+)$/);
  const title = (bracketedCredit?.[2] || stem).trim();

  return { title, author: bracketedCredit?.[1].trim() || '' };
}

interface ComicGrouping {
  title: string;
  author: string;
  chapter?: number;
  volume?: number;
}

const PAGE_NAME = /^(?:(?:page|p|scan|image|รูป|หน้า|صفحة)\s*[- ]*)?\d+$/iu;

/** Prefer explicit chapter and volume markers in local filenames and folder names. */
export function suggestComicGrouping(files: readonly string[]): ComicGrouping {
  const candidates = files.map((filename) => {
    const path = filename.replaceAll('\\', '/').split('/').filter(Boolean);
    const leaf = path.pop() ?? '';
    const { title, author } = suggestComicMetadata(leaf);
    const segments = [...path.map((part) => suggestComicMetadata(part).title), title].map(asciiDigits);
    const across = (marker: RegExp) => {
      const numbers = new Set(segments.flatMap((part) => [...part.matchAll(marker)].map((match) =>
        validVolume(match[1] ?? match[2] ?? match[3]))).filter((number): number is number => number !== undefined));
      return numbers.size === 1 ? [...numbers][0] : undefined;
    };
    const names = segments.map((part) => part.replace(CHAPTER_MARKER, '').replace(VOLUME_MARKER, '')
      .replace(/(?:^|\s+)(?:page|scan|image|รูป|หน้า|صفحة)\s*[- ]*\d+$/iu, '')
      .replace(/\(\s*\)|\[\s*\]/gu, '').replace(/[\s:–—-]+$/u, '').replace(/^[\s:–—-]+/u, '')
      .replace(/\s+/gu, ' '));
    let titleIndex = names.length - 1;
    while (titleIndex >= 0 && (!names[titleIndex] || PAGE_NAME.test(names[titleIndex]))) titleIndex -= 1;
    const sourceTitle = titleIndex >= 0 ? segments[titleIndex] : '';
    const hasMarker = [...sourceTitle.matchAll(CHAPTER_MARKER), ...sourceTitle.matchAll(VOLUME_MARKER)].length > 0;
    const leadingTitle = titleIndex === names.length - 1 && !hasMarker ? title : names[titleIndex];
    return { title: leadingTitle ?? '', author, chapter: across(CHAPTER_MARKER), volume: across(VOLUME_MARKER) };
  });
  const first: ComicGrouping = candidates[0] ?? { title: '', author: '' };
  const common = (key: 'chapter' | 'volume') =>
    candidates.every((item) => item[key] === first[key]) ? first[key] : undefined;
  const consistentTitle = candidates.every((item) => item.title.normalize('NFKC').toLowerCase() === first.title.normalize('NFKC').toLowerCase());
  return {
    title: consistentTitle ? first.title : '',
    author: first.author,
    chapter: consistentTitle ? common('chapter') : undefined,
    volume: consistentTitle ? common('volume') : undefined,
  };
}

/** Separate only fully marked page groups from the same series. Unmarked files stay together. */
export function groupUploadPages<T>(items: readonly T[], pathOf: (item: T) => string) {
  const groups = new Map<string, { chapter: number; volume?: number; items: T[] }>();
  let unclassified = 0;
  const titles = new Set<string>();
  for (const item of items) {
    const suggestion = suggestComicGrouping([pathOf(item)]);
    if (suggestion.title) titles.add(suggestion.title.normalize('NFKC').toLowerCase());
    if (!suggestion.chapter && !suggestion.volume) {
      unclassified += 1;
      continue;
    }
    const chapter = suggestion.chapter ?? 1;
    const key = uploadChapterId(chapter, suggestion.volume);
    const group = groups.get(key) ?? { chapter, volume: suggestion.volume, items: [] };
    group.items.push(item);
    groups.set(key, group);
  }
  return {
    hasMixedChapters: groups.size > 1 || (groups.size > 0 && titles.size > 1),
    groups: !unclassified && titles.size <= 1 ? [...groups.values()] : [],
  };
}

/** Exact metadata matches may share bytes. Keep them in the selection and ask before sending. */
export function hasPossibleDuplicateFiles(files: readonly Pick<File, 'name' | 'size' | 'lastModified'>[]): boolean {
  const seen = new Set<string>();
  return files.some((file) => {
    const key = JSON.stringify([file.name.normalize('NFKC').toLowerCase(), file.size, file.lastModified]);
    if (seen.has(key)) return true;
    seen.add(key);
    return false;
  });
}
