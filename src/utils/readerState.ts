import type {
  ChapterData,
  ChapterSummary,
  FontFamilyId,
  LanguageIslandItem,
  LetterSpacingId,
  LineHeightId,
  MangaBookmark,
  ReaderSettings,
  ReadingProgress,
  SeriesEntry,
  SeriesProgressRecord,
  ThemeId,
} from '../types/reader';
import { cleanLanguage, deviceLanguage, ENGLISH, JAPANESE, lettersJoin, menusFor } from './languages';
import { isBox } from './chapterShape';
import { cleanDictionaryAttribution } from './dictionary';
import { ALLOWED_GIGAVIEWER_HOSTS, makeFirestoreSafeId, seriesSlugForEpisodeUrl } from './gigaviewer';
import { sanitizeSpeechRate, sanitizeVoiceId } from './speech';
import { sanitizeWordTypeColours } from './wordTypes';
import { msg } from '../i18n/messages';

export { ALLOWED_GIGAVIEWER_HOSTS };

export const SETTINGS_STORAGE_KEY = 'kanapanel.settings.v1';
export const PROGRESS_STORAGE_KEY = 'kanapanel.progress.v2';
export const READ_CHAPTERS_STORAGE_KEY = 'kanapanel.read_chapters.v1';
export const ISLAND_STORAGE_KEY = 'kanapanel.language_island.v1';
export const BOOKMARKS_STORAGE_KEY = 'kanapanel.bookmarks.v1';
export const CUSTOM_SERIES_STORAGE_KEY = 'kanapanel.custom_series.v1';

export const MIN_FONT_SIZE = 18;
export const MAX_FONT_SIZE = 96;
export const MIN_TRANSLATION_SCALE = 0.8;
export const MAX_TRANSLATION_SCALE = 2.0;
export const MIN_ZOOM = 1;
export const MAX_ZOOM = 4;
export const MAX_READ_CHAPTERS = 500;

export const DEFAULT_SETTINGS: ReaderSettings = {
  fontSize: 28,
  fontWeight: 400,
  kanaReading: 'off',
  wordSpacing: 'original',
  wordBoundaries: 'off',
  wordTypeColours: {},
  pronunciationSize: 19,
  pronunciationStroke: 3,
  translationScale: 1.2,
  lineHeight: 'relaxed',
  letterSpacing: 'wide',
  fontFamily: 'biz-udpgothic',
  theme: 'dark-hc',
  showOriginalJp: false,
  selectableText: false,
  showSpeakerLabels: true,
  showRomaji: false,
  showPronunciationGuide: false,
  showIpa: false,
  showTranslation: false,
  wordRomaji: true,
  wordPronunciationGuide: true,
  wordIpa: true,
  wordEnglish: true,
  sentenceRomaji: true,
  sentencePronunciationGuide: true,
  sentenceIpa: true,
  sentenceEnglish: true,
  panelSwipeNext: 'left',
  panelZoomToBubble: false,
  panelKeepControls: false,
  ttsVoice: 'Kore',
  ttsRate: 1.0,
  readerLanguage: deviceLanguage(),
  menusInEnglish: false,
  letters: 'own',
  panelOrder: 'rtl',
  pageLayout: 'single',
  pageFit: 'width',
};

export interface ThemeDefinition {
  id: ThemeId;
  label: string;
  description: string;
  themeColor: string;
  previewBg: string;
  previewText: string;
  previewAccent: string;
}

