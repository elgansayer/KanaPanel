import type {
  ChapterData,
  ChapterSummary,
  FontFamilyId,
  LanguageIslandItem,
  LetterSpacingId,
  LineHeightId,
  ReaderSettings,
  ReadingProgress,
  SeriesEntry,
  ThemeId,
} from '../types/reader';
import { ALLOWED_GIGAVIEWER_HOSTS, makeFirestoreSafeId } from './gigaviewer';
import { sanitizeSpeechRate, sanitizeVoiceId } from './japaneseAudio';

export { ALLOWED_GIGAVIEWER_HOSTS };

export const SETTINGS_STORAGE_KEY = 'kanapanel.settings.v1';
export const PROGRESS_STORAGE_KEY = 'kanapanel.progress.v2';
export const READ_CHAPTERS_STORAGE_KEY = 'kanapanel.read_chapters.v1';
export const ISLAND_STORAGE_KEY = 'kanapanel.language_island.v1';
export const CUSTOM_SERIES_STORAGE_KEY = 'kanapanel.custom_series.v1';

export const MIN_FONT_SIZE = 18;
export const MAX_FONT_SIZE = 56;
export const MIN_ZOOM = 1;
export const MAX_ZOOM = 4;
export const MAX_READ_CHAPTERS = 500;

export const DEFAULT_SETTINGS: ReaderSettings = {
  fontSize: 28,
  lineHeight: 'relaxed',
  letterSpacing: 'wide',
  fontFamily: 'biz-udpgothic',
  theme: 'dark-hc',
  showOriginalJp: false,
  showSpeakerLabels: true,
  showRomaji: false,
  showTranslation: false,
  ttsVoice: 'Kore',
  ttsRate: 1.0,
};

export interface ThemeDefinition {
  id: ThemeId;
  label: string;
  shortLabel: string;
  description: string;
  themeColor: string;
  previewBg: string;
  previewText: string;
  previewAccent: string;
}

export const THEME_OPTIONS: ThemeDefinition[] = [
  {
    id: 'dark-hc',
    label: 'Dark High-Contrast',
    shortLabel: 'Dark HC',
    description: 'Pure black background, pure white text',
    themeColor: '#000000',
    previewBg: '#000000',
    previewText: '#FFFFFF',
    previewAccent: '#FFFFFF',
  },
  {
    id: 'yellow-black',
    label: 'Yellow on Black',
    shortLabel: 'Yellow',
    description: 'Low-vision high contrast yellow text',
    themeColor: '#000000',
    previewBg: '#000000',
    previewText: '#FFE600',
    previewAccent: '#FFE600',
  },
  {
    id: 'light-hc',
    label: 'Light High-Contrast',
    shortLabel: 'Light HC',
    description: 'Pure white background, pure black text',
    themeColor: '#FFFFFF',
    previewBg: '#FFFFFF',
    previewText: '#000000',
    previewAccent: '#000000',
  },
  {
    id: 'sepia',
    label: 'Sepia',
    shortLabel: 'Sepia',
    description: 'Warm reduced-glare paper surface',
    themeColor: '#F5ECD7',
    previewBg: '#F5ECD7',
    previewText: '#231A10',
    previewAccent: '#6B4214',
  },
];

export const FONT_OPTIONS: { id: FontFamilyId; label: string; sample: string; cssFamily: string }[] = [
  {
    id: 'biz-udpgothic',
    label: 'BIZ UDPGothic',
    sample: 'UD ゴシック — あいう カタカナ',
    cssFamily: '"BIZ UDPGothic", "Hiragino Kaku Gothic ProN", sans-serif',
  },
  {
    id: 'noto-sans-jp',
    label: 'Noto Sans JP',
    sample: 'Noto Sans — あいう カタカナ',
    cssFamily: '"Noto Sans JP", "Hiragino Sans", sans-serif',
  },
  {
    id: 'system-sans',
    label: 'System Sans',
    sample: 'システム標準 — あいう カタカナ',
    cssFamily: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
  },
];

export const LINE_HEIGHT_VALUES: Record<LineHeightId, number> = {
  normal: 1.55,
  relaxed: 1.85,
  loose: 2.2,
};

export const LETTER_SPACING_VALUES: Record<LetterSpacingId, string> = {
  normal: '0.02em',
  wide: '0.07em',
  wider: '0.13em',
};

const VALID_THEMES = new Set<ThemeId>(['dark-hc', 'yellow-black', 'light-hc', 'sepia']);
const VALID_FONTS = new Set<FontFamilyId>(['biz-udpgothic', 'noto-sans-jp', 'system-sans']);
const VALID_LINE_HEIGHTS = new Set<LineHeightId>(['normal', 'relaxed', 'loose']);
const VALID_LETTER_SPACINGS = new Set<LetterSpacingId>(['normal', 'wide', 'wider']);

export function clampFontSize(size: number): number {
  if (!Number.isFinite(size)) return DEFAULT_SETTINGS.fontSize;
  return Math.min(MAX_FONT_SIZE, Math.max(MIN_FONT_SIZE, Math.round(size)));
}

