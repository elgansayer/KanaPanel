import { languageName, ownLanguageName, usesLatinLetters } from '../utils/languages';
import { menuLanguage } from './messages';

/** The name in the language of the menus. `languageName` is the English one, which AI is asked with. */
export function menuLanguageName(code: string): string {
  const menus = menuLanguage();
  try {
    // For a language that it does not have, a browser would answer in its own one
    if (Intl.DisplayNames.supportedLocalesOf([menus]).length > 0) {
      const name = new Intl.DisplayNames([menus], { type: 'language', fallback: 'none' }).of(code);
      if (name) return name;
    }
  } catch {
    // Not a language that the browser knows
  }
  // Among other letters, the language's own name is easier to find than the English one
  return usesLatinLetters(menus) ? languageName(code) : ownLanguageName(code);
}

/** The name for lists: the reader's word first, so typing "T" finds Thai, then the name its speakers look for. */
export function languageLabel(code: string): string {
  const name = menuLanguageName(code);
  const own = ownLanguageName(code);
  return own.toLowerCase() === name.toLowerCase() || own === code ? name : `${name} (${own})`;
}
