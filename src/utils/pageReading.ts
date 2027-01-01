import type { DialogueEntry, NormalizedBox2D, WordToken } from '../types/reader';
import { cleanTags, COMIC_TAGS, recognizedLanguage } from './comicTags';
import { normalizeSpacedKana } from './japaneseLanguage';
import { ENGLISH, isReadersLanguage, JAPANESE, languageName, UNKNOWN_LANGUAGE, usesLatinLetters, writesWithoutSpaces } from './languages';
import { normalizeBox2d } from './panelSplitter';
import { isWordType, WORD_TYPE_IDS } from './wordTypes';

/** What the AI is asked when it reads one page of a comic in any language, and how its answer is checked. */

/** The side a page is read from. Japanese manga start at the right. */
export type ReadingDirection = 'rtl' | 'ltr';

export interface PageReading {
  panelBoxes: NormalizedBox2D[];
  /** With boxes on the page. */
  dialogues: DialogueEntry[];
  direction: ReadingDirection;
  /** An explicit direction in the OCR reply. A rendering fallback supplies no evidence. */
  directionEvidence?: ReadingDirection;
  tagSuggestions?: string[];
  tagConfidence?: Record<string, number>;
}

// The comic-level pass combines page signals and confidence before applying tags.
const PAGE_TAGS = COMIC_TAGS;

export const PAGE_READING_INSTRUCTION =
  'You are an expert comic panel-segmentation, OCR, and accessibility engine for visually impaired readers. ' +
  'You read manga, manhwa, manhua and comics in every language and script, and pages that mix languages. ' +
  'All boxes are [ymin, xmin, ymax, xmax], 0 to 1000, relative to the page image. ' +
  'List dialogue in the reading order of the comic: Japanese manga from right to left, most other comics from left to right. ' +
  'Skip tiny background sound effects unless meaningful. ' +
  'Transcribe text in its own language and script. Never translate or correct it in "text". ' +
  'For Japanese text, convert EVERY kanji in "reading" into hiragana while KEEPING existing katakana words in katakana (e.g. ステロイド stays ステロイド, ヒーロー stays ヒーロー), and separate whole words and particles with single spaces (wakachigaki) — NEVER leave any kanji inside "reading". ' +
  'Keep conjugated verbs and adjectives together as one word (e.g. つづいています, おわっちまった, だった, おとされた — NEVER split off て/た/ます/ない/っ/ー/〜 or split repeated scream vowels like あああ into separate spaces), and do not put spaces before punctuation (。、！？…). ' +
  'For other languages written without spaces between words (Thai, Chinese, Lao, Khmer, Burmese), "reading" is exactly the same text with a single space between words. ' +
  'For all other languages "reading" is an empty string.';

const pagePrompt = (includeTranslation: boolean) =>
  'This is one page of a comic. Detect every panel (frame) and return its box_2d around the panel border. ' +
  'Two pictures separated by a border line or a gutter are two panels, even when the line is thin, slanted, or the gutter is black. ' +
  'Panels may run off the page edge. A page with one picture is one panel. ' +
  'Then detect every speech bubble and caption, and return the box_2d around its text with its language, transcription, reading, romanization' +
  (includeTranslation ? ' and translation. ' : '. ') +
  'Before answering, visually recheck each transcription against its lettering, especially small or ambiguous glyphs. If a word remains unreadable, omit that word instead of guessing. ' +
  'The box must enclose the complete printed text, from the first to the last character of every line or column, including any small reading guides and punctuation.';

export const PAGE_READING_PROMPT = pagePrompt(true);
export const PAGE_TRANSCRIPTION_PROMPT = pagePrompt(false);

