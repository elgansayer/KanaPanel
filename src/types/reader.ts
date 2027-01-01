import type { DictionaryAttribution } from '../utils/dictionary';

export interface WordToken {
  surface: string;
  kana: string;
  romaji?: string;
  gloss?: string;
  /** The pronunciation in the International Phonetic Alphabet. */
  pronunciation?: string;
  dictionaryForm?: string;
  /** The grammatical category in context, labelled in the comic's language. */
  partOfSpeech?: string;
  /** A language-independent category for colouring words. */
  wordType?: WordType;
}

/** Normalized 2D bounding box `[ymin, xmin, ymax, xmax]` in 0..1000 coordinate space. */
export type NormalizedBox2D = [number, number, number, number];

/**
 * One line of a comic. The names are from when KanaPanel read only Japanese; saved comics and the store
 * app's older versions use them, so they stay.
 */
export interface DialogueEntry {
  speaker_id: string;
  /** Language of the text, as in `languages.ts`. Missing for Japanese. */
  lang?: string;
  /** OCR language evidence when the display language alone is ambiguous. */
  ocr_lang?: string;
  /** Japanese: the reading in spaced kana. Others: the text, with spaces between words if the language has none. */
  spaced_kana: string;
  /** The text as printed, in any language. */
  original_jp: string;
  /** The romanization. The field name is kept for compatibility with saved comics. */
  romaji?: string;
  /** A sentence-level guide in the International Phonetic Alphabet. */
  pronunciation?: string;
  translation_en?: string;
  /** Translations into languages other than English, by language. */
  translations?: Record<string, string>;
  /** Translations from the downloaded Google translator require attribution. */
  google_translated_languages?: string[];
  tokens?: WordToken[];
  /** Reader-selected word starts, as UTF-16 offsets into the trimmed printed text. */
  word_boundaries?: number[];
  /** Panel-relative normalized `[ymin, xmin, ymax, xmax]` (0..1000) for tappable speech-bubble overlays. */
  bbox?: NormalizedBox2D;
  /** Page-relative normalized `[ymin, xmin, ymax, xmax]` (0..1000) for tappable speech-bubble overlays on the uncut page. */
  page_bbox?: NormalizedBox2D;
  /** True when the text is set vertically, as in a Mokuro block. */
  vertical?: boolean;
  /** Source OCR box in page pixels `[x1, y1, x2, y2]`, from a Mokuro file. */
  mokuro_box?: [number, number, number, number];
  /** True for a line a reader corrected or typed, false or missing for OCR output. */
  reader_edited?: boolean;
  /** True for a speech bubble a reader added because OCR missed it. */
  reader_added?: boolean;
  /** The OCR text before the first reader edit, kept to notice a later OCR change. */
  ocr_original_jp?: string;
  /** The OCR reading before the first reader edit. */
  ocr_spaced_kana?: string;
  /** True when later OCR read this line differently; the reader edit was kept for review. */
  edit_conflict?: boolean;
  /** The newer OCR text kept for review when `edit_conflict` is true. */
  conflict_original_jp?: string;
  /** The newer OCR reading kept for review when `edit_conflict` is true. */
  conflict_spaced_kana?: string;
}

export const PAGE_IMAGE_FIELDS = ['page_image_url', 'source_page_url', 'uncut_image_url'] as const;

export interface PanelData {
  panel_id: string;
  page_number?: number;
  panel_index?: number;
  image_url: string;
  alt?: string;
  dialogues: DialogueEntry[];
  /** Original full-page normalized `[ymin, xmin, ymax, xmax]` (0..1000) if cropped from a page. */
  panel_bbox?: NormalizedBox2D;
  /** Address of the uncut page image this panel was cut from. */
  page_image_url?: string;
  /** True when image_url is already an individual cropped manga panel. */
  is_panel_cut?: boolean;
  /** The whole page this came from, set while its text could not be read yet so it can be tried again. */
  uncut_image_url?: string;
  /** Original page retained for an explicit OCR retry after a successful cut. */
  source_page_url?: string;
  /** Pixel size of the source page image, from a Mokuro file. */
  img_width?: number;
  img_height?: number;
}

export interface ChapterData {
  /** OCR was performed locally and this chapter remains private to the device. */
  local_ocr?: boolean;
  tag_suggestions?: string[];
  tag_confidence?: Record<string, number>;
  chapter_id: string;
  chapter_number: number;
  title: string;
  title_kana?: string;
  source_uri?: string;
  masked_bubbles?: boolean;
  is_live_scraped?: boolean;
  requires_purchase?: boolean;
  /** The side the pages were read from when they were cut without AI. Missing for the right. */
  panel_order?: 'rtl' | 'ltr';
  panel_split_mode?: 'ai' | 'gutter' | 'python' | 'none';
  /** When the server or the account last changed the panels, in ms. The newest copy wins. */
  updated_at?: number;
  panels: PanelData[];
}