export const THEME_OPTIONS: ThemeDefinition[] = [
  {
    id: 'dark-hc',
    label: msg('Dark High-Contrast'),
    description: msg('Pure black background, pure white text'),
    themeColor: '#000000',
    previewBg: '#000000',
    previewText: '#FFFFFF',
    previewAccent: '#FFFFFF',
  },
  {
    id: 'yellow-black',
    label: msg('Yellow on Black'),
    description: msg('Low-vision high contrast yellow text'),
    themeColor: '#000000',
    previewBg: '#000000',
    previewText: '#FFE600',
    previewAccent: '#FFE600',
  },
  {
    id: 'light-hc',
    label: msg('Light High-Contrast'),
    description: msg('Pure white background, pure black text'),
    themeColor: '#FFFFFF',
    previewBg: '#FFFFFF',
    previewText: '#000000',
    previewAccent: '#000000',
  },
  {
    id: 'sepia',
    label: msg('Sepia'),
    description: msg('Warm reduced-glare paper surface'),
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
    label: msg('System Sans'),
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

export function clampTranslationScale(scale: number): number {
  if (!Number.isFinite(scale)) return DEFAULT_SETTINGS.translationScale;
  const rounded = Math.round(scale * 20) / 20;
  return Math.min(MAX_TRANSLATION_SCALE, Math.max(MIN_TRANSLATION_SCALE, rounded));
}

export function scalePx(basePx: number, scale: number, minPx = 12, maxPx = 64): number {
  const safeScale = clampTranslationScale(scale);
  return Math.min(maxPx, Math.max(minPx, Math.round(basePx * safeScale)));
}

export function clampZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) return MIN_ZOOM;
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round(zoom * 100) / 100));
}

/** Size of the translation under the Japanese text, before `translationScale`. */
export function translationBasePx(fontSize: number): number {
  return Math.max(17, Math.round(fontSize * 0.64));
}

const MIN_TRANSLATION_PX = 14;
const MAX_TRANSLATION_PX = 52;

/** Size of the translation under the Japanese text. */
export function translationPx(settings: Pick<ReaderSettings, 'fontSize' | 'translationScale'>): number {
  return scalePx(translationBasePx(settings.fontSize), settings.translationScale, MIN_TRANSLATION_PX, MAX_TRANSLATION_PX);
}

/** Exact sizes during a pinch. The settings are rounded, which would swallow small movements. */
export interface TextSize {
  japanese: number;
  translation: number;
}

/** Makes the Japanese text and its translation larger or smaller together. */
export function pinchTextSize(size: TextSize, factor: number): TextSize {
  const within = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
  return {
    japanese: within(size.japanese * factor, MIN_FONT_SIZE, MAX_FONT_SIZE),
    translation: within(size.translation * factor, MIN_TRANSLATION_PX, MAX_TRANSLATION_PX),
  };
}

export function textSizeToSettings(size: TextSize): Pick<ReaderSettings, 'fontSize' | 'translationScale'> {
  const fontSize = clampFontSize(size.japanese);
  return { fontSize, translationScale: clampTranslationScale(size.translation / translationBasePx(fontSize)) };
}

