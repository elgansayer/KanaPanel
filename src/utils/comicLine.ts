import type { ChapterData, DialogueEntry, LanguageIslandItem, ReaderSettings } from '../types/reader';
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
import { ENGLISH, inLatinLetters, isReadersLanguage, JAPANESE, textDirection, usesChineseCharacters, usesLatinLetters, writesWithoutSpaces } from './languages';
import { lettersShown } from './letters';
import type { SyncTokenInput } from './speechSync';
import { pinyinToZhuyin } from './zhuyin';

/** One line of a comic in any language, with its words, romanization and translation. */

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
  // Unpaired OCR spaces may delimit phrases. Preserve boundaries backed by matching word readings.
  const paired = sounds.length > 0 && sounds.length === markedWords?.length;
  // Saved metadata belongs to the printed words only if the surfaces still cover this text.
  const savedText = line.tokens?.map((token) => token.surface).join(' ');
  const saved = line.tokens?.filter((token) => token.surface && WORD_CHAR.test(token.surface)) ?? [];
  const savedParts = unspaced && savedText ? markedParts(text, savedText) : null;
  // An independently tagged word can be coloured only if it matches a displayed word.
  // Keep existing word boundaries when they already align with pronunciation.
  const tagged = !paired && saved.some((token) => token.wordType) && savedParts;
  const preferDictionary = (language === 'th' || usesChineseCharacters(language)) && !paired;
  const dictionary = !tagged && unspaced && (!marked || preferDictionary) ? dictionaryParts(text, language) : null;
  const parts = tagged || (preferDictionary ? dictionary ?? marked : marked ?? dictionary) || textParts(text, 0);
  const spoken = markedWords ?? parts.filter((part) => !part.isPunctuation);
  const byStart = new Map(sounds.length === spoken.length
    ? spoken.map((part, i) => [part.start, { end: part.end, reading: sounds[i] }] as const)
    : []);
  const savedWords = savedText?.replace(/\s+/g, '') === text.replace(/\s+/g, '')
    ? (savedParts ?? parts).filter((part) => !part.isPunctuation)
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
function automaticWords(line: DialogueEntry): LineWord[] {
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

function automaticPrintedWords(line: DialogueEntry): ShownWord[] {
  const tokens = automaticWords(line);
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

export interface WordBoundaryPart extends ShownWord {
  start: number;
  end: number;
}

function boundaryText(line: DialogueEntry): string {
  return (line.original_jp || line.spaced_kana).trim();
}

function automaticBoundaryParts(line: DialogueEntry): WordBoundaryPart[] {
  const text = boundaryText(line);
  const parts = lineLanguage(line) === JAPANESE && line.original_jp.trim()
    ? automaticPrintedWords(line)
    : automaticWords(line).map((word) => ({
        text: word.surface,
        isPunctuation: word.isPunctuation,
        word,
        spaceAfter: word.spaceAfter,
      }));
  let at = 0;
  return parts.flatMap((part) => {
    const start = text.indexOf(part.text, at);
    if (start === -1) return [];
    at = start + part.text.length;
    return [{ ...part, start, end: at }];
  });
}

const WORD_BOUNDARY_AFTER = /[\s\p{L}\p{N}\p{M}]$/u;
const WORD_BOUNDARY_BEFORE = /^[\p{L}\p{N}]/u;
let graphemeSegmenter: Intl.Segmenter | undefined;

export function splitWordAt(text: string): number[] {
  // Old devices can still join whole words. Splitting is only available when graphemes can be located safely.
  if (typeof Intl.Segmenter !== 'function') return [];
  graphemeSegmenter ??= new Intl.Segmenter(undefined, { granularity: 'grapheme' });
  return Array.from(graphemeSegmenter.segment(text)).flatMap(({ index }) =>
    index > 0 && WORD_BOUNDARY_AFTER.test(text.slice(0, index)) && WORD_BOUNDARY_BEFORE.test(text.slice(index)) ? [index] : []);
}

export function automaticWordBoundaries(line: DialogueEntry): number[] {
  const parts = automaticBoundaryParts(line);
  return parts.flatMap((part, i) => !part.isPunctuation && parts[i - 1] && !parts[i - 1].isPunctuation ? [part.start] : []);
}

const sameBoundaries = (left: readonly number[], right: readonly number[]): boolean =>
  left.length === right.length && left.every((offset, i) => offset === right[i]);

/** Invalid positions are ignored and a selection identical to automatic segmentation is stored as a reset. */
export function cleanWordBoundaries(line: DialogueEntry, boundaries: readonly number[] | undefined): number[] | undefined {
  if (!boundaries) return undefined;
  const automatic = automaticWordBoundaries(line);
  const eligible = new Set([...automatic, ...splitWordAt(boundaryText(line))]);
  if (boundaries.some((offset) => !eligible.has(offset))) return undefined;
  const cuts = [...new Set(boundaries)].sort((a, b) => a - b);
  return sameBoundaries(automatic, cuts) ? undefined : cuts;
}

function correctedWord(
  text: string,
  start: number,
  end: number,
  sources: WordBoundaryPart[],
  japanese: boolean,
  spaceAfter: boolean,
): LineWord {
  const items = sources.map(({ word }) => word);
  const complete = sources[0]?.start === start && sources.at(-1)?.end === end;
  if (complete && items.length === 1 && items[0]) return { ...items[0], surface: text, spaceAfter };
  const paired = complete && items.every((word): word is LineWord => Boolean(word?.romaji));
  return {
    surface: text,
    kana: japanese && paired ? items.map(({ kana }) => kana).join('') : text,
    romaji: paired ? items.map(({ romaji }) => romaji).join(' ') : japanese ? resolvePrintedJapaneseWord(text).romaji : '',
    gloss: '',
    isPunctuation: false,
    spaceAfter,
  };
}

export function lineWordBoundaryParts(line: DialogueEntry): WordBoundaryPart[] {
  const automatic = automaticBoundaryParts(line);
  const cuts = cleanWordBoundaries(line, line.word_boundaries);
  if (!cuts) return automatic;

  const text = boundaryText(line);
  const japanese = lineLanguage(line) === JAPANESE;
  const punctuation = automatic.filter((part) => part.isPunctuation);
  const ends = [...new Set([...cuts, ...punctuation.flatMap(({ start, end }) => [start, end]), text.length])].sort((a, b) => a - b);
  const result: WordBoundaryPart[] = [];
  let at = 0;
  for (const boundary of ends) {
    const raw = text.slice(at, boundary);
    const value = raw.trim();
    const start = at + (raw.length - raw.trimStart().length);
    const end = start + value.length;
    at = boundary;
    if (!value) continue;
    const spaceAfter = /\s/.test(text[end] ?? '');
    const punct = punctuation.find((part) => part.start === start && part.end === end);
    const sources = automatic.filter((part) => !part.isPunctuation && part.start < end && part.end > start);
    const word = punct ? punct.word : correctedWord(value, start, end, sources, japanese, spaceAfter);
    result.push({ text: value, start, end, isPunctuation: Boolean(punct), spaceAfter, word });
  }
  return result;
}

function printedWords(line: DialogueEntry): ShownWord[] {
  return line.word_boundaries ? lineWordBoundaryParts(line) : automaticPrintedWords(line);
}

/** The words to show and tap. Japanese words are in kana when their reading is known. */
export function lineWords(line: DialogueEntry): LineWord[] {
  if (!line.word_boundaries) return automaticWords(line);
  const japanese = lineLanguage(line) === JAPANESE;
  const parts = lineWordBoundaryParts(line);
  return parts.map(({ word, text, isPunctuation, spaceAfter }, i) => {
    const reading = word ?? { surface: text, kana: text, gloss: '', romaji: '', isPunctuation };
    const next = parts[i + 1];
    return {
      ...reading,
      isPunctuation,
      spaceAfter: japanese ? Boolean(next && shouldInsertSpaceBetweenTokens(reading.kana, next.word?.kana || next.text)) : spaceAfter,
    };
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
  // A manual split may leave the new words without a reading. Keep the corrected taps available.
  if (line.word_boundaries) return own;
  // The AI divided the sound in another way than the text, so nobody knows which word is which.
  const sounds = lineRomanization(line).split(/\s+/).filter(Boolean);
  if (sounds.length === 0) return own;
  return { words: sounds.map((text) => ({ text, isPunctuation: false, spaceAfter: true, word: null })), lang: inLatinLetters(language) };
}

/** The whole line in its own letters, which a voice can read. */
export function lineText(line: DialogueEntry, settings: Pick<ReaderSettings, 'showOriginalJp'>): string {
  if (lineLanguage(line) !== JAPANESE || settings.showOriginalJp) return line.original_jp;
  return formatSpacedKanaTokens(resolveDialogueTokens(line));
}

export function belowKana(line: DialogueEntry, settings: Pick<ReaderSettings, 'kanaReading' | 'showOriginalJp' | 'showRomaji'>, lang: string) {
  if (settings.kanaReading !== 'below' || lineLanguage(line) !== JAPANESE) return null;
  // Avoid repeating kana already shown as the main line or as the original under rōmaji.
  if (!settings.showOriginalJp && (lang === JAPANESE || settings.showRomaji)) return null;
  return lineText(line, { showOriginalJp: false });
}

/** The printed line as one continuous text, for selection and browser dictionaries. */
export function selectableLine(line: DialogueEntry): { text: string; lang: string; dir: 'ltr' | 'rtl' } {
  const lang = lineLanguage(line);
  return { text: lineText(line, { showOriginalJp: true }), lang, dir: textDirection(lang) };
}

/** Romanization of the whole line, when available. */
export function lineRomanization(line: DialogueEntry): string {
  const supplied = line.romaji?.trim();
  if (supplied) return supplied;
  if (lineLanguage(line) !== JAPANESE || /\p{Script=Han}/u.test(line.spaced_kana)) return '';
  return kanaToRomaji(line.spaced_kana);
}

/** The alternate script shown below the large text. Pinyin stays available with Zhuyin. */
export function alternateLineText(line: DialogueEntry, lang: string, settings: LetterSettings): { text: string; lang: string } | undefined {
  const language = lineLanguage(line);
  if (usesLatinLetters(language)) return;
  if (lang === inLatinLetters(language)) return { text: lineText(line, settings), lang: language };
  const text = lineRomanization(line);
  if (text) return { text, lang: inLatinLetters(language) };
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

export function withTranslation(line: DialogueEntry, reader: string, translation: string, googleTranslate = false): DialogueEntry {
  const next = reader === ENGLISH
    ? { ...line, translation_en: translation }
    : { ...line, translations: { ...line.translations, [reader]: translation } };
  const prior = (line.google_translated_languages ?? []).filter((lang) => lang !== reader);
  const attributed = googleTranslate ? [...prior, reader] : prior;
  if (attributed.length) next.google_translated_languages = attributed;
  else delete next.google_translated_languages;
  return next;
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

export function islandSourceDialogue(item: LanguageIslandItem, chapter: ChapterData | null) {
  if (!chapter || chapter.chapter_id !== item.sourceChapterId || item.sourceBubbleIndex === undefined) return;
  return chapter.panels.find((panel) => panel.panel_id === item.sourcePanelId)?.dialogues[item.sourceBubbleIndex];
}

/** An Island card can be rendered and inspected even when its source comic is unavailable. */
export function islandStudyLine(item: LanguageIslandItem, source?: DialogueEntry): DialogueEntry {
  const lang = item.lang ?? JAPANESE;
  const matchingSource = source && lineLanguage(source) === lang ? source : undefined;
  const studyWord = matchingSource && item.kind === 'word'
    ? lineWords(matchingSource).find((word) => word.kana === item.kana && word.surface === item.originalJp)
    : undefined;
  const line = matchingSource && item.kind === 'sentence' &&
    lineToSave(matchingSource) === item.kana && matchingSource.original_jp === item.originalJp
    ? matchingSource
    : {
        speaker_id: '',
        lang,
        spaced_kana: item.kana,
        original_jp: item.originalJp || item.kana,
        romaji: item.romaji,
        ...(studyWord && { pronunciation: studyWord.pronunciation, tokens: [studyWord] }),
      };
  // Keep a saved sentence's translation available as context when drilling into a word.
  const answerLanguage = item.translationLang ?? ENGLISH;
  return item.kind === 'sentence' && item.translation && !lineTranslation(line, answerLanguage)
    ? withTranslation(line, answerLanguage, item.translation)
    : line;
}

/** Use the saved answer first. A matching source may have been translated since the sentence was saved. */
export function islandStudyTranslation(item: LanguageIslandItem, line: DialogueEntry, readerLanguage: string) {
  if (item.translation) return { text: item.translation, lang: item.translationLang ?? ENGLISH };
  const text = item.kind === 'sentence' ? lineTranslation(line, readerLanguage) : '';
  return { text, lang: readerLanguage };
}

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
