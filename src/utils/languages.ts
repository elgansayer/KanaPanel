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
const SAME_AS: Record<string, string> = { nb: 'no', nn: 'no', tl: 'fil', iw: 'he', in: 'id', cmn: 'zh', arb: 'ar', swh: 'sw', npi: 'ne', ory: 'or', azj: 'az', uzn: 'uz', zsm: 'ms', lvs: 'lv', pes: 'fa', als: 'sq', khk: 'mn', gom: 'kok', knn: 'kok', quy: 'qu', hnj: 'hmn', mww: 'hmn' };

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

/** The languages that KanaPanel's menus are translated into. `npm run menus` makes a file for each. */
export const MENU_LANGUAGES: readonly string[] = (
  'af sq am ar hy as az eu be bn bs bg my ca ceb zh-Hans zh-Hant hr cs da nl en et fil fi fr gl ka de el gu ht ha ' +
  'he hi hu is ig id ga it ja jv kn kk km rw ko ku ky lo lv lt lb mk mg ms ml mt mi mr mn ne no or ps fa pl pt pa ' +
  'ro ru sr sd si sk sl so st es su sw sv tg ta te th ti tr tk ug uk ur uz vi cy xh yi yo zu ' +
  'ak ay bho bm ckb co doi dv ee eo fy gd gn haw hmn ilo kok kri la lg ln lus mai mni nso ny om qu sa sm sn tn ts tt yue'
).split(' ');

/**
 * More languages that comics can be translated into. Any language can be read in a comic, and a phone set to a
 * language that is in neither list adds that one.
 */
const MORE_LANGUAGES = (
  'ab ace ach aa alz an arz ary ast av awa ba bal ban bar bbc bci bem bew bi bik bjn bo br btx bts bua ce cgg ch chk ' +
  'chm chr cnh cr crh crs csb cv din dov dsb dyu dz ff fj fo fon frr fur gaa gag gil grc gsw gv hak hil hne hrx hsb ' +
  'iba ia io iu jam kaa kab kac kam kbd kek kg kha ki kl kr krc ks ktu kum kv lah lez li lij lmo ltg lua luo lzh mad ' +
  'mag mak mam mer mfe mh min mnw mos mwr na nan nap nd nds new nhe niu nqo nr nus nv oc oj os pag pam pap pau pcm pi ' +
  'pms quc rm rn rom rue sah sas sat sc scn sco se sg shi shn srn ss sus syr szl tcy tet tiv to tpi trp tum tvl ty tyv ' +
  'tzm udm ve vec war wa wo wuu xal yua za zap zgh zza'
).split(' ');

/** Every language KanaPanel knows for a comic. Local OCR offers all of them. */
export const ALL_LANGUAGES: readonly string[] = [...new Set([...MENU_LANGUAGES, ...MORE_LANGUAGES])];

/** English names that browsers do not have. */
const MISSING_NAMES: Record<string, string> = {
  alz: 'Alur', bci: 'Baoulé', btx: 'Batak Karo', bts: 'Batak Simalungun', cnh: 'Hakha Chin', dov: 'Dombe', hne: 'Chhattisgarhi', hrx: 'Hunsrik',
  ktu: 'Kituba', mam: 'Mam', mnw: 'Mon', nhe: 'Nahuatl', trp: 'Kokborok', yua: 'Yucatec Maya',
};

/** What speakers call their language, where Chrome does not know it. */
const OWN_NAMES: Record<string, string> = {
  as: 'অসমীয়া', ay: 'Aymar aru', be: 'беларуская', bho: 'भोजपुरी', bm: 'bamanakan', ckb: 'کوردیی ناوەندی',
  co: 'Corsu', cy: 'Cymraeg', doi: 'डोगरी', dv: 'ދިވެހި', ee: 'eʋegbe', eu: 'euskara', fy: 'Frysk', ga: 'Gaeilge',
  gd: 'Gàidhlig', gl: 'galego', gn: 'Avañeʼẽ', haw: 'ʻŌlelo Hawaiʻi', hmn: 'Hmoob', ht: 'Kreyòl ayisyen',
  hy: 'հայերեն', ilo: 'Ilokano', is: 'íslenska', jv: 'Basa Jawa', ka: 'ქართული', km: 'ខ្មែរ', ku: 'kurdî (kurmancî)',
  ky: 'кыргызча', la: 'Latina', lb: 'Lëtzebuergesch', lg: 'Luganda', ln: 'lingála', lo: 'ລາວ', lus: 'Mizo ṭawng',
  mai: 'मैथिली', mi: 'te reo Māori', mk: 'македонски', mn: 'монгол', mni: 'মৈতৈলোন্', mt: 'Malti', my: 'မြန်မာ',
  ne: 'नेपाली', nso: 'Sesotho sa Leboa', ny: 'Chichewa', om: 'Oromoo', or: 'ଓଡ଼ିଆ', ps: 'پښتو', qu: 'Runasimi',
  rw: 'Ikinyarwanda', sa: 'संस्कृत भाषा', si: 'සිංහල', sm: 'Gagana Sāmoa', sn: 'chiShona', so: 'Soomaali',
  sq: 'shqip', st: 'Sesotho', su: 'Basa Sunda', tg: 'тоҷикӣ', ti: 'ትግርኛ', tk: 'türkmen dili', tn: 'Setswana',
  ts: 'Xitsonga', tt: 'татарча', ug: 'ئۇيغۇرچە', xh: 'IsiXhosa', yi: 'ייִדיש', yo: 'Èdè Yorùbá', yue: '粵語',
  zu: 'isiZulu',
};

