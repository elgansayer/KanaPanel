import { msg } from '../i18n/messages';
import type { ReaderSettings } from '../types/reader';
import { JAPANESE, UNKNOWN_LANGUAGE, usesChineseCharacters, usesLatinLetters } from './languages';

/**
 * The ways to write the large text of a comic. Every language with its own letters can also be shown in Latin
 * ones. Japanese has kana besides, and Chinese has zhuyin.
 */
export type Letters = 'printed' | 'kana' | 'latin' | 'zhuyin';
type LetterSettings = Pick<ReaderSettings, 'letters' | 'showOriginalJp'>;

const isMandarin = (language: string): boolean => language.startsWith('zh-');

/** What a reader can choose from, by name. Empty for a language with Latin letters. */
export function letterChoices(language: string): { id: Letters; label: string }[] {
  if (language === UNKNOWN_LANGUAGE || usesLatinLetters(language)) return [];
  if (language === JAPANESE) return [{ id: 'kana', label: msg('Kana') }, { id: 'printed', label: msg('Kanji') }, { id: 'latin', label: msg('Rōmaji') }];
  if (isMandarin(language)) return [{ id: 'printed', label: msg('Chinese characters') }, { id: 'latin', label: msg('Pinyin') }, { id: 'zhuyin', label: msg('Zhuyin (bopomofo)') }];
  if (language === 'yue') return [{ id: 'printed', label: msg('Chinese characters') }, { id: 'latin', label: msg('Jyutping') }];
  if (usesChineseCharacters(language)) return [{ id: 'printed', label: msg('Chinese characters') }, { id: 'latin', label: msg('Latin letters') }];
  if (language === 'ko') return [{ id: 'printed', label: msg('Hangul') }, { id: 'latin', label: msg('Latin letters') }];
  return [{ id: 'printed', label: msg('As printed') }, { id: 'latin', label: msg('Latin letters') }];
}

export function lettersShown(language: string, { letters, showOriginalJp }: LetterSettings): Letters {
  if (letterChoices(language).length === 0) return 'printed';
  if (letters === 'latin' || (letters === 'zhuyin' && isMandarin(language))) return letters;
  return language === JAPANESE && !showOriginalJp ? 'kana' : 'printed';
}

/** The settings that show these letters. Kana and kanji have their own setting, which older apps know too. */
export const withLetters = (id: Letters): Partial<LetterSettings> =>
  id === 'latin' || id === 'zhuyin' ? { letters: id } : id === 'kana' ? { letters: 'own', showOriginalJp: false } : { letters: 'own', showOriginalJp: true };