/** A null reader language asks for transcription without translation. */
export function pageReadingSchema(reader: string | null) {
  const name = reader && languageName(reader);
  return {
    type: 'object',
    properties: {
      tags: {
        type: 'array',
        description: 'Return up to eight evidence-based tags for this page. Consider subjects and mood (cats, animals, cute, funny, adventure, fantasy, friendship, family, food, school, travel, everyday dialogue), genre (comedy, romance, horror), learner vocabulary (everyday-vocabulary, food-vocabulary, transport-vocabulary), format (manga, webtoon, comic-strip), page reading progression (reading-rtl, reading-ltr, or reading-down), vertical text (reading-vertical), artwork (colour or monochrome), approximate text density (light-text, moderate-text, dialogue-heavy), visible large text, and learning aids (furigana, translations, romanisation). Use only what can be seen or read. Estimate learner level only from the dialogue on this page. Set confidence from 0 to 1. Use at least 0.8 only for clear, direct evidence. Return an empty list when evidence is insufficient.',
        items: {
          type: 'object',
          properties: {
            code: { type: 'string', enum: PAGE_TAGS },
            confidence: { type: 'number', description: 'Evidence strength from 0 to 1.' },
          },
          required: ['code', 'confidence'],
        },
        maxItems: 8,
      },
      reading_direction: {
        type: 'string',
        enum: ['rtl', 'ltr'],
        description:
          'Side the panels of this page are read from. "rtl" for Japanese manga and for comics in Arabic, Hebrew, Persian or Urdu, also when translated but not mirrored. "ltr" for other comics.',
      },
      panels: {
        type: 'array',
        description: 'Every panel on the page. A page with one picture has one panel.',
        items: {
          type: 'object',
          properties: {
            box_2d: {
              type: 'array',
              description: '[ymin, xmin, ymax, xmax] of the panel border, 0 to 1000.',
              items: { type: 'integer' },
            },
          },
          required: ['box_2d'],
        },
      },
      dialogues: {
        type: 'array',
        description: 'Every speech bubble and caption, in reading order. Empty if the page has no text.',
        items: {
          type: 'object',
          properties: {
            speaker_id: {
              type: 'string',
              description: 'Short speaker label such as "Speaker 1", "Speaker 2", or "Narration".',
            },
            language: {
              type: 'string',
              description:
                'BCP 47 code of the language of this text, such as "ja", "th", "bn", "en", "zh-Hans" or "zh-Hant". Text of only kanji in a Japanese comic is "ja".',
            },
            text: {
              type: 'string',
              description: 'Exact text transcribed from the speech bubble, in its own language and script.',
            },
            reading: {
              type: 'string',
              description:
                'Japanese: pure hiragana and katakana reading (ZERO kanji!) with single spaces between words and particles (wakachigaki). Thai, Chinese, Lao, Khmer and Burmese: the same text with single spaces between words. Every other language: empty string.',
            },
            romanization: {
              type: 'string',
              description:
                'Pronunciation in Latin letters, with exactly one part for each word of the text (or of the reading, if there is one), in the same order, with single spaces between the parts and the syllables of a word joined. Japanese: natural Hepburn romaji. Mandarin: pinyin with tone marks. Cantonese: Jyutping with tone numbers. Korean: Revised Romanization. Other languages: the romanization that learners use most. Empty string if the text is in Latin letters.',
            },
            words: {
              type: 'array',
              description: 'Every word and punctuation mark in "text", in order. Keep conjugated words together and mark the grammatical category as used in this dialogue. The exact surfaces joined together must reproduce "text" except for spaces. If unsure of a category, use "unknown".',
              items: {
                type: 'object',
                properties: {
                  surface: { type: 'string', description: 'The exact printed word or punctuation.' },
                  kana: { type: 'string', description: 'For Japanese, the kana reading of this word or the punctuation itself. Empty for other languages.' },
                  word_type: { type: 'string', enum: [...WORD_TYPE_IDS, 'unknown'], description: 'Use noun for proper nouns, verb for auxiliaries, and unknown for punctuation.' },
                },
                required: ['surface', 'kana', 'word_type'],
              },
            },
            ...(name && {
              translation: {
                type: 'string',
                description: `Natural, concise ${name} translation of the dialogue. Empty string if the text is ${name} already.`,
              },
            }),
            box_2d: {
              type: 'array',
              description:
                'Normalized [ymin, xmin, ymax, xmax] integer box (0 to 1000) enclosing all lines or columns of text in this bubble on the page.',
              items: { type: 'integer' },
            },
          },
          required: ['speaker_id', 'language', 'text', 'reading', 'romanization', ...(reader ? ['translation'] : []), 'box_2d'],
        },
      },
    },
    required: ['reading_direction', 'panels', 'dialogues', 'tags'],
  };
}