export function clampZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) return MIN_ZOOM;
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round(zoom * 100) / 100));
}

export function sanitizeSettings(raw: unknown): ReaderSettings {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_SETTINGS };
  }
  const obj = raw as Record<string, unknown>;
  return {
    fontSize: clampFontSize(typeof obj.fontSize === 'number' ? obj.fontSize : DEFAULT_SETTINGS.fontSize),
    lineHeight: VALID_LINE_HEIGHTS.has(obj.lineHeight as LineHeightId)
      ? (obj.lineHeight as LineHeightId)
      : DEFAULT_SETTINGS.lineHeight,
    letterSpacing: VALID_LETTER_SPACINGS.has(obj.letterSpacing as LetterSpacingId)
      ? (obj.letterSpacing as LetterSpacingId)
      : DEFAULT_SETTINGS.letterSpacing,
    fontFamily: VALID_FONTS.has(obj.fontFamily as FontFamilyId)
      ? (obj.fontFamily as FontFamilyId)
      : DEFAULT_SETTINGS.fontFamily,
    theme: VALID_THEMES.has(obj.theme as ThemeId) ? (obj.theme as ThemeId) : DEFAULT_SETTINGS.theme,
    showOriginalJp: typeof obj.showOriginalJp === 'boolean' ? obj.showOriginalJp : DEFAULT_SETTINGS.showOriginalJp,
    showSpeakerLabels:
      typeof obj.showSpeakerLabels === 'boolean' ? obj.showSpeakerLabels : DEFAULT_SETTINGS.showSpeakerLabels,
    showRomaji: typeof obj.showRomaji === 'boolean' ? obj.showRomaji : DEFAULT_SETTINGS.showRomaji,
    showTranslation:
      typeof obj.showTranslation === 'boolean' ? obj.showTranslation : DEFAULT_SETTINGS.showTranslation,
    ttsVoice: sanitizeVoiceId(obj.ttsVoice),
    ttsRate: sanitizeSpeechRate(obj.ttsRate),
  };
}

export function sanitizeReadChapters(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim().slice(0, 128);
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
    if (out.length >= MAX_READ_CHAPTERS) break;
  }
  return out;
}

export function markChapterRead(readChapters: string[], chapterId: string): string[] {
  const clean = chapterId.trim().slice(0, 128);
  if (!clean) return sanitizeReadChapters(readChapters);
  if (readChapters.includes(clean)) return sanitizeReadChapters(readChapters);
  return sanitizeReadChapters([...readChapters, clean]);
}

export function toggleChapterRead(readChapters: string[], chapterId: string): string[] {
  const clean = chapterId.trim().slice(0, 128);
  if (!clean) return sanitizeReadChapters(readChapters);
  if (readChapters.includes(clean)) {
    return readChapters.filter((id) => id !== clean);
  }
  return markChapterRead(readChapters, clean);
}

export function isChapterRead(readChapters: string[], chapterId: string): boolean {
  return readChapters.includes(chapterId);
}

export function sanitizeProgress(raw: unknown): ReadingProgress | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.chapterId !== 'string' || !obj.chapterId.trim()) return null;
  const seriesSlug =
    typeof obj.seriesSlug === 'string' && obj.seriesSlug.trim()
      ? obj.seriesSlug.trim()
      : 'one-punch-man';
  const scrollY =
    typeof obj.scrollY === 'number' && Number.isFinite(obj.scrollY) && obj.scrollY >= 0
      ? Math.min(1000000, Math.round(obj.scrollY))
      : 0;
  const updatedAt =
    typeof obj.updatedAt === 'number' && Number.isFinite(obj.updatedAt) ? obj.updatedAt : Date.now();
  const readChapters = sanitizeReadChapters(obj.readChapters);
  return { seriesSlug, chapterId: obj.chapterId.trim().slice(0, 128), scrollY, readChapters, updatedAt };
}

export function sanitizeIslandItems(raw: unknown): LanguageIslandItem[] {
  if (!Array.isArray(raw)) return [];
  const valid: LanguageIslandItem[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const obj = entry as Record<string, unknown>;
    if (
      typeof obj.id === 'string' &&
      (obj.kind === 'word' || obj.kind === 'sentence') &&
      typeof obj.kana === 'string' &&
      obj.kana.trim()
    ) {
      valid.push({
        id: obj.id,
        kind: obj.kind,
        kana: obj.kana.slice(0, 500),
        originalJp: typeof obj.originalJp === 'string' ? obj.originalJp.slice(0, 500) : obj.kana.slice(0, 500),
        romaji: typeof obj.romaji === 'string' ? obj.romaji.slice(0, 800) : '',
        translation: typeof obj.translation === 'string' ? obj.translation.slice(0, 800) : '',
        seriesTitle: typeof obj.seriesTitle === 'string' ? obj.seriesTitle.slice(0, 200) : '',
        chapterTitle: typeof obj.chapterTitle === 'string' ? obj.chapterTitle.slice(0, 200) : '',
        savedAt: typeof obj.savedAt === 'number' ? obj.savedAt : Date.now(),
      });
    }
  }
  return valid;
}

