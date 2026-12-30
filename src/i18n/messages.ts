/**
 * The words of KanaPanel's own menus, in the language of the reader.
 *
 * The English text is the key: `t('Add a comic')`. A text that the chosen language does not have yet is shown
 * in English. `npm run menus` finds the texts and translates the new ones into `public/menus/`.
 * The server uses some of the same files. There, and in the unit tests, everything stays English.
 */
import { ENGLISH } from '../utils/languages';

/** One text, or one for each plural form that the language has. */
export type Message = string | Partial<Record<Intl.LDMLPluralRule, string>>;
export type Messages = Record<string, Message>;
type Values = Record<string, string | number>;

let language = ENGLISH;
let messages: Messages = {};
const listeners = new Set<() => void>();

const fill = (text: string, values: Values): string =>
  text.replace(/\{(\w+)\}/g, (gap, name: string) => String(values[name] ?? gap));

/** The text in the language of the menus. `t('Panel {n}', { n: 3 })` fills in the gaps. */
export function t(text: string, values: Values = {}): string {
  const found = messages[text];
  return fill(typeof found === 'string' ? found : text, values);
}

/** A text with a number, which many languages write in more than two ways. `{count}` is the number. */
export function plural(count: number, one: string, other: string, values: Values = {}): string {
  const found = messages[other];
  const translated = typeof found === 'object';
  const forms = translated ? found : { one, other };
  const form = forms[new Intl.PluralRules(translated ? language : ENGLISH).select(count)] ?? forms.other ?? other;
  return fill(form, { count, ...values });
}

/** Marks a text that is shown later with `t()`, such as one in a list that is made when the app starts. */
export const msg = (text: string): string => text;

/** A chapter's title. "Chapter 5" is KanaPanel's own name for a chapter without one. */
export function chapterName(title: string): string {
  const chapterNumber = /^Chapter (\d+(?:\.\d+)?)$/.exec(title)?.[1];
  return chapterNumber ? t('Chapter {chapterNumber}', { chapterNumber }) : title;
}

// Keep story translations separate from the app's controls.
let storyLanguage = '';
let storyTexts = new Map<string, string>();

export function setStoryTexts(code: string, texts: Map<string, string>) {
  storyLanguage = code;
  storyTexts = texts;
}

export function storyText(text: string): string {
  return (storyLanguage === language && storyTexts.get(text)) || t(text);
}

/**
 * The description of a picture for a screen reader. KanaPanel describes the pages that a reader adds as
 * "My comic, chapter 2, page 3, panel 1" or "Chapter 2 — Page 3, Panel 1", and saves that in English.
 */
export function pictureText(alt: string): string {
  const own = /^(?:(.*?)(?:, chapter (\d+(?:\.\d+)?),| —) )?page (\d+)(?:, panel (\d+))?$/i.exec(alt);
  if (!own) return storyText(alt);
  const [, title, chapterNumber, pageNumber, panelNumber] = own;
  return [
    title && chapterName(title),
    chapterNumber && t('Chapter {chapterNumber}', { chapterNumber }),
    t('Page {pageNumber}', { pageNumber }),
    panelNumber && t('Panel {panelNumber}', { panelNumber }),
  ]
    .filter(Boolean)
    .join(', ');
}

export const menuLanguage = (): string => language;

export function setMessages(code: string, next: Messages): void {
  language = code;
  messages = next;
  for (const listener of listeners) listener();
}

export function onMessagesChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