export interface ChapterSummary {
  chapter_id: string;
  chapter_number: number;
  title: string;
  title_kana?: string;
  panel_count: number;
  data_url: string;
  source_uri?: string;
  has_spaced_kana?: boolean;
  has_panels_doc?: boolean;
  panels?: PanelData[];
}

export interface SeriesManifest {
  series_slug?: string;
  english_title?: string;
  series_title: string;
  series_title_kana?: string;
  cover_image_url?: string;
  source_url?: string;
  last_episode_url?: string;
  next_uri?: string | null;
  generated_at?: string;
  chapters: ChapterSummary[];
}

export type SeriesSourceType = 'bundled' | 'uploaded' | 'scraped';

export interface SeriesEntry {
  /** A previous, compatible set of locally stored pages can be restored. */
  can_restore_pages?: boolean;
  identification?: import('../utils/libraryIdentification').StoredComicIdentification;
  tags?: string[];
  tag_suggestions?: string[];
  /** Automatically suggested tags the reader explicitly removed. */
  removed_tags?: string[];
  description?: string;
  collection?: string;
  collection_order?: number;
  /** Original account slug when this entry has a separate public ID. */
  account_slug?: string;
  series_slug: string;
  english_title: string;
  series_title: string;
  series_title_kana: string;
  cover_image_url: string;
  source_site: string;
  start_url: string;
  last_episode_url?: string;
  manifest_url: string;
  chapter_count: number;
  source_type?: SeriesSourceType;
  is_custom?: boolean;
  is_community?: boolean;
  original_author?: string;
  source_publisher?: string;
  source_attribution?: string;
  /** Language of the comic, `und` if its words were not read. Missing in comics from before 1.3.0, which are Japanese. */
  language?: string;
  /** One of KanaPanel's own comics, which come with the app and the website. */
  is_gallery?: boolean;
  created_by_uid?: string;
  created_by_name?: string;
}

export interface LibraryCatalog {
  default_series: string;
  series: SeriesEntry[];
}

export type ThemeId = 'dark-hc' | 'yellow-black' | 'light-hc' | 'sepia';
export type FontFamilyId = 'biz-udpgothic' | 'noto-sans-jp' | 'system-sans';
export type FontWeight = 400 | 700;
export type WordType = 'noun' | 'verb' | 'adjective' | 'adverb' | 'particle' | 'pronoun' | 'determiner' | 'adposition' | 'conjunction' | 'numeral' | 'interjection';
export type WordColour = 'blue' | 'pink' | 'green' | 'orange' | 'purple' | 'red' | 'teal' | 'yellow' | 'brown' | 'indigo' | 'grey' | 'none';
export type WordTypeColours = Partial<Record<WordType, WordColour>>;
export type LineHeightId = 'normal' | 'relaxed' | 'loose';
export type LetterSpacingId = 'normal' | 'wide' | 'wider';
export type VoiceId = 'Kore' | 'Zephyr' | 'Puck' | 'Charon' | 'Fenrir';

export interface ReaderSettings {
  fontSize: number; // 18px to 56px
  fontWeight: FontWeight;
  kanaReading: 'off' | 'above' | 'below';
  wordSpacing: 'original' | 'small' | 'wide';
  wordBoundaries: 'off' | 'alternate' | 'colour' | 'underline' | 'type';
  wordTypeColours: WordTypeColours;
  /** Reading aid text size. The field name is kept for compatibility with older settings. */
  pronunciationSize: number;
  pronunciationStroke: number;
  translationScale: number; // 0.8 to 2.0 (80% to 200%)
  lineHeight: LineHeightId;
  letterSpacing: LetterSpacingId;
  fontFamily: FontFamilyId;
  theme: ThemeId;
  showOriginalJp: boolean;
  /** Shows the printed line as one selectable paragraph, for browser dictionaries and copy. */
  selectableText: boolean;
  showSpeakerLabels: boolean;
  /** Show alternate letters under the comic. */
  showRomaji: boolean;
  showPronunciationGuide: boolean;
  showIpa: boolean;
  showTranslation: boolean;
  hideTranslationUntilTapped: boolean;
  /** Show romanization in the window of a tapped word. */
  wordRomaji: boolean;
  wordPronunciationGuide: boolean;
  wordIpa: boolean;
  wordEnglish: boolean;
  /** Show romanization in the window of a tapped sentence. */
  sentenceRomaji: boolean;
  sentencePronunciationGuide: boolean;
  sentenceIpa: boolean;
  sentenceEnglish: boolean;
  /** Swipe direction that opens the next panel. */
  panelSwipeNext: 'left' | 'right';
  /** Panel Lab enlarges the speech bubble whose text is open. */
  panelZoomToBubble: boolean;
  /** Panel Lab's controls do not fade away in full screen. */
  panelKeepControls: boolean;
  ttsVoice: VoiceId;
  ttsRate: number;
  /** What comics are translated into, as in `languages.ts`. */
  readerLanguage: string;
  /** Keeps the menus in English, for a reader whose translation of them is bad. */
  menusInEnglish: boolean;
  /** The letters of the large text: those of the language itself, Latin ones, or zhuyin for Chinese. */
  letters: 'own' | 'latin' | 'zhuyin';
  /** The side pages are read from when they are cut into panels without AI, which finds it out by itself. */
  panelOrder: 'rtl' | 'ltr';
  /** One page at a time, or two pages side by side paired in the reading direction. */
  pageLayout: 'single' | 'spread';
  /** The whole page fits the window, or the page is as wide as the column. */
  pageFit: 'page' | 'width';
}

