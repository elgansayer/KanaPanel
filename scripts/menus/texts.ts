/**
 * Finds the English texts of KanaPanel's menus in the code, for `translate.ts` and for the unit test that
 * looks for texts without a translation.
 */
import fs from 'node:fs';
import path from 'node:path';
import type { Message } from '../../src/i18n/messages';
import { usesLatinLetters } from '../../src/utils/languages';

/** The other forms of a text with a number have their own English, the one for 1. */
export interface MenuText {
  text: string;
  one?: string;
  /** The first file that uses it. */
  file: string;
}

export const MENUS_DIR = 'public/menus';

/** Only administrators see these, or nobody: requests that KanaPanel itself never sends. */
const NOT_FOR_READERS = ['src/components/AdminQueue.tsx', 'src/components/AiReportList.tsx'];
const NOT_A_READERS_ERROR =
  /administrators|GEMINI_API_KEY|webhook|metadata|slug|chapter_id|panel_id|panels array|CDN|allowlisted|JSON|Stripe|session ID|path|static file|upload address|MAX_|profile ID|series ID|GigaViewer|https:\/\/|empty translation|canvas/i;

const STRING = String.raw`'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"`;
const MARKED = new RegExp(String.raw`\b(?:t|msg|rich)\(\s*(${STRING})`, 'g');
const NUMBERED = new RegExp(String.raw`\bplural\((?:[^'"]|'(?=\w+'))*?,\s*(${STRING}),\s*(${STRING})`, 'g');
/** The screen looks the text of an error up when it shows it. */
const ERRORS = new RegExp(String.raw`(?:\berror: |new \w*(?:Error|Needed)\(\s*)(${STRING})`, 'g');

const read = (literal: string): string =>
  literal
    .slice(1, -1)
    .replace(/\\u([0-9a-fA-F]{4})/g, (_, code: string) => String.fromCharCode(parseInt(code, 16)))
    .replace(/\\(.)/g, '$1');

export function collectTexts(root = '.'): MenuText[] {
  const found = new Map<string, MenuText>();
  const add = (text: string, file: string, one?: string) => {
    if (/\p{L}/u.test(text) && !found.has(text)) found.set(text, { text, file, ...(one && { one }) });
  };
  const files = fs
    .readdirSync(path.join(root, 'src'), { recursive: true, encoding: 'utf8' })
    .filter((file) => /\.tsx?$/.test(file) && !/\.test\.ts$/.test(file))
    .map((file) => `src/${file.replaceAll(path.sep, '/')}`)
    // Screens first: their texts stand in the order in which readers meet them
    .sort((a, b) => Number(b.endsWith('.tsx')) - Number(a.endsWith('.tsx')) || a.localeCompare(b));
  for (const file of [...files, 'server.ts']) {
    if (NOT_FOR_READERS.includes(file)) continue;
    const code = fs.readFileSync(path.join(root, file), 'utf8').replace(/^\s*(?:\*|\/\/|\/\*).*$/gm, '');
    for (const [, one, other] of code.matchAll(NUMBERED)) add(read(other), file, read(one));
    for (const [, text] of code.matchAll(MARKED)) add(read(text), file);
    for (const [, text] of code.matchAll(ERRORS)) {
      if (/ .* /.test(text) && !NOT_A_READERS_ERROR.test(text)) add(read(text), file);
    }
  }
  // What a screen reader says about the pictures of the free comics, who speaks in them, and their names
  const gallery = path.join(root, 'public/gallery');
  for (const comic of fs.readdirSync(gallery).sort()) {
    const chapter = path.join(gallery, comic, 'chapter.json');
    if (!fs.existsSync(chapter)) continue;
    const { panels } = JSON.parse(fs.readFileSync(chapter, 'utf8')) as { panels: { alt: string; dialogues: { speaker_id: string }[] }[] };
    for (const { alt, dialogues } of panels) for (const text of [alt, ...dialogues.map((line) => line.speaker_id)]) add(text, 'free comics');
  }
  for (const comic of JSON.parse(fs.readFileSync(path.join(root, 'src/gallery.json'), 'utf8')) as { english: string }[]) add(comic.english, 'free comics');
  return [...found.values()];
}

/** The gaps and tags of a text, which a translation must have too: `{count}`, `<a>`. */
export const marksOf = (text: string): string => [...new Set(text.match(/\{\w+\}|<\/?\w+>/g) ?? [])].sort().join(' ');

/** Names and signs that stay as they are in every language. */
const KEPT =
  /KanaPanel|Mokuro|CBZ|Wikidata|Wikimedia Commons|Open Library|CC0|Google(?: Play| Translate| Sheets| Colab)?|Gemini|OpenAI|ElevenLabs|Azure|Anthropic|Claude|Ollama|LM Studio|VOICEVOX|AivisSpeech|Anki|Tailscale|GitHub|PostHog|Android|iPhone|iPad|Python|Linux|Chrome|Safari|Firefox|Brave|Firebase|Excel|Shima Sanpo|Renshuu(?: Islands)?|(?:Shonen )?Jump\+?|Kiyohiko Azuma|yotsuba|"missing initial state"|Authentication|Console|Authorized domains|Text to Speech|Voices|Speech|webhook|https?:?|\S*\.(?:zip|webp|png|jpe?g|pdf|cbz|mokuro|json|py|txt|md)\b|<code>.*?<\/code>|\{\w+\}|<[^>]+>/gi;

/** The plural forms that a language has for the numbers here. Italian has one more, for a million. */
export function pluralForms(code: string): Intl.LDMLPluralRule[] {
  const rules = new Intl.PluralRules(code);
  return [...new Set([...Array.from({ length: 200 }, (_, n) => rules.select(n)), 'other' as const])];
}

/** What is wrong with a translation, or null. */
export function problemWith({ text, one }: MenuText, message: Message | undefined, code: string): string | null {
  if (!message) return 'it is missing';
  if (one ? typeof message !== 'object' : typeof message !== 'string') return one ? 'it needs plural forms' : 'it needs one text';
  const forms = typeof message === 'string' ? [message] : Object.values(message);
  if (typeof message === 'object') {
    const missing = pluralForms(code).filter((form) => !message[form]?.trim());
    if (missing.length > 0) return `it has no plural form for ${missing.join(', ')}`;
  }
  for (const form of forms) {
    if (!form.trim()) return 'it is empty';
    // A language may write one or two in words, without the number
    if (marksOf(form) !== marksOf(text) && !(one && marksOf(form) === marksOf(text.replace('{count}', '')))) return `it must have ${marksOf(text) || 'no gaps or tags'}`;
    const words = text.replace(KEPT, '');
    // In a language with other letters, a word in Latin letters was not translated
    const english = usesLatinLetters(code) ? [] : (form.replace(KEPT, '').match(/[A-Za-z]*[a-z]{3,}/g) ?? []);
    if (english.length > 0) return `it leaves "${english.join('", "')}" in English`;
    if (form === text && (words.match(/[a-z]{2,}/gi) ?? []).length > 2) return 'it is still English';
  }
  return null;
}