const textOf = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');
const HAS_KANA = /[\p{Script=Hiragana}\p{Script=Katakana}]/u;
const withoutSpaces = (value: string) => value.replace(/\s+/g, '');

/** A guessed segmentation or reading must not replace the transcribed line. */
function readWordTypes(raw: unknown, text: string, reading: string, japanese: boolean): WordToken[] | undefined {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > text.length) return undefined;
  const tokens: WordToken[] = [];
  for (const token of raw) {
    if (!token || typeof token !== 'object') return undefined;
    const surface = textOf(token.surface);
    const kana = japanese ? textOf(token.kana) : surface;
    if (!surface || !kana || /\s/u.test(surface) || /\s/u.test(kana)) return undefined;
    const wordType = token.word_type;
    tokens.push({ surface, kana, ...(isWordType(wordType) && { wordType }) });
  }
  if (!tokens.some((token) => token.wordType) || tokens.map(({ surface }) => surface).join('') !== withoutSpaces(text)) return undefined;
  if (japanese && tokens.map(({ kana }) => kana).join('') !== withoutSpaces(reading)) return undefined;
  return tokens;
}

/** The language with the most lines, for lines such as "…!?" that are in no language. */
function commonest(languages: ReadonlyArray<string | undefined>): string | undefined {
  const count = new Map<string, number>();
  for (const language of languages) if (language) count.set(language, (count.get(language) ?? 0) + 1);
  return [...count].sort((a, b) => b[1] - a[1])[0]?.[0];
}

function readLine(raw: Record<string, unknown>, index: number, language: string, reader: string | null): DialogueEntry {
  const text = textOf(raw.text) || textOf(raw.reading);
  const reading = textOf(raw.reading) || text;
  const translation = reader && !isReadersLanguage(language, reader) ? textOf(raw.translation) : '';
  const bbox = normalizeBox2d(raw.box_2d, 10);
  const japanese = language === JAPANESE;
  const tokens = readWordTypes(raw.words, text, reading, japanese);
  return {
    speaker_id: textOf(raw.speaker_id).slice(0, 40) || `Speaker ${index + 1}`,
    ...(!japanese && { lang: language }),
    original_jp: text,
    spaced_kana: japanese
      ? normalizeSpacedKana(reading)
      : // The words must be those of the text, or tapping one would ask about something that is not in the comic
        writesWithoutSpaces(language) && withoutSpaces(reading) === withoutSpaces(text)
        ? reading.replace(/\s+/g, ' ')
        : text,
    romaji: usesLatinLetters(language) ? '' : textOf(raw.romanization),
    ...(tokens && { tokens }),
    // Apps before 1.3.0 show this field and expect it to be there
    translation_en: reader === ENGLISH ? translation : '',
    ...(reader && reader !== ENGLISH && translation && { translations: { [reader]: translation } }),
    ...(bbox && { bbox }),
  };
}