export function makeIslandItemId(kind: 'word' | 'sentence', kana: string): string {
  return makeFirestoreSafeId(kind, kana);
}

export function upsertIslandItem(
  items: LanguageIslandItem[],
  next: Omit<LanguageIslandItem, 'id' | 'savedAt'>
): LanguageIslandItem[] {
  const id = makeIslandItemId(next.kind, next.kana);
  const existing = items.find((it) => it.id === id);
  const record: LanguageIslandItem = {
    ...next,
    id,
    savedAt: existing ? existing.savedAt : Date.now(),
  };
  return [record, ...items.filter((it) => it.id !== id)];
}

export function removeIslandItem(items: LanguageIslandItem[], id: string): LanguageIslandItem[] {
  return items.filter((it) => it.id !== id);
}

export function getAdjacentChapters(
  chapters: ChapterSummary[],
  currentChapterId: string
): { prev: ChapterSummary | null; next: ChapterSummary | null; currentIndex: number } {
  const idx = chapters.findIndex((c) => c.chapter_id === currentChapterId);
  if (idx === -1) {
    return { prev: null, next: null, currentIndex: -1 };
  }
  return {
    prev: idx > 0 ? chapters[idx - 1] : null,
    next: idx < chapters.length - 1 ? chapters[idx + 1] : null,
    currentIndex: idx,
  };
}

export function isSafeImageUrl(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('/')) return !trimmed.startsWith('//');
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function validateChapterJson(raw: unknown): { ok: true; data: ChapterData } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, error: 'File must contain a valid JSON object.' };
  }
  const obj = raw as Record<string, unknown>;
  if (typeof obj.chapter_id !== 'string' || !obj.chapter_id.trim()) {
    return { ok: false, error: 'Missing required string field: chapter_id.' };
  }
  if (!Array.isArray(obj.panels) || obj.panels.length === 0) {
    return { ok: false, error: 'Chapter JSON must contain a non-empty panels array.' };
  }
  for (let i = 0; i < obj.panels.length; i++) {
    const p = obj.panels[i] as Record<string, unknown>;
    if (
      !p ||
      typeof p.panel_id !== 'string' ||
      typeof p.image_url !== 'string' ||
      !isSafeImageUrl(p.image_url) ||
      !Array.isArray(p.dialogues)
    ) {
      return { ok: false, error: `Panel at index ${i} is missing valid panel_id, safe image_url, or dialogues array.` };
    }
  }
  return { ok: true, data: obj as unknown as ChapterData };
}

export function slugifySeriesName(name: string): string {
  const ascii = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return ascii.length >= 2 ? ascii : `manga-${Date.now().toString(36)}`;
}

export function validateMangaSeriesInput(input: {
  englishTitle?: string;
  title?: string;
  titleKana?: string;
  coverImageUrl?: string;
  startUrl: string;
}): { ok: true; series: SeriesEntry } | { ok: false; error: string } {
  const englishTitle = (input.englishTitle ?? input.title ?? '').trim().slice(0, 160);
  const japaneseTitle = (input.title ?? input.englishTitle ?? '').trim().slice(0, 160);
  if (!englishTitle) {
    return { ok: false, error: 'Please enter an English manga title.' };
  }
  const rawUrl = input.startUrl.trim();
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { ok: false, error: 'Please enter a valid https:// episode URL.' };
  }
  if (parsed.protocol !== 'https:') {
    return { ok: false, error: 'Episode URL must use https://.' };
  }
  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_GIGAVIEWER_HOSTS.has(host)) {
    return {
      ok: false,
      error: `Host "${host}" is not on the supported GigaViewer manga site list (e.g. tonarinoyj.jp, shonenjumpplus.com, comic-days.com, kuragebunch.com, sunday-webry.com).`,
    };
  }
  const coverRaw = (input.coverImageUrl ?? '').trim().slice(0, 1000);
  if (coverRaw && !isSafeImageUrl(coverRaw)) {
    return { ok: false, error: 'Cover photo URL must start with https:// or /.' };
  }

  const slug = slugifySeriesName(englishTitle || japaneseTitle);
  return {
    ok: true,
    series: {
      series_slug: slug,
      english_title: englishTitle,
      series_title: japaneseTitle || englishTitle,
      series_title_kana: (input.titleKana?.trim() || japaneseTitle || englishTitle).slice(0, 200),
      cover_image_url: coverRaw,
      source_site: host,
      start_url: parsed.toString(),
      manifest_url: `/data/scraped/${slug}/manifest.json`,
      chapter_count: 0,
      source_type: 'scraped',
      is_custom: true,
    },
  };
}

export function getFontCssFamily(fontId: FontFamilyId): string {
  const match = FONT_OPTIONS.find((f) => f.id === fontId);
  return match ? match.cssFamily : FONT_OPTIONS[0].cssFamily;
}

export function computePinchDistance(
  p1: { clientX: number; clientY: number },
  p2: { clientX: number; clientY: number }
): number {
  const dx = p1.clientX - p2.clientX;
  const dy = p1.clientY - p2.clientY;
  return Math.hypot(dx, dy);
}