export function sanitizeSettings(raw: unknown): ReaderSettings {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_SETTINGS };
  }
  const obj = raw as Record<string, unknown>;
  const fontSize = clampFontSize(typeof obj.fontSize === 'number' ? obj.fontSize : DEFAULT_SETTINGS.fontSize);
  const translationScale = clampTranslationScale(
    typeof obj.translationScale === 'number' ? obj.translationScale : DEFAULT_SETTINGS.translationScale
  );
  return {
    fontSize,
    fontWeight: obj.fontWeight === 700 ? 700 : DEFAULT_SETTINGS.fontWeight,
    translationScale,
    kanaReading: obj.kanaReading === 'above' || obj.kanaReading === 'below' ? obj.kanaReading : 'off',
    wordSpacing: obj.wordSpacing === 'small' || obj.wordSpacing === 'wide' ? obj.wordSpacing : 'original',
    wordBoundaries: obj.wordBoundaries === 'alternate' || obj.wordBoundaries === 'colour' || obj.wordBoundaries === 'underline' || obj.wordBoundaries === 'type'
      ? obj.wordBoundaries : 'off',
    wordTypeColours: sanitizeWordTypeColours(obj.wordTypeColours),
    // Older versions sized reading aids from both other sliders.
    pronunciationSize: typeof obj.pronunciationSize === 'number' && Number.isFinite(obj.pronunciationSize)
      ? Math.max(13, Math.min(64, Math.round(obj.pronunciationSize)))
      : scalePx(Math.max(15, Math.round(fontSize * 0.56)), translationScale, 13, 44),
    pronunciationStroke: typeof obj.pronunciationStroke === 'number' && Number.isFinite(obj.pronunciationStroke)
      ? Math.max(1, Math.min(5, Math.round(obj.pronunciationStroke)))
      : DEFAULT_SETTINGS.pronunciationStroke,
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
    selectableText:
      typeof obj.selectableText === 'boolean' ? obj.selectableText : DEFAULT_SETTINGS.selectableText,
    showSpeakerLabels:
      typeof obj.showSpeakerLabels === 'boolean' ? obj.showSpeakerLabels : DEFAULT_SETTINGS.showSpeakerLabels,
    showRomaji: typeof obj.showRomaji === 'boolean' ? obj.showRomaji : DEFAULT_SETTINGS.showRomaji,
    showPronunciationGuide: obj.showPronunciationGuide === true,
    // These older switches also controlled the IPA display.
    showIpa: typeof obj.showIpa === 'boolean' ? obj.showIpa : obj.showRomaji === true,
    showTranslation:
      typeof obj.showTranslation === 'boolean' ? obj.showTranslation : DEFAULT_SETTINGS.showTranslation,
    wordRomaji: obj.wordRomaji !== false,
    wordPronunciationGuide: obj.wordPronunciationGuide !== false,
    wordIpa: typeof obj.wordIpa === 'boolean' ? obj.wordIpa : obj.wordRomaji !== false,
    wordEnglish: obj.wordEnglish !== false,
    sentenceRomaji: obj.sentenceRomaji !== false,
    sentencePronunciationGuide: obj.sentencePronunciationGuide !== false,
    sentenceIpa: typeof obj.sentenceIpa === 'boolean' ? obj.sentenceIpa : obj.sentenceRomaji !== false,
    sentenceEnglish: obj.sentenceEnglish !== false,
    panelSwipeNext: obj.panelSwipeNext === 'right' ? 'right' : 'left',
    panelZoomToBubble: obj.panelZoomToBubble === true,
    panelKeepControls: obj.panelKeepControls === true,
    ttsVoice: sanitizeVoiceId(obj.ttsVoice),
    ttsRate: sanitizeSpeechRate(obj.ttsRate),
    // Settings from before 1.3.0 have no language and showed English. A phone in Japanese may belong to somebody
    // who learns it, and would lose the translation.
    readerLanguage:
      cleanLanguage(obj.readerLanguage) ??
      (DEFAULT_SETTINGS.readerLanguage === JAPANESE ? ENGLISH : DEFAULT_SETTINGS.readerLanguage),
    menusInEnglish: obj.menusInEnglish === true,
    letters: obj.letters === 'latin' || obj.letters === 'zhuyin' ? obj.letters : 'own',
    panelOrder: obj.panelOrder === 'ltr' ? 'ltr' : 'rtl',
    pageLayout: obj.pageLayout === 'spread' ? 'spread' : 'single',
    pageFit: obj.pageFit === 'page' ? 'page' : 'width',
  };
}

/** The language of the menus: the reader's own, unless they chose English. */
export const menusOf = (settings: ReaderSettings): string =>
  settings.menusInEnglish ? ENGLISH : menusFor(settings.readerLanguage);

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
      : '';
  const scrollY =
    typeof obj.scrollY === 'number' && Number.isFinite(obj.scrollY) && obj.scrollY >= 0
      ? Math.min(1000000, Math.round(obj.scrollY))
      : 0;
  const updatedAt =
    typeof obj.updatedAt === 'number' && Number.isFinite(obj.updatedAt) ? obj.updatedAt : Date.now();
  const readChapters = sanitizeReadChapters(obj.readChapters);
  return {
    seriesSlug,
    chapterId: obj.chapterId.trim().slice(0, 128),
    scrollY,
    ...sanitizePanelPlace(obj),
    readChapters,
    updatedAt,
    ...(typeof obj.baseRevision === 'string' && obj.baseRevision.length > 0 && obj.baseRevision.length <= 128 && { baseRevision: obj.baseRevision }),
  };
}