let englishNames: Intl.DisplayNames | null = null;

/** The English name, such as "Thai". The code itself if nobody knows a name. */
export function languageName(code: string): string {
  englishNames ??= new Intl.DisplayNames(['en'], { type: 'language', fallback: 'none' });
  try {
    return englishNames.of(code) ?? MISSING_NAMES[code] ?? code;
  } catch {
    return code;
  }
}

/** What speakers of the language call it, such as "ไทย". */
export function ownLanguageName(code: string): string {
  try {
    return OWN_NAMES[code] ?? new Intl.DisplayNames([code], { type: 'language', fallback: 'none' }).of(code) ?? languageName(code);
  } catch {
    return languageName(code);
  }
}

/** Where the front page of the website keeps the language that somebody chose there. */
const CHOSEN_LANGUAGE_KEY = 'kanapanel_language';

function deviceLanguages(): string[] {
  if (typeof window === 'undefined') return [];
  let chosen: string | null = null;
  try {
    chosen = window.localStorage.getItem(CHOSEN_LANGUAGE_KEY);
  } catch {
    // Without storage there was no choice
  }
  const from = [chosen, ...(navigator.languages ?? [navigator.language])];
  return from.map(cleanLanguage).filter((code) => code !== null);
}

/** The language a new reader gets translations in: the one their phone or browser is set to. */
export const deviceLanguage = (): string => deviceLanguages()[0] ?? ENGLISH;

/**
 * The language of the menus for a reader. If there are no menus in their language, their phone or browser may
 * have another one that they read, and English is the last.
 */
export const menusFor = (reader: string): string =>
  [reader, ...deviceLanguages()].find((code) => MENU_LANGUAGES.includes(code)) ?? ENGLISH;

/**
 * Every language to choose from: first the reader's own ones, then those with menus and those without, by their
 * name in the language of the menus.
 */
export function readerLanguages(chosen: string, name: (code: string) => string = languageName, menus = ENGLISH) {
  const mine = [...new Set([...deviceLanguages(), chosen])];
  const others = (codes: readonly string[]) =>
    codes
      .filter((code) => !mine.includes(code) && languageName(code) !== code) // An older browser does not know every name
      .sort((a, b) => name(a).localeCompare(name(b), menus));
  return { mine, withMenus: others(MENU_LANGUAGES), withoutMenus: others(MORE_LANGUAGES) };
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

/** Finds a letter that the language is written with. */
export function scriptPattern(code: string): RegExp {
  const script = scriptOf(code);
  return new RegExp(`[${SCRIPT_LETTERS[script] ?? `\\p{sc=${script}}`}]`, 'u');
}

/**
 * The `lang` of a title in a comic of this language. Many titles were typed in English, and a screen reader
 * must not read those with a Japanese voice.
 */
export function titleLanguage(title: string, comic: string): string | undefined {
  if (comic === UNKNOWN_LANGUAGE || /^Chapter \d+$/.test(title)) return undefined; // KanaPanel's own words
  return scriptPattern(comic).test(title) ? comic : undefined;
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

/** Use the locale for neutral text and let the browser resolve lines that start in another script. */
export function readingDirection(language: string, text: string): 'ltr' | 'rtl' | 'auto' {
  if (language === UNKNOWN_LANGUAGE) return 'auto';
  const firstStrong = text.match(/[\p{L}\u061c\u200e\u200f]/u)?.[0];
  if (!firstStrong) return textDirection(language);
  try {
    if (scriptPattern(language).test(firstStrong)) return textDirection(language);
  } catch {
    // The browser can resolve the direction even if Intl reports a script without a matching Unicode alias.
  }
  return 'auto';
}

/** The `lang` of the sound of a word in Latin letters, such as rōmaji. */
export const inLatinLetters = (code: string): string => `${code.split('-')[0]}-Latn`;
export const lettersJoin = (code: string): boolean => JOINED_LETTERS.has(scriptOf(code));
export const usesChineseCharacters = (code: string): boolean => /^Han[st]$/.test(scriptOf(code));
export const usesLatinLetters = (code: string): boolean => scriptOf(code) === 'Latn';

/** Languages written without spaces between words, so a reader cannot be shown where one word ends by looking for a space. */
const NO_WORD_SPACES = new Set(['ja', 'zh-Hans', 'zh-Hant', 'yue', 'wuu', 'nan', 'hak', 'lzh', 'th', 'lo', 'km', 'my', 'bo', 'dz', 'shn', 'mnw']);
export const writesWithoutSpaces = (code: string): boolean => NO_WORD_SPACES.has(code);

/** Whether a line needs no translation for this reader. */
export const isReadersLanguage = (lineLanguage: string, reader: string): boolean =>
  lineLanguage === reader || (lineLanguage.startsWith('zh-') && reader.startsWith('zh-'));
