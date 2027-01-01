/**
 * Translates the new texts of the menus and of the front page: `npm run menus` for every language, or
 * `npm run menus -- th bn` for some. It asks Gemini with KanaPanel's own key and writes `public/menus/` and
 * `site/text/`, which are kept in git. A text that is translated already is not sent again, so to have one
 * translated anew, delete it from those files.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { GoogleGenAI } from '@google/genai';
import type { Message } from '../../src/i18n/messages';
import { frontPageTexts } from '../../src/utils/frontPage';
import { ENGLISH, languageName, MENU_LANGUAGES, ownLanguageName } from '../../src/utils/languages';
import { collectTexts, MENUS_DIR, pluralForms, problemWith, type MenuText } from './texts';

const MODEL = 'gemini-3.8-flash';
/** Dollars for a million tokens, to print what a run cost. */
const PRICE = { input: 0.75, output: 3.75 };
const TOGETHER = 60;
const AT_ONCE = 40;
/** The names of things. They are translated first, so that every other text can use the same words. */
const NAMES = [
  'Panel Lab',
  'Language Island',
  'Island',
  'Options',
  'Comics',
  'My comics',
  'KanaPanel comics',
  'Chapter',
  'Page {pageNumber}',
  'Panel {panelNumber}',
  'Favourites',
  'AI conversions',
  'Reader',
  'Voice',
];

const INSTRUCTION = `You translate the interface of KanaPanel, an app and website that shows comics one panel at a time with large text, for people with low vision and blindness and for people who learn a language. Many readers use a screen reader, so every label must be clear when it is only heard.

Rules:
- Write what a native speaker would expect in a well-made phone app: short, plain and polite, with the usual words of Android and iPhone in that language. Translate the meaning, not word by word.
- Buttons and labels stay as short as the English ones where the language allows it.
- Keep every gap such as {count} or {language} exactly as it is, and put it where the grammar wants it. A gap is filled with a number or a name in its basic form, so phrase the sentence so that this is right without an ending.
- Keep tags such as <a>…</a> or <strong>…</strong> around the same part of the meaning.
- Keep names: KanaPanel, Mokuro, Wikidata, Wikimedia Commons, Open Library, CC0, Google, Gemini, OpenAI, ElevenLabs, Azure, Claude, Ollama, LM Studio, VOICEVOX, Anki, Tailscale, GitHub, PostHog, Android, and file endings such as .zip, .mokuro. Keep the word DELETE inside <code>.
- "Panel" is one picture of a comic page. "Bubble" is a speech bubble. "Chapter" is a chapter of a comic. "Conversion" is when AI reads the pages of a comic and turns them into panels with text. "Kana", "Kanji", "Rōmaji", "Chinese characters", "Pinyin", "Zhuyin (bopomofo)", "Jyutping", "Hangul", "Latin letters" and "As printed" are choices of the letters that a comic is shown in: use the usual names of these scripts in the language. "Read" is a button that opens a comic to read it.
- Two views have a name. Give them a short natural name that says what the view is. Do not translate the words "lab" and "island", and do not leave them in English. "Panel Lab" shows a comic panel by panel: name it like "Panel by panel". "Language Island", also "Island" where there is little room, is the reader's own collection of saved words and sentences: name it like "My words".
- "file" says where a text is used. Texts from one file are on one screen and follow each other.
- Never leave a word in English, except the names above, names of other products and what stands in quotation marks from another app. Write kana and kanji in the letters of the language.`;

const key = fs.readFileSync(path.join(os.homedir(), '.config/kanapanel/gemini.key'), 'utf8').trim();
const gemini = new GoogleGenAI({ apiKey: key });
const used = { requests: 0, input: 0, output: 0 };

async function ask(code: string, texts: MenuText[], remark: string): Promise<(Message | undefined)[]> {
  const forms = pluralForms(code);
  const lines = texts.map(({ text, one, file }, id) => (one ? { id, file, one, other: text } : { id, file, text }));
  used.requests += 1;
  const answer = await gemini.interactions.create({
    model: MODEL,
    system_instruction: INSTRUCTION,
    input: `Translate into ${languageName(code)} (${ownLanguageName(code)}, language code ${code}). Give one answer for each id.
Texts with "one" and "other" contain a number: give "forms" with the plural forms ${forms.join(', ')} of the Unicode CLDR, and keep {count} in each. For the others give "text".${remark}

${JSON.stringify(lines)}`,
    // An answer that never ends has happened
    generation_config: { thinking_level: 'low', max_output_tokens: 16_000 },
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            id: { type: 'integer' },
            text: { type: 'string' },
            forms: { type: 'object', properties: Object.fromEntries(forms.map((form) => [form, { type: 'string' }])), required: forms },
          },
          required: ['id'],
        },
      },
    },
    store: false,
  });
  used.input += answer.usage?.total_input_tokens ?? 0;
  used.output += (answer.usage?.total_output_tokens ?? 0) + (answer.usage?.total_thought_tokens ?? 0);
  const made: (Message | undefined)[] = texts.map(() => undefined);
  for (const { id, text, forms: plural } of JSON.parse(answer.output_text ?? '[]') as { id: number; text?: string; forms?: Partial<Record<Intl.LDMLPluralRule, string>> }[]) {
    // Sometimes it answers with forms because of a {count} that needs none
    if (texts[id]) made[id] = texts[id].one ? plural : (text ?? plural?.other);
  }
  return made;
}

