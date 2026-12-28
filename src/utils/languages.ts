/**
 * Languages of comics and readers, as BCP 47 codes such as `th`, `bn` or `zh-Hant`.
 *
 * A line of text without a language is Japanese: KanaPanel read only Japanese before 1.3.0, and the comics
 * from that time are still in readers' accounts and on their phones.
 */
export const JAPANESE = 'ja';
export const ENGLISH = 'en';

/** Codes that say nothing about the language: undetermined, several, none and not coded. */
const NO_LANGUAGE = new Set(['und', 'mul', 'zxx', 'mis']);
/** The language of a comic whose words were never read, such as page pictures added without AI. */
export const UNKNOWN_LANGUAGE = 'und';
/** Older or wider codes for a language in the list below. */
const SAME_AS: Record<string, string> = { nb: 'no', nn: 'no', tl: 'fil', iw: 'he', in: 'id', cmn: 'zh', arb: 'ar', swh: 'sw', npi: 'ne', ory: 'or', azj: 'az', uzn: 'uz', zsm: 'ms', lvs: 'lv', pes: 'fa', als: 'sq' };

/**
 * The code KanaPanel keeps for a language, or null if `raw` is not one. Regions are left out, because
 * readers choose Spanish and not the Spanish of one country. Chinese keeps its script, which changes the text.
 */
export function cleanLanguage(raw: unknown): string | null {
  if (typeof raw !== 'string' || !/^[A-Za-z]{2,3}([-_][A-Za-z0-9]{2,8})*$/.test(raw.trim())) return null;
  let locale: Intl.Locale;
  try {
    locale = new Intl.Locale(raw.trim().replaceAll('_', '-'));
  } catch {
    return null;
  }
  // For `und` there is no language at all
  const language = SAME_AS[locale.language] ?? locale.language;
  if (!language || NO_LANGUAGE.has(language)) return null;
  return language === 'zh' ? `zh-${locale.maximize().script === 'Hant' ? 'Hant' : 'Hans'}` : language;
}

/** The language of a saved comic. Undefined for one that was saved before comics had a language. */
export const savedLanguage = (raw: unknown): string | undefined =>
  raw === UNKNOWN_LANGUAGE ? UNKNOWN_LANGUAGE : (cleanLanguage(raw) ?? undefined);

/** What a reader can have comics translated into. A phone set to another language adds that one. */
const COMMON_LANGUAGES = (
  'af sq am ar hy as az eu be bn bs bg my ca ceb zh-Hans zh-Hant hr cs da nl en et fil fi fr gl ka de el gu ht ha ' +
  'he hi hu is ig id ga it ja jv kn kk km rw ko ku ky lo lv lt lb mk mg ms ml mt mi mr mn ne no or ps fa pl pt pa ' +
  'ro ru sr sd si sk sl so st es su sw sv tg ta te th ti tr tk ug uk ur uz vi cy xh yi yo zu'
).split(' ');

let names: { english: Intl.DisplayNames; own: Map<string, string> } | null = null;

/** The English name, such as "Thai". */
export function languageName(code: string): string {
  names ??= { english: new Intl.DisplayNames(['en'], { type: 'language' }), own: new Map() };
  try {
    return names.english.of(code) ?? code;
  } catch {
    return code;
  }
}

/** What speakers of the language call it, such as "ไทย". */
export function ownLanguageName(code: string): string {
  try {
    return new Intl.DisplayNames([code], { type: 'language' }).of(code) ?? languageName(code);
  } catch {
    return languageName(code);
  }
}

/** The name for lists: English first, so typing "T" finds Thai, then the name its speakers look for. */
export function languageLabel(code: string): string {
  const english = languageName(code);
  const own = ownLanguageName(code);
  return own.toLowerCase() === english.toLowerCase() || own === code ? english : `${english} (${own})`;
}

function deviceLanguages(): string[] {
  const from = typeof navigator === 'undefined' ? [] : (navigator.languages ?? [navigator.language]);
  return from.map(cleanLanguage).filter((code) => code !== null);
}

/** The language a new reader gets translations in: the one their phone or browser is set to. */
export const deviceLanguage = (): string => deviceLanguages()[0] ?? ENGLISH;

/** Every language to choose from, by English name, with the reader's own ones first. */
export function readerLanguages(chosen: string): string[] {
  const mine = [...new Set([...deviceLanguages(), chosen])];
  const others = COMMON_LANGUAGES.filter((code) => !mine.includes(code));
  return [...mine, ...others.sort((a, b) => languageName(a).localeCompare(languageName(b), 'en'))];
}

/** The language with its most usual country, which voices need: `th-TH`. */
export function speechLocale(code: string): string {
  try {
    const { language, region } = new Intl.Locale(code).maximize();
    return region ? `${language}-${region}` : language;
  } catch {
    return code;
  }
}

/** How the letters of a script are called in a regular expression, where that is not its own code. */
const SCRIPT_LETTERS: Record<string, string> = { Jpan: '\\p{sc=Hira}\\p{sc=Kana}\\p{sc=Han}', Kore: '\\p{sc=Hang}', Hans: '\\p{sc=Han}', Hant: '\\p{sc=Han}' };

/**
 * The `lang` of a title in a comic of this language. Many titles were typed in English, and a screen reader
 * must not read those with a Japanese voice.
 */
export function titleLanguage(title: string, comic: string): string | undefined {
  if (comic === UNKNOWN_LANGUAGE || /^Chapter \d+$/.test(title)) return undefined; // KanaPanel's own words
  const script = scriptOf(comic);
  return new RegExp(`[${SCRIPT_LETTERS[script] ?? `\\p{sc=${script}}`}]`, 'u').test(title) ? comic : undefined;
}

const RIGHT_TO_LEFT = new Set(['Arab', 'Hebr', 'Thaa', 'Syrc', 'Nkoo', 'Adlm', 'Rohg']);
/** Scripts whose letters touch or share marks. Space between the letters would break the words apart. */
const JOINED_LETTERS = new Set([...RIGHT_TO_LEFT, 'Beng', 'Deva', 'Guru', 'Gujr', 'Orya', 'Taml', 'Telu', 'Knda', 'Mlym', 'Sinh', 'Mymr', 'Khmr', 'Tibt', 'Mong']);

function scriptOf(code: string): string {
  try {
    return new Intl.Locale(code).maximize().script ?? 'Latn';
  } catch {
    return 'Latn';
  }
}

export const textDirection = (code: string): 'rtl' | 'ltr' => (RIGHT_TO_LEFT.has(scriptOf(code)) ? 'rtl' : 'ltr');
export const lettersJoin = (code: string): boolean => JOINED_LETTERS.has(scriptOf(code));
export const usesLatinLetters = (code: string): boolean => scriptOf(code) === 'Latn';

/** Languages written without spaces between words, so a reader cannot be shown where one word ends by looking for a space. */
const NO_WORD_SPACES = new Set(['ja', 'zh-Hans', 'zh-Hant', 'yue', 'th', 'lo', 'km', 'my', 'bo', 'dz', 'shn']);
export const writesWithoutSpaces = (code: string): boolean => NO_WORD_SPACES.has(code);

/** Whether a line needs no translation for this reader. */
export const isReadersLanguage = (lineLanguage: string, reader: string): boolean =>
  lineLanguage === reader || (lineLanguage.startsWith('zh-') && reader.startsWith('zh-'));