/** Revision held by one device when it read a progress document. */
export function progressRevision(record: SeriesProgressRecord | null | undefined): string | null {
  if (!record) return null;
  return record.revision ?? (record.updatedAt === undefined ? 'legacy:unknown' : `legacy:${record.updatedAt}`);
}

/** A write is safe only against the exact cloud state its device observed. */
export function canApplyProgressWrite(
  expectedRevision: string | null,
  current: SeriesProgressRecord | null | undefined,
): boolean {
  return expectedRevision === progressRevision(current);
}

/** An account response must agree with any position acknowledged while its request was in flight. */
export function canObserveProgressRead(
  atRequest: SeriesProgressRecord | null | undefined,
  acknowledged: SeriesProgressRecord | null | undefined,
  received: SeriesProgressRecord | null,
): boolean {
  // Undefined means the device has never observed the document. Null records a confirmed absence.
  const before = atRequest === undefined ? undefined : progressRevision(atRequest);
  const revision = acknowledged === undefined ? undefined : progressRevision(acknowledged);
  return revision === before || revision === progressRevision(received);
}

/** The panel part of a saved place; empty when it is missing or damaged. */
export function sanitizePanelPlace(obj: Record<string, unknown>): { panelId?: string; panelNumber?: number } {
  if (typeof obj.panelId !== 'string' || !obj.panelId || obj.panelId.length > 128) return {};
  const n = obj.panelNumber;
  return { panelId: obj.panelId, panelNumber: typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= 5000 ? n : 1 };
}

/** The languages of a saved word, without the ones that are meant when nothing is said. */
export function islandLanguages(lang: unknown, translationLang: unknown): Pick<LanguageIslandItem, 'lang' | 'translationLang'> {
  const of = cleanLanguage(lang) ?? JAPANESE;
  const to = cleanLanguage(translationLang) ?? ENGLISH;
  return { ...(of !== JAPANESE && { lang: of }), ...(to !== ENGLISH && { translationLang: to }) };
}

export interface IslandSourceInput {
  sourceSeriesSlug?: unknown;
  sourceChapterId?: unknown;
  sourcePanelId?: unknown;
  sourcePageNumber?: unknown;
  sourceBubbleIndex?: unknown;
}

export type IslandSourceFields = Pick<
  LanguageIslandItem,
  'sourceSeriesSlug' | 'sourceChapterId' | 'sourcePanelId' | 'sourcePageNumber' | 'sourceBubbleIndex'
>;

/** The place a saved line came from, keeping only values that fit the account rules. */
export function islandSourceFields(raw: IslandSourceInput): IslandSourceFields {
  const out: IslandSourceFields = {};
  for (const key of ['sourceSeriesSlug', 'sourceChapterId', 'sourcePanelId'] as const) {
    const value = raw[key];
    if (typeof value === 'string' && value) out[key] = value.slice(0, 128);
  }
  const page = raw.sourcePageNumber;
  if (typeof page === 'number' && Number.isInteger(page) && page >= 0 && page <= 100000) out.sourcePageNumber = page;
  const bubble = raw.sourceBubbleIndex;
  if (typeof bubble === 'number' && Number.isInteger(bubble) && bubble >= 0 && bubble <= 999) out.sourceBubbleIndex = bubble;
  return out;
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
      const dictionary = obj.kind === 'word' && cleanDictionaryAttribution(obj.dictionary);
      valid.push({
        id: obj.id,
        kind: obj.kind,
        kana: obj.kana.slice(0, 500),
        originalJp: typeof obj.originalJp === 'string' ? obj.originalJp.slice(0, 500) : obj.kana.slice(0, 500),
        romaji: typeof obj.romaji === 'string' ? obj.romaji.slice(0, 800) : '',
        translation: typeof obj.translation === 'string' ? obj.translation.slice(0, 800) : '',
        ...islandLanguages(obj.lang, obj.translationLang),
        ...(dictionary && { dictionary }),
        seriesTitle: typeof obj.seriesTitle === 'string' ? obj.seriesTitle.slice(0, 200) : '',
        chapterTitle: typeof obj.chapterTitle === 'string' ? obj.chapterTitle.slice(0, 200) : '',
        ...islandSourceFields(obj),
        savedAt: typeof obj.savedAt === 'number' ? obj.savedAt : Date.now(),
      });
    }
  }
  return valid;
}