export interface ReadingProgress {
  seriesSlug: string;
  chapterId: string;
  scrollY: number;
  panelId?: string;
  panelNumber?: number;
  readChapters: string[];
  updatedAt: number;
  /** Account revision observed before this device moved to the saved place. */
  baseRevision?: string;
}

export interface SeriesProgressRecord {
  seriesSlug: string;
  lastChapterId: string;
  scrollY: number;
  readChapters: string[];
  /** Automatic bookmark: the panel last on screen in `lastChapterId`. */
  panelId?: string;
  panelNumber?: number;
  /** When the account's copy was saved. */
  updatedAt?: number;
  /** Opaque compare-and-set token for cross-device progress writes. */
  revision?: string;
}

export interface LanguageIslandItem {
  id: string;
  kind: 'word' | 'sentence';
  kana: string;
  originalJp: string;
  /** Older local saves can display their reading when the original was not stored. */
  originalUnavailable?: true;
  romaji: string;
  translation: string;
  /** Source of a saved dictionary gloss. */
  dictionary?: DictionaryAttribution;
  /** Language of the word. Missing for Japanese. */
  lang?: string;
  /** Language of the translation. Missing for English. */
  translationLang?: string;
  seriesTitle: string;
  chapterTitle: string;
  /** Where the saved line came from, when the reader was open in a comic. */
  sourceSeriesSlug?: string;
  sourceChapterId?: string;
  sourcePanelId?: string;
  sourcePageNumber?: number;
  sourceBubbleIndex?: number;
  savedAt: number;
}

export interface MangaBookmark {
  id: string;
  seriesSlug: string;
  seriesTitle: string;
  chapterId: string;
  chapterNumber: number;
  chapterTitle: string;
  panelId: string;
  panelNumber: number;
  pageNumber: number;
  snippet: string;
  savedAt: number;
}

export interface SeriesUpdateResult {
  series_slug: string;
  checked_at: string;
  status: 'up_to_date' | 'updates_available' | 'pipeline_started' | 'offline_or_unreachable';
  message: string;
  latest_remote_title?: string;
  discovered_new_episodes?: number;
  cli_command?: string;
}

export interface ScrapeJobStatus {
  seriesSlug: string;
  status: 'idle' | 'running' | 'completed' | 'error';
  discoveredCount: number;
  totalPages?: number;
  publicChapterCount?: number;
  maxChapters: number;
  latestTitle?: string;
  japaneseTitle?: string;
  coverImageUrl?: string;
  lastEpisodeUrl?: string;
  manifestUrl?: string;
  error?: string;
  startedAt?: string;
  finishedAt?: string;
  chapters: ChapterSummary[];
}

export interface BatchConvertStatus {
  status: 'idle' | 'running' | 'completed' | 'error';
  totalSeries: number;
  completedSeries: number;
  totalChaptersDiscovered: number;
  totalPagesDiscovered: number;
  ocrConvertedChapters: number;
  currentSeries?: string;
  currentChapter?: string;
  error?: string;
  seriesSummary: Array<{
    seriesSlug: string;
    englishTitle: string;
    chapterCount: number;
    publicChapterCount: number;
    totalPages: number;
    ocrConvertedCount: number;
    status: string;
  }>;
}

export type CommunityReportReason =
  | 'copyright'
  | 'inappropriate'
  | 'spam'
  | 'wrong-attribution'
  | 'other';

export type CommunityReportStatus = 'open' | 'resolved' | 'dismissed';

export interface CommunityReportEntry {
  reportId: string;
  seriesId: string;
  seriesTitle: string;
  reporterId: string;
  reason: CommunityReportReason;
  details: string;
  status: CommunityReportStatus;
  resolutionNote?: string;
  createdAtMs: number;
}

export interface CloudQuotaStatus {
  freeLimit: number;
  freeUsed: number;
  freeRemaining: number;
  paidCredits: number;
  totalRemaining: number;
  totalProcessed: number;
  isUnlimitedAdmin: boolean;
}

export interface CreditPackInfo {
  id: 'pack_2' | 'pack_5' | 'pack_10' | 'pack_20';
  credits: number;
  label: string;
  priceCents: number;
  priceDisplay: string;
  popular?: boolean;
}

export interface MonthlyPlanTerm {
  /** When the next month is paid for, or when the plan ends if it is stopping. */
  until: string;
  stopping: boolean;
}

/** The monthly plan, whether the website sells it now, and the reader's own one if they have it. */
export interface MonthlyPlanInfo {
  credits: number;
  priceDisplay: string;
  forSale: boolean;
  current: MonthlyPlanTerm | null;
}