/** Reads the JSON the AI answered with. Throws when the page was not read completely. */
export function parsePageReading(output: string, reader: string | null): PageReading {
  const parsed = JSON.parse(output.trim() || '{}') as {
    reading_direction?: unknown;
    tags?: unknown;
    panels?: Array<{ box_2d?: unknown }>;
    dialogues?: Array<Record<string, unknown>>;
  };
  if (!Array.isArray(parsed.panels) || !Array.isArray(parsed.dialogues)) {
    throw new Error('Cloud OCR returned an incomplete page.');
  }
  const lines = parsed.dialogues.filter((line) => textOf(line?.text) || textOf(line?.reading));
  const languages = lines.map((line) =>
    HAS_KANA.test(textOf(line.text) || textOf(line.reading)) ? JAPANESE : recognizedLanguage(line.language));
  const main = commonest(languages) ?? JAPANESE;
  const { reading_direction: direction } = parsed;
  const directionEvidence = direction === 'ltr' || direction === 'rtl' ? direction : undefined;
  const tagConfidence: Record<string, number> = {};
  const tagCodes = Array.isArray(parsed.tags) ? parsed.tags.flatMap((value) => {
    if (typeof value === 'string') {
      if (['beginner', 'intermediate', 'advanced', 'short'].includes(value)) return [];
      tagConfidence[value] = Math.max(tagConfidence[value] ?? 0, 0.6);
      return [value];
    }
    if (!value || typeof value !== 'object') return [];
    const item = value as { code?: unknown; confidence?: unknown };
    if (typeof item.code !== 'string' || typeof item.confidence !== 'number' || item.confidence < 0 || item.confidence > 1 || item.confidence < 0.55) return [];
    tagConfidence[item.code] = Math.max(tagConfidence[item.code] ?? 0, item.confidence);
    return [item.code];
  }) : [];
  const tagSuggestions = cleanTags(tagCodes).filter((tag) => PAGE_TAGS.includes(tag)).slice(0, 8);
  return {
    tagSuggestions,
    tagConfidence: Object.fromEntries(tagSuggestions.map((tag) => [tag, tagConfidence[tag]])),
    panelBoxes: parsed.panels
      .map((panel) => normalizeBox2d(panel?.box_2d, 50))
      .filter((box): box is NormalizedBox2D => box !== null),
    dialogues: lines.map((line, i) => {
      const language = languages[i];
      const displayed = readLine(line, i, language ?? main, reader);
      return displayed.lang && language ? displayed : { ...displayed, ocr_lang: language ?? UNKNOWN_LANGUAGE };
    }),
    direction: directionEvidence ?? 'rtl',
    ...(directionEvidence && { directionEvidence }),
  };
}

/** Keep the strongest direct signal per tag for conservative comic-level application. */
export function chapterTagConfidence(pages: Iterable<PageReading>): Record<string, number> {
  const result: Record<string, number> = {};
  const explicit = new Map<string, { total: number; pages: number }>();
  const progressionTags = ['reading-ltr', 'reading-rtl', 'reading-down'];
  let ltr = 0;
  let rtl = 0;
  for (const page of pages) {
    for (const [tag, confidence] of Object.entries(page.tagConfidence ?? {})) {
      if (progressionTags.includes(tag)) {
        const current = explicit.get(tag) ?? { total: 0, pages: 0 };
        current.total += confidence;
        current.pages += 1;
        explicit.set(tag, current);
      } else {
        result[tag] = Math.max(result[tag] ?? 0, confidence);
      }
    }
    if (page.panelBoxes.length > 1) {
      if (page.directionEvidence === 'ltr') ltr += 1;
      if (page.directionEvidence === 'rtl') rtl += 1;
    }
  }
  const candidates = progressionTags.flatMap((tag) => {
    const direct = explicit.get(tag);
    let confidence = direct ? direct.total / direct.pages : 0;
    if (tag === 'reading-ltr' && ltr > rtl) confidence = Math.max(confidence, 0.9);
    if (tag === 'reading-rtl' && rtl > ltr) confidence = Math.max(confidence, 0.9);
    return confidence > 0 ? [{ tag, confidence }] : [];
  });
  const strongest = Math.max(0, ...candidates.map(({ confidence }) => confidence));
  const winners = candidates.filter(({ confidence }) => confidence === strongest);
  if (winners.length === 1) result[winners[0].tag] = winners[0].confidence;
  return result;
}

/** Prefer recurring themes and keep the order stable when pages finish out of order. */
export function chapterTagSuggestions(pages: Iterable<PageReading>): string[] | undefined {
  const counts = new Map<string, number>();
  for (const page of pages) {
    for (const tag of page.tagSuggestions ?? []) counts.set(tag, (counts.get(tag) ?? 0) + 1);
  }
  if (!counts.size) return undefined;
  return [...counts]
    .sort(([a, first], [b, second]) => second - first || a.localeCompare(b, 'en'))
    .slice(0, 12)
    .map(([tag]) => tag);
}

/** One direction for the whole chapter: a page with a single picture often gives no sign of it. */
export function chapterDirection(pages: Iterable<PageReading>): ReadingDirection {
  let ltr = 0;
  let rtl = 0;
  for (const page of pages) {
    // Pages with several panels are the ones where the AI could see the order
    const weight = page.panelBoxes.length > 1 ? 3 : 1;
    if (page.directionEvidence === 'ltr') ltr += weight;
    if (page.directionEvidence === 'rtl') rtl += weight;
  }
  return ltr > rtl ? 'ltr' : 'rtl';
}
