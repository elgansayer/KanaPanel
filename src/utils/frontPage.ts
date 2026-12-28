import fs from 'node:fs';
import path from 'node:path';
import { cleanLanguage, ENGLISH, languageName, ownLanguageName, textDirection } from './languages';

/** The translations of the front page, `site/text/th.json`, by their English text. */
type Texts = Record<string, string>;

/** A text for translation in `site/index.html`: `{{Hello}}`. */
const TEXT = /\{\{(.*?)\}\}/g;

/** Links lose their address in the text that is translated, so that a translation cannot change it. */
const withoutAddresses = (html: string): string => html.replace(/<(\w+) [^>]*>/g, '<$1>');

const escapeHtml = (text: string): string =>
  text.replace(/[&"<>]/g, (c) => ({ '&': '&amp;', '"': '&quot;', '<': '&lt;', '>': '&gt;' })[c]!);

const read = (siteDir: string, file: string) => fs.readFileSync(path.join(siteDir, file), 'utf8');

/** The English texts that the page's script shows. */
const scriptTexts = (siteDir: string): string[] => [
  ...[...read(siteDir, 'reader.js').matchAll(/\bt\('([^']+)'/g)].map(([, text]) => text),
  ...comicTexts(read(siteDir, 'panels.js')),
];

/** Every English text of the front page. */
export function frontPageTexts(siteDir: string): string[] {
  const page = [...read(siteDir, 'index.html').matchAll(TEXT)].map(([, html]) => withoutAddresses(html));
  return [...new Set([...page, ...scriptTexts(siteDir)])];
}

/** What the short comic on the page says: descriptions, sentences and the meaning of each word. */
function comicTexts(panelsJs: string): string[] {
  const panels = JSON.parse(panelsJs.slice(panelsJs.indexOf('['), panelsJs.lastIndexOf(']') + 1)) as {
    alt: string;
    english: string;
    words: string[][];
  }[];
  return panels.flatMap((panel) => [panel.alt, panel.english, ...panel.words.flatMap((word) => word[3] ?? [])]);
}

/** The front page in every language that it has. */
export class FrontPage {
  private readonly texts = new Map<string, Texts>([[ENGLISH, {}]]);
  private readonly made = new Map<string, string>();
  private readonly scriptTexts: string[];
  readonly languages: string[];

  /** `template` is `site/index.html`, with the version of each script and style. */
  constructor(siteDir: string, private readonly template: string) {
    this.scriptTexts = scriptTexts(siteDir);
    const dir = path.join(siteDir, 'text');
    for (const file of fs.existsSync(dir) ? fs.readdirSync(dir) : []) {
      if (file.endsWith('.json')) this.texts.set(file.slice(0, -5), JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8')) as Texts);
    }
    this.languages = [...this.texts.keys()].sort((a, b) => languageName(a).localeCompare(languageName(b), 'en'));
  }

  /** The first of the visitor's own languages that the page has. */
  languageFor(acceptLanguage: string | undefined): string {
    const wanted = (acceptLanguage ?? '')
      .split(',')
      .map((part) => {
        const [tag, q] = part.trim().split(/\s*;\s*q=/);
        return { language: cleanLanguage(tag), q: q === undefined ? 1 : Number(q) };
      })
      .filter(({ q }) => q > 0)
      .sort((a, b) => b.q - a.q);
    return wanted.find(({ language }) => language && this.texts.has(language))?.language ?? ENGLISH;
  }

  /** `at` is the address without its first stroke: `th`, or nothing for the page that everybody starts from. */
  html(language: string, at = language): string {
    const key = `${language} ${at}`;
    let html = this.made.get(key);
    if (!html) this.made.set(key, (html = this.make(language, at)));
    return html;
  }

  private make(language: string, at: string): string {
    const texts = this.texts.get(language) ?? {};
    const direction = textDirection(language);
    const own = ownLanguageName(language);
    const links = this.languages.map((code) => {
      const english = languageName(code);
      const name = ownLanguageName(code);
      const both = name === english ? '' : ` <span lang="en" dir="ltr">(${escapeHtml(english)})</span>`;
      const here = code === language ? ' aria-current="true"' : '';
      return `<li><a href="/${code}" hreflang="${code}" lang="${code}" dir="${textDirection(code)}"${here}>${escapeHtml(name)}</a>${both}</li>`;
    });
    const values: Record<string, string> = {
      lang: language === ENGLISH ? 'en-GB' : language,
      dir: direction,
      path: at,
      language: escapeHtml(own),
      'language-in-english': own === languageName(language) ? '' : ` (${escapeHtml(languageName(language))})`,
      languages: links.join('\n'),
      // Only the script's own texts, and `<` cannot end the script element
      texts: JSON.stringify(Object.fromEntries(this.scriptTexts.flatMap((text) => (texts[text] ? [[text, texts[text]]] : [])))).replaceAll('<', '\\u003c'),
    };
    return this.template
      .replace(TEXT, (_, html: string) => {
        const translated = texts[withoutAddresses(html)];
        if (!translated) return html;
        const opening = html.match(/<\w+ [^>]*>/g) ?? [];
        // Some of the texts are inside attributes, which a quotation mark would end
        return translated.replaceAll('"', '&quot;').replace(/<(a)>/g, () => opening.shift() ?? '');
      })
      .replace(/%([a-z-]+)%/g, (whole, name: string) => values[name] ?? whole);
  }
}
