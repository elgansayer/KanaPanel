import { ALL_LANGUAGES } from './languages';

const DIRECT_LANGUAGE_CODES: Record<string, string> = {
  af: 'afr', sq: 'sqi', am: 'amh', ar: 'ara', hy: 'hye', as: 'asm', az: 'aze', eu: 'eus', be: 'bel', bn: 'ben',
  bs: 'bos', bg: 'bul', my: 'mya', ca: 'cat', ceb: 'ceb', 'zh-Hans': 'chi_sim', 'zh-Hant': 'chi_tra', hr: 'hrv',
  cs: 'ces', da: 'dan', nl: 'nld', en: 'eng', eo: 'epo', et: 'est', fil: 'tgl', fi: 'fin', fr: 'fra', gl: 'glg',
  ka: 'kat', de: 'deu', el: 'ell', gu: 'guj', ht: 'hat', he: 'heb', hi: 'hin', hu: 'hun', is: 'isl', id: 'ind',
  ga: 'gle', it: 'ita', ja: 'jpn', jv: 'jav', kn: 'kan', kk: 'kaz', km: 'khm', ko: 'kor', ku: 'kur', ky: 'kir',
  lo: 'lao', la: 'lat', lv: 'lav', lt: 'lit', lb: 'ltz', mk: 'mkd', ms: 'msa', ml: 'mal', mt: 'mlt',
  mi: 'mri', mr: 'mar', mn: 'mon', ne: 'nep', no: 'nor', or: 'ori', ps: 'pus', fa: 'fas', pl: 'pol', pt: 'por',
  pa: 'pan', ro: 'ron', ru: 'rus', sa: 'san', sr: 'srp', si: 'sin', sk: 'slk', sl: 'slv', es: 'spa', sw: 'swa',
  sv: 'swe', tg: 'tgk', ta: 'tam', tt: 'tat', te: 'tel', th: 'tha', ti: 'tir', tr: 'tur', ug: 'uig',
  uk: 'ukr', ur: 'urd', uz: 'uzb', vi: 'vie', cy: 'cym', yi: 'yid', yo: 'yor', yue: 'chi_tra',
  chr: 'chr', iu: 'iku', dz: 'dzo', bo: 'bod', syr: 'syr', div: 'div', ckb: 'kur', 'sr-Latn': 'srp_latn',
};

const SCRIPT_LANGUAGE_CODES: Record<string, string> = {
  Jpan: 'jpn', Kore: 'kor', Hans: 'chi_sim', Hant: 'chi_tra', Latn: 'eng', Cyrl: 'rus', Arab: 'ara',
  Deva: 'hin', Beng: 'ben', Guru: 'pan', Gujr: 'guj', Orya: 'ori', Taml: 'tam', Telu: 'tel', Knda: 'kan',
  Mlym: 'mal', Sinh: 'sin', Thai: 'tha', Laoo: 'lao', Khmr: 'khm', Mymr: 'mya', Tibt: 'bod', Hebr: 'heb',
  Grek: 'ell', Geor: 'kat', Armn: 'hye', Ethi: 'amh', Syrc: 'syr', Thaa: 'div', Cans: 'iku', Mong: 'mon',
  Cher: 'chr',
};

function scriptModel(language: string): string {
  try {
    const script = new Intl.Locale(language).maximize().script ?? 'Latn';
    return SCRIPT_LANGUAGE_CODES[script] ?? 'eng';
  } catch {
    return 'eng';
  }
}

/** Every KanaPanel language gets the best available Tesseract model, falling back by script. */
export const languageCodes: Record<string, string> = Object.fromEntries(
  ALL_LANGUAGES.map((code) => [code, DIRECT_LANGUAGE_CODES[code] ?? scriptModel(code)])
);

/** Stable display order for the language picker. */
export const OCR_LANGUAGES: readonly string[] = Object.freeze(Object.keys(languageCodes));

export function ocrModelForLanguage(language: string): string {
  return languageCodes[language] ??
    languageCodes[language.toLowerCase()] ??
    DIRECT_LANGUAGE_CODES[language] ??
    DIRECT_LANGUAGE_CODES[language.split('-')[0]] ??
    scriptModel(language);
}
