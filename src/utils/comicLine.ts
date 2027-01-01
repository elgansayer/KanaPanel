import type { DialogueEntry, ReaderSettings } from '../types/reader';
import {
  formatSpacedKanaTokens,
  kanaToRomaji,
  katakanaToHiragana,
  resolveDialogueTokens,
  resolvePrintedJapaneseWord,
  segmentOriginalJpTokens,
  shouldInsertSpaceBetweenTokens,
  type ResolvedWordToken,
} from './japaneseLanguage';
import { ENGLISH, inLatinLetters, isReadersLanguage, JAPANESE, textDirection, writesWithoutSpaces } from './languages';
import { lettersShown } from './letters';
import type { SyncTokenInput } from './speechSync';
import { pinyinToZhuyin } from './zhuyin';

/** One line of a comic in any language: its words, its pronunciation and its translation. */

export interface LineWord extends ResolvedWordToken {
  /** Whether the text has a space after this word. */
  spaceAfter: boolean;
}

export const lineLanguage = (line: Pick<DialogueEntry, 'lang'>): string => line.lang || JAPANESE;

// Keep apostrophes, hyphens and script joiners when they are inside a word.
const WORD_CHAR = /[\p{L}\p{N}\p{M}]/u;
const LINE_PART = /[\p{L}\p{N}\p{M}]+(?:(?:['’\u2010\u2011\u200c\u200d-]|(?<=\p{N})[.,،٫٬](?=\p{N}))[\p{L}\p{N}\p{M}]+)*|[^\s\p{L}\p{N}\p{M}]+/gu;

interface TextPart {
  surface: string;
  start: number;
  end: number;
  isPunctuation: boolean;
}

function textParts(text: string, start: number): TextPart[] {
  return Array.from(text.matchAll(LINE_PART), ({ 0: surface, index }) => {
    const indexInLine = start + index;
    return { surface, start: indexInLine, end: indexInLine + surface.length, isPunctuation: !WORD_CHAR.test(surface) };
  });
}

/** Apply supplied word boundaries to printed text without moving its spaces or punctuation. */
function markedParts(text: string, spaced: string): TextPart[] | null {
  if (spaced.trim() === text || spaced.replace(/\s+/g, '') !== text.replace(/\s+/g, '')) return null;
  let compactEnd = 0;
  const boundaries = new Set(Array.from(spaced.matchAll(/\S+/g), (match) => (compactEnd += match[0].length)));
  let compactStart = 0;
  const result: TextPart[] = [];
  for (const { 0: chunk, index } of text.matchAll(/\S+/g)) {
    let start = 0;
    for (let end = 1; end <= chunk.length; end++) {
      if (end !== chunk.length && (!boundaries.has(compactStart + end) || /^[\p{M}\uDC00-\uDFFF]/u.test(chunk.slice(end)))) continue;
      result.push(...textParts(chunk.slice(start, end), index + start));
      start = end;
    }
    compactStart += chunk.length;
  }
  return result;
}

const wordSegmenters = new Map<string, Intl.Segmenter>();

function dictionaryParts(text: string, language: string): TextPart[] | null {
  if (typeof Intl.Segmenter !== 'function') return null;
  let segmenter = wordSegmenters.get(language);
  if (!segmenter) {
    try {
      if (Intl.Segmenter.supportedLocalesOf(language).length === 0) return null;
      segmenter = new Intl.Segmenter(language, { granularity: 'word' });
      wordSegmenters.set(language, segmenter);
    } catch {
      return null;
    }
  }
  return Array.from(segmenter.segment(text)).flatMap(({ segment, index }) => textParts(segment, index));
}

function wordsOf(line: DialogueEntry, language: string): LineWord[] {
  const text = (line.original_jp || line.spaced_kana).trim();
  const unspaced = writesWithoutSpaces(language);
  const marked = unspaced ? markedParts(text, line.spaced_kana) : null;
  const sounds = soundsOf(line.romaji ?? '');
  const markedWords = marked?.filter((part) => !part.isPunctuation);
  // Thai OCR often gives short phrases. Keep its boundaries when every word already has a guide.
  const preferDictionary = language === 'th' && (!sounds.length || sounds.length !== markedWords?.length);
  const dictionary = unspaced && (!marked || preferDictionary) ? dictionaryParts(text, language) : null;
  const parts = (preferDictionary ? dictionary ?? marked : marked ?? dictionary) ?? textParts(text, 0);
  const spoken = markedWords ?? parts.filter((part) => !part.isPunctuation);
  const byStart = new Map(sounds.length === spoken.length
    ? spoken.map((part, i) => [part.start, { end: part.end, reading: sounds[i] }] as const)
    : []);

  // Saved metadata belongs to the printed words only if the surfaces still cover this text.
  const savedText = line.tokens?.map((token) => token.surface).join(' ');
  const saved = line.tokens?.filter((token) => token.surface && WORD_CHAR.test(token.surface)) ?? [];
  const savedWords = savedText?.replace(/\s+/g, '') === text.replace(/\s+/g, '')
    ? (markedParts(text, savedText) ?? parts).filter((part) => !part.isPunctuation)
    : [];
  const savedByStart = new Map(saved.length === savedWords.length && saved.every((token, i) => token.surface === savedWords[i].surface)
    ? savedWords.map((part, i) => [part.start, { end: part.end, token: saved[i] }] as const)
    : []);

  return parts.map(({ surface, start, end, isPunctuation }) => {
    const sound = byStart.get(start);
    const saved = savedByStart.get(start);
    const token = saved?.end === end ? saved.token : undefined;
    return {
      ...token,
      surface,
      kana: surface,
      romaji: token?.romaji || (sound?.end === end ? sound.reading : ''),
      gloss: token?.gloss || '',
      isPunctuation,
      spaceAfter: /\s/.test(text[end] ?? ''),
    };
  });
}

/** The words of a line in Latin letters, without the punctuation around them. */
const soundsOf = (latin: string): string[] =>
  textParts(latin, 0).filter(({ isPunctuation }) => !isPunctuation).map(({ surface }) => surface);

type LetterSettings = Pick<ReaderSettings, 'letters' | 'showOriginalJp'>;

/** Japanese with its kanji. */
const showsKanji = (line: DialogueEntry, settings: LetterSettings): boolean =>
  lineLanguage(line) === JAPANESE && lettersShown(JAPANESE, settings) === 'printed';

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

export interface ShownWord {
  text: string;
  isPunctuation: boolean;
  spaceAfter: boolean;
  /** What a tap asks about. Without it, a tap opens the whole line. */
  word: LineWord | null;
}

const LATIN_PUNCTUATION: Record<string, string> = { '。': '.', '、': ',', '，': ',', '،': ',', '؛': ';', '؟': '?', '।': '.', '॥': '.', '۔': '.', '「': '“', '」': '”', '『': '“', '』': '”', '〜': '~' };
const latinPunctuation = (text: string): string => Array.from(text, (c) => LATIN_PUNCTUATION[c] ?? c.normalize('NFKC')).join('').replaceAll('...', '…');

/** Only a single kanji run with matching kana on either side has an unambiguous reading. */
export function rubyReading(text: string, kana: string) {
  const match = /^([ぁ-ゖァ-ヶー]*)([\p{Script=Han}々]+)([ぁ-ゖァ-ヶー]*)$/u.exec(text);
  if (!match || !/^[ぁ-ゖァ-ヶー]+$/u.test(kana)) return null;
  const [, before, base, after] = match;
  const reading = katakanaToHiragana(kana);
  if (!reading.startsWith(katakanaToHiragana(before)) || !reading.endsWith(katakanaToHiragana(after))) return null;
  const sound = kana.slice(before.length, kana.length - after.length);
  return sound ? { before, base, after, sound } : null;
}

/** A later printed token can delimit one legacy reading, even when earlier words lack surfaces. */
function wordBeforeAnchor(text: string, word: LineWord, next: LineWord): string | undefined {
  const prefixes = new Set<string>();
  for (const anchor of new Set([next.surface, next.kana])) {
    if (!anchor) continue;
    for (let at = text.indexOf(anchor, 1); at >= 0; at = text.indexOf(anchor, at + anchor.length)) {
      const before = text.slice(0, at).trimEnd();
      if (rubyReading(before, word.kana)) prefixes.add(before);
      if (prefixes.size > 1) return undefined;
    }
  }
  return prefixes.size === 1 ? prefixes.values().next().value : undefined;
}

function printedWords(line: DialogueEntry): ShownWord[] {
  const tokens = lineWords(line);
  const original = line.original_jp.trim();
  // Match from both ends so one uncertain reading does not shift later taps.
  // A dictionary may offer kanji even when the author printed the word in kana.
  let rest = original;
  const first: ShownWord[] = [];
  const last: ShownWord[] = [];
  let left = 0;
  let right = tokens.length - 1;
  while (left <= right && rest) {
    const word = tokens[left];
    const match = [word.surface, word.kana].find(part => part && rest.startsWith(part));
    const text = match || (!line.tokens?.length && left < right ? wordBeforeAnchor(rest, word, tokens[left + 1]) : undefined);
    if (!text) break;
    first.push({ text, word: match ? word : { ...word, surface: text }, isPunctuation: Boolean(word.isPunctuation), spaceAfter: false });
    rest = rest.slice(text.length).trimStart();
    left++;
  }
  while (right >= left && rest) {
    const word = tokens[right];
    const text = [word.surface, word.kana].find(part => part && rest.endsWith(part));
    if (!text) break;
    last.push({ text, word, isPunctuation: Boolean(word.isPunctuation), spaceAfter: false });
    rest = rest.slice(0, -text.length).trimEnd();
    right--;
  }
  // With only one reading left, the surrounding matches delimit its printed form.
  const inferred = left === right && !line.tokens?.length && rubyReading(rest, tokens[left].kana);
  const middle: ShownWord[] = inferred
    ? [{ text: rest, word: { ...tokens[left], surface: rest }, isPunctuation: false, spaceAfter: false }]
    : segmentOriginalJpTokens(rest).map(piece => ({
      ...piece,
      word: piece.isPunctuation ? null : { ...resolvePrintedJapaneseWord(piece.text), spaceAfter: false },
      spaceAfter: false,
    }));
  let at = 0;
  return [...first, ...middle, ...last.reverse()].map(piece => {
    at = original.indexOf(piece.text, at) + piece.text.length;
    const spaceAfter = /\s/.test(original[at] ?? '');
    return { ...piece, spaceAfter, word: piece.word && { ...piece.word, spaceAfter } };
  });
}

/** The large text of a line in the letters that the reader chose, and the `lang` of those letters. */
export function shownLine(line: DialogueEntry, settings: LetterSettings): { words: ShownWord[]; lang: string } {
  const language = lineLanguage(line);
  if (showsKanji(line, settings)) {
    return { words: printedWords(line), lang: language };
  }
  const words = lineWords(line);
  const own = { words: words.map((word) => ({ text: word.kana, isPunctuation: Boolean(word.isPunctuation), spaceAfter: word.spaceAfter, word })), lang: language };
  const letters = lettersShown(language, settings);
  if (letters !== 'latin' && letters !== 'zhuyin') return own;
  const zhuyin = letters === 'zhuyin';
  const lang = zhuyin ? 'zh-Bopo' : inLatinLetters(language);
  if (words.every((word) => word.isPunctuation || word.romaji)) {
    const texts = words.map((word) =>
      word.isPunctuation ? latinPunctuation(word.kana) : ((zhuyin && pinyinToZhuyin(word.romaji, Array.from(word.kana).length)) || word.romaji));
    const needsSpaces = writesWithoutSpaces(language);
    return {
      words: words.map((word, i) => ({
        text: texts[i],
        isPunctuation: Boolean(word.isPunctuation),
        spaceAfter: word.spaceAfter || (needsSpaces && i + 1 < words.length && shouldInsertSpaceBetweenTokens(texts[i], texts[i + 1])),
        word,
      })),
      lang,
    };
  }
  // The AI divided the sound in another way than the text, so nobody knows which word is which
  const sounds = linePronunciation(line).split(/\s+/).filter(Boolean);
  if (sounds.length === 0) return own;
  return { words: sounds.map((text) => ({ text, isPunctuation: false, spaceAfter: true, word: null })), lang: inLatinLetters(language) };
}

/** The whole line in its own letters, which a voice can read. */
export function lineText(line: DialogueEntry, settings: Pick<ReaderSettings, 'showOriginalJp'>): string {
  if (lineLanguage(line) !== JAPANESE || settings.showOriginalJp) return line.original_jp;
  return formatSpacedKanaTokens(resolveDialogueTokens(line));
}

/** The printed line as one continuous text, for selection and browser dictionaries. */
export function selectableLine(line: DialogueEntry): { text: string; lang: string; dir: 'ltr' | 'rtl' } {
  const lang = lineLanguage(line);
  return { text: lineText(line, { showOriginalJp: true }), lang, dir: textDirection(lang) };
}

/** The pronunciation in Latin letters. Empty when it is not known, or when the text has Latin letters already. */
export function linePronunciation(line: DialogueEntry): string {
  const supplied = line.romaji?.trim();
  if (supplied) return supplied;
  if (lineLanguage(line) !== JAPANESE || /\p{Script=Han}/u.test(line.spaced_kana)) return '';
  return kanaToRomaji(line.spaced_kana);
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

/** The printed line as text to copy, with its language and direction. */
export function lineToCopy(line: DialogueEntry): { text: string; lang: string; dir: 'ltr' | 'rtl' } {
  const { text, lang, dir } = selectableLine(line);
  return { text: text.trim(), lang, dir };
}

/** The words to mark while the line is read aloud: as many as `shownLine` has, but in the letters that are spoken. */
export function lineSyncTokens(line: DialogueEntry, settings: LetterSettings): SyncTokenInput[] {
  if (showsKanji(line, settings)) return printedWords(line).map(({ text, isPunctuation, spaceAfter }) => ({ text, isPunctuation, spaceAfter }));
  const { words } = shownLine(line, settings);
  if (words.some(({ word }) => !word)) return []; // No word on the screen is known to be the spoken one
  const spoken = lineWords(line);
  if (lineLanguage(line) !== JAPANESE) return spoken.map((w) => ({ text: w.kana, isPunctuation: w.isPunctuation, spaceAfter: w.spaceAfter }));
  // Japanese is spoken from the original text, which has kanji and no spaces
  const printed = printedWords(line);
  const aligned = printed.length === spoken.length && printed.every((piece, index) => piece.word?.kana === spoken[index].kana);
  return spoken.map((w, index) => ({ text: w.kana, isPunctuation: w.isPunctuation, ...(aligned && { written: printed[index].text }) }));
}

/** The side of a picture where its first words are. A comic without text is taken for a Japanese one. */
export function pageSide(panel: Parameters<typeof mainLanguage>[0][number]): 'rtl' | 'ltr' {
  const language = mainLanguage([panel]) ?? JAPANESE;
  return language === JAPANESE ? 'rtl' : textDirection(language);
}
