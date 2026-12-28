import type { DialogueEntry, ReaderSettings } from '../types/reader';
import {
  formatSpacedKanaTokens,
  kanaToRomaji,
  resolveDialogueTokens,
  segmentOriginalJpTokens,
  shouldInsertSpaceBetweenTokens,
  type ResolvedWordToken,
} from './japaneseLanguage';
import { ENGLISH, isReadersLanguage, JAPANESE, textDirection, writesWithoutSpaces } from './languages';
import type { SyncTokenInput } from './speechSync';

/** One line of a comic in any language: its words, its pronunciation and its translation. */

export interface LineWord extends ResolvedWordToken {
  /** Whether the text has a space after this word. */
  spaceAfter: boolean;
}

export const lineLanguage = (line: Pick<DialogueEntry, 'lang'>): string => line.lang || JAPANESE;

/** Letters, digits and marks make a word. What is around them is punctuation. */
const WORD_IN_PUNCTUATION = /^([^\p{L}\p{N}\p{M}]*)(.*?)([^\p{L}\p{N}\p{M}]*)$/su;

/** Splits text that is written without spaces between words. */
function wordsWithoutSpaces(text: string, spaced: string, language: string): string[] {
  const bare = text.replace(/\s+/g, '');
  // The AI that read the page also marked its words, which works on every device
  if (spaced.trim() !== text.trim() && spaced.replace(/\s+/g, '') === bare) return spaced.split(/\s+/);
  if (typeof Intl !== 'undefined' && 'Segmenter' in Intl) {
    return Array.from(new Intl.Segmenter(language, { granularity: 'word' }).segment(text), (part) => part.segment);
  }
  return text.split(/\s+/);
}

function wordsOf(line: DialogueEntry, language: string): LineWord[] {
  const text = (line.original_jp || line.spaced_kana).trim();
  const chunks = writesWithoutSpaces(language) ? wordsWithoutSpaces(text, line.spaced_kana, language) : text.split(/\s+/);
  const words: LineWord[] = [];
  let at = 0;
  for (const chunk of chunks) {
    const [, before = '', word = '', after = ''] = WORD_IN_PUNCTUATION.exec(chunk.trim()) ?? [];
    for (const part of [before, word, after]) {
      if (!part) continue;
      while (/\s/.test(text[at] ?? '')) at += 1;
      at += part.length;
      words.push({
        surface: part,
        kana: part,
        romaji: '',
        gloss: '',
        isPunctuation: part !== word,
        spaceAfter: /\s/.test(text[at] ?? ''),
      });
    }
  }
  return words;
}

/** Japanese with its kanji is one of two ways to show a line. Every other language has only its own text. */
export const showsKanji = (line: DialogueEntry, settings: Pick<ReaderSettings, 'showOriginalJp'>): boolean =>
  settings.showOriginalJp && lineLanguage(line) === JAPANESE;

/** The words to show and tap. Japanese words are in kana. */
export function lineWords(line: DialogueEntry): LineWord[] {
  const language = lineLanguage(line);
  if (language !== JAPANESE) return wordsOf(line, language);
  const tokens = resolveDialogueTokens(line);
  return tokens.map((token, i) => ({
    ...token,
    spaceAfter: i + 1 < tokens.length && shouldInsertSpaceBetweenTokens(token.kana, tokens[i + 1].kana),
  }));
}

/** The words with their kanji, for `showsKanji`. */
export const kanjiWords = (line: DialogueEntry) => segmentOriginalJpTokens(line.original_jp);

/** The whole line as it is on screen. */
export function lineText(line: DialogueEntry, settings: Pick<ReaderSettings, 'showOriginalJp'>): string {
  if (lineLanguage(line) !== JAPANESE || settings.showOriginalJp) return line.original_jp;
  return formatSpacedKanaTokens(resolveDialogueTokens(line));
}

/** The pronunciation in Latin letters. Empty when it is not known, or when the text has Latin letters already. */
export function linePronunciation(line: DialogueEntry): string {
  return line.romaji?.trim() || (lineLanguage(line) === JAPANESE ? kanaToRomaji(line.spaced_kana) : '');
}

export function lineTranslation(line: DialogueEntry, reader: string): string {
  if (reader === ENGLISH) return (line.translation_en ?? '').trim();
  const made = line.translations ?? {};
  // Readers of one Chinese script can read the other one
  const found = made[reader] ?? Object.entries(made).find(([language]) => isReadersLanguage(language, reader))?.[1];
  return (found ?? '').trim();
}

/**
 * The translation to show, and its language. Comics that were read before 1.3.0 have only an English one,
 * which is better than nothing until there is one in the reader's language.
 */
export function shownTranslation(line: DialogueEntry, reader: string): { text: string; lang: string } | null {
  const language = lineLanguage(line);
  if (isReadersLanguage(language, reader)) return null;
  const own = lineTranslation(line, reader);
  if (own) return { text: own, lang: reader };
  const english = language === ENGLISH ? '' : lineTranslation(line, ENGLISH);
  return english ? { text: english, lang: ENGLISH } : null;
}

/** Whether the reader does not understand the line yet: another language, and no translation of it. */
export const needsTranslation = (line: DialogueEntry, reader: string): boolean =>
  !isReadersLanguage(lineLanguage(line), reader) && !lineTranslation(line, reader);

export function withTranslation(line: DialogueEntry, reader: string, translation: string): DialogueEntry {
  return reader === ENGLISH
    ? { ...line, translation_en: translation }
    : { ...line, translations: { ...line.translations, [reader]: translation } };
}

/** The language most lines are in, or null when nothing was read. */
export function mainLanguage(panels: ReadonlyArray<{ dialogues: ReadonlyArray<Pick<DialogueEntry, 'lang'>> }>): string | null {
  const count = new Map<string, number>();
  for (const panel of panels) {
    for (const line of panel.dialogues) count.set(lineLanguage(line), (count.get(lineLanguage(line)) ?? 0) + 1);
  }
  return [...count].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}

/** What a line is saved under: Japanese in kana, others as printed. */
export const lineToSave = (line: DialogueEntry): string =>
  lineLanguage(line) === JAPANESE ? line.spaced_kana : line.original_jp;

/** The words to mark while the line is read aloud, as they are on screen. */
export function lineSyncTokens(line: DialogueEntry, settings: Pick<ReaderSettings, 'showOriginalJp'>): SyncTokenInput[] {
  if (showsKanji(line, settings)) return kanjiWords(line);
  // Japanese is spoken from the original text, which has no spaces
  const japanese = lineLanguage(line) === JAPANESE;
  return lineWords(line).map((w) => ({ text: w.kana, isPunctuation: w.isPunctuation, ...(!japanese && { spaceAfter: w.spaceAfter }) }));
}

/** The side of a picture where its first words are. A comic without text is taken for a Japanese one. */
export function pageSide(panel: Parameters<typeof mainLanguage>[0][number]): 'rtl' | 'ltr' {
  const language = mainLanguage([panel]) ?? JAPANESE;
  return language === JAPANESE ? 'rtl' : textDirection(language);
}