/** Asks again for what is missing or wrong. What stays wrong is left out, and is shown in English. */
async function translate(code: string, texts: MenuText[], names: string): Promise<Map<string, Message>> {
  const done = new Map<string, Message>();
  let open = texts;
  let remark = names;
  for (let round = 0; open.length > 0 && round < 4; round += 1) {
    const problems: string[] = [];
    try {
      const made = await ask(code, open, remark);
      open.forEach((text, i) => {
        const problem = problemWith(text, made[i], code);
        if (problem) problems.push(`"${text.text}": ${problem}`);
        else done.set(text.text, made[i]!);
      });
      remark = `${names}\nYour last answer had these mistakes, do not repeat them:\n${problems.join('\n')}`;
    } catch (err) {
      console.warn(`${code}: ${err instanceof Error ? err.message.slice(0, 200) : err}`);
      await new Promise((resolve) => setTimeout(resolve, 3000 * (round + 1)));
    }
    open = open.filter(({ text }) => !done.has(text));
    if (round === 3 && open.length > 0) console.warn(`${code}: not translated: ${problems.join(' | ')}`);
  }
  return done;
}

let running = 0;
const waiting: (() => void)[] = [];

/** Runs at most AT_ONCE jobs at the same time. */
async function inTurn<T>(job: () => Promise<T>): Promise<T> {
  if (running < AT_ONCE) running += 1;
  else await new Promise<void>((resolve) => waiting.push(resolve));
  try {
    return await job();
  } finally {
    const next = waiting.shift();
    if (next) next();
    else running -= 1;
  }
}

const inBatches = <T>(items: T[]): T[][] =>
  Array.from({ length: Math.ceil(items.length / TOGETHER) }, (_, i) => items.slice(i * TOGETHER, (i + 1) * TOGETHER));

/** The texts of one language in one folder: what is there, and what is still missing. */
function openTexts(dir: string, texts: MenuText[], code: string) {
  const file = path.join(dir, `${code}.json`);
  const known = fs.existsSync(file) ? (JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, Message>) : {};
  const isMissing = (text: MenuText) => problemWith(text, known[text.text], code) !== null;
  const save = () => {
    // Without the texts that KanaPanel no longer has
    const kept = texts.filter((text) => !isMissing(text)).map(({ text }) => [text, known[text]]);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(file, `${JSON.stringify(Object.fromEntries(kept), null, 1)}\n`);
  };
  const add = async (batch: MenuText[], names: string) => {
    const made = await inTurn(() => translate(code, batch, names));
    for (const [text, message] of made) known[text] = message;
    save();
  };
  save();
  return { known, missing: () => texts.filter(isMissing), add };
}

const MENU_TEXTS = collectTexts();
const FRONT_PAGE_TEXTS = frontPageTexts('site').map((text): MenuText => ({ text, file: 'front page of the website' }));

async function translateLanguage(code: string): Promise<void> {
  const menus = openTexts(MENUS_DIR, MENU_TEXTS, code);
  const frontPage = openTexts('site/text', FRONT_PAGE_TEXTS, code);
  const newNames = menus.missing().filter(({ text }) => NAMES.includes(text));
  if (newNames.length > 0) await menus.add(newNames, '');
  const words = NAMES.filter((name) => menus.known[name]).map((name) => `"${name}" is "${menus.known[name]}"`);
  const names = `\nUse these words for the same things, in the form that the grammar needs: ${words.join(', ')}.`;
  await Promise.all([menus, frontPage].flatMap(({ missing, add }) => inBatches(missing()).map((batch) => add(batch, names))));
}

const languages = process.argv.length > 2 ? process.argv.slice(2) : MENU_LANGUAGES.filter((code) => code !== ENGLISH);
await Promise.all(languages.map(translateLanguage));
const cost = (used.input * PRICE.input + used.output * PRICE.output) / 1e6;
console.log(`${used.requests} requests for ${languages.length} languages, ${used.input} + ${used.output} tokens, about $${cost.toFixed(2)}`);