/** Words of two languages can look the same, such as "no" in Spanish and English. */
export function makeIslandItemId(kind: 'word' | 'sentence', kana: string, language: string = JAPANESE): string {
  return makeFirestoreSafeId(kind, language === JAPANESE ? kana : `${language}:${kana}`);
}

export function upsertIslandItem(
  items: LanguageIslandItem[],
  next: Omit<LanguageIslandItem, 'id' | 'savedAt'>
): LanguageIslandItem[] {
  const id = makeIslandItemId(next.kind, next.kana, next.lang);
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

export function makeBookmarkId(seriesSlug: string, chapterId: string, panelId: string): string {
  return makeFirestoreSafeId('bm', `${seriesSlug}__${chapterId}__${panelId}`);
}

export function sanitizeBookmarks(raw: unknown): MangaBookmark[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const valid: MangaBookmark[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const obj = entry as Record<string, unknown>;
    const seriesSlug = typeof obj.seriesSlug === 'string' ? obj.seriesSlug.trim().slice(0, 80) : '';
    const chapterId = typeof obj.chapterId === 'string' ? obj.chapterId.trim().slice(0, 128) : '';
    const panelId = typeof obj.panelId === 'string' ? obj.panelId.trim().slice(0, 128) : '';
    if (!/^[a-z0-9-]{2,80}$/.test(seriesSlug) || !chapterId || !panelId) continue;

    const id =
      typeof obj.id === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(obj.id)
        ? obj.id
        : makeBookmarkId(seriesSlug, chapterId, panelId);
    if (seen.has(id)) continue;
    seen.add(id);

    const chapterNumber =
      typeof obj.chapterNumber === 'number' && Number.isFinite(obj.chapterNumber) && obj.chapterNumber >= 0
        ? Math.min(10000, obj.chapterNumber)
        : 0;
    const panelNumber =
      typeof obj.panelNumber === 'number' && Number.isFinite(obj.panelNumber) && obj.panelNumber >= 1
        ? Math.min(1000, Math.round(obj.panelNumber))
        : 1;
    const pageNumber =
      typeof obj.pageNumber === 'number' && Number.isFinite(obj.pageNumber) && obj.pageNumber >= 0
        ? Math.min(1000, Math.round(obj.pageNumber))
        : panelNumber;

    valid.push({
      id,
      seriesSlug,
      seriesTitle:
        typeof obj.seriesTitle === 'string' && obj.seriesTitle.trim()
          ? obj.seriesTitle.trim().slice(0, 200)
          : seriesSlug,
      chapterId,
      chapterNumber,
      chapterTitle: typeof obj.chapterTitle === 'string' ? obj.chapterTitle.trim().slice(0, 200) : '',
      panelId,
      panelNumber,
      pageNumber,
      snippet: typeof obj.snippet === 'string' ? obj.snippet.trim().slice(0, 300) : '',
      savedAt: typeof obj.savedAt === 'number' && Number.isFinite(obj.savedAt) ? obj.savedAt : Date.now(),
    });
    if (valid.length >= 300) break;
  }
  valid.sort((a, b) => b.savedAt - a.savedAt);
  return valid;
}

export function upsertBookmark(
  bookmarks: MangaBookmark[],
  next: Omit<MangaBookmark, 'id' | 'savedAt'> & { savedAt?: number }
): MangaBookmark[] {
  const id = makeBookmarkId(next.seriesSlug, next.chapterId, next.panelId);
  const record: MangaBookmark = {
    ...next,
    id,
    seriesTitle: (next.seriesTitle || next.seriesSlug).trim().slice(0, 200),
    chapterTitle: (next.chapterTitle || '').trim().slice(0, 200),
    snippet: (next.snippet || '').trim().slice(0, 300),
    savedAt: next.savedAt ?? Date.now(),
  };
  return [record, ...bookmarks.filter((bm) => bm.id !== id)].sort((a, b) => b.savedAt - a.savedAt);
}

export function removeBookmark(bookmarks: MangaBookmark[], id: string): MangaBookmark[] {
  return bookmarks.filter((bm) => bm.id !== id);
}

export function getSeriesBookmarks(bookmarks: MangaBookmark[], seriesSlug: string): MangaBookmark[] {
  return bookmarks
    .filter((bm) => bm.seriesSlug === seriesSlug)
    .sort((a, b) => b.savedAt - a.savedAt);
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

/** The final two panels, once the reader has reached most of the chapter. */
export function isNearChapterEnd(panelNumber: number, panelCount: number): boolean {
  return panelCount > 1 && panelNumber <= panelCount &&
    panelNumber >= Math.max(2, panelCount - 1, Math.ceil(panelCount * 0.8));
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
  let changed = false;
  const panels = (obj.panels as Record<string, unknown>[]).map((panel) => {
    let nextPanel = panel;
    if ('page_image_url' in panel && typeof panel.page_image_url !== 'string') {
      const { page_image_url: _drop, ...rest } = panel;
      nextPanel = rest;
    }
    const lines = nextPanel.dialogues as unknown[];
    let nextLines = lines;
    for (let j = 0; j < lines.length; j++) {
      const line = lines[j];
      if (!line || typeof line !== 'object' || Array.isArray(line)) continue;
      const entry = line as Record<string, unknown>;
      if ('page_bbox' in entry && !isBox(entry.page_bbox)) {
        if (nextLines === lines) nextLines = lines.slice();
        const { page_bbox: _drop, ...rest } = entry;
        nextLines[j] = rest;
      }
    }
    if (nextPanel === panel && nextLines === lines) return panel;
    changed = true;
    return nextLines === lines ? nextPanel : { ...nextPanel, dialogues: nextLines };
  });
  return { ok: true, data: (changed ? { ...obj, panels } : obj) as unknown as ChapterData };
}

export function validateMangaSeriesInput(input: {
  englishTitle?: string;
  title?: string;
  titleKana?: string;
  coverImageUrl?: string;
  originalAuthor?: string;
  sourcePublisher?: string;
  startUrl: string;
}): { ok: true; series: SeriesEntry } | { ok: false; error: string } {
  const englishTitle = (input.englishTitle ?? input.title ?? '').trim().slice(0, 160);
  const japaneseTitle = (input.title ?? input.englishTitle ?? '').trim().slice(0, 160);
  if (!englishTitle) {
    return { ok: false, error: 'Please enter a title.' };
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
      error: msg('This link is not from a supported site.'),
    };
  }
  const coverRaw = (input.coverImageUrl ?? '').trim().slice(0, 1000);
  if (coverRaw && !isSafeImageUrl(coverRaw)) {
    return { ok: false, error: 'Cover photo URL must start with https:// or /.' };
  }

  const originalAuthor = (input.originalAuthor ?? '').trim().slice(0, 160);
  const sourcePublisher = (input.sourcePublisher ?? '').trim().slice(0, 160) || host;

  const slug = seriesSlugForEpisodeUrl(parsed);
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
      original_author: originalAuthor || undefined,
      source_publisher: sourcePublisher,
      source_attribution: `Read from a link to ${sourcePublisher} (${host}). All rights belong to the original creator${originalAuthor ? ` (${originalAuthor})` : ''} and publisher.`,
    },
  };
}

/** The chosen fonts have Japanese letters only. Other languages get the fonts of the device, which knows them all. */
export function getFontCssFamily(fontId: FontFamilyId, language: string = JAPANESE): string {
  const id = language === JAPANESE ? fontId : 'system-sans';
  const match = FONT_OPTIONS.find((f) => f.id === id);
  return match ? match.cssFamily : FONT_OPTIONS[0].cssFamily;
}

/** Space between letters, except where it would pull the letters of a word apart. */
export const letterSpacingFor = (settings: Pick<ReaderSettings, 'letterSpacing'>, language: string): string =>
  lettersJoin(language) ? 'normal' : LETTER_SPACING_VALUES[settings.letterSpacing];
