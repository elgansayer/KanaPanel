import { createWorker } from 'tesseract.js';
import { ALL_LANGUAGES } from './languages';

export interface LocalOcrBox {
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
  confidence?: number;
}

export interface LocalOcrPage {
  text: string;
  boxes: LocalOcrBox[];
}

export interface LocalOcrOptions {
  signal?: AbortSignal;
  onProgress?: (done: number, total: number) => void;
  worker?: Awaited<ReturnType<typeof createBrowserOcrWorker>>;
}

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

export function browserOcrModel(language: string): string {
  return languageCodes[language] ??
    languageCodes[language.toLowerCase()] ??
    DIRECT_LANGUAGE_CODES[language] ??
    DIRECT_LANGUAGE_CODES[language.split('-')[0]] ??
    scriptModel(language);
}

/** Creates a worker using the app's bundled Tesseract runtime for both full-page and crop passes. */
export async function createBrowserOcrWorker(language: string) {
  const code = browserOcrModel(language);
  const runtimeBase = `${import.meta.env.BASE_URL}tesseract/`;
  return createWorker(code, 1, {
    workerPath: `${runtimeBase}worker.min.js`,
    corePath: runtimeBase,
    langPath: 'https://tessdata.projectnaptha.com/4.0.0',
    workerBlobURL: false,
  });
}

/** Tesseract runs in a worker. Images are passed to the local worker and never sent to an API. */
export async function recognizeBrowserPages(
  files: File[],
  language: string,
  options: LocalOcrOptions = {},
): Promise<LocalOcrPage[]> {
  if (options.signal?.aborted) throw new DOMException('OCR cancelled.', 'AbortError');
  const worker = options.worker ?? await createBrowserOcrWorker(language);
  const ownsWorker = !options.worker;
  try {
    const pages: LocalOcrPage[] = [];
    for (const [index, file] of files.entries()) {
      if (options.signal?.aborted) throw new DOMException('OCR cancelled.', 'AbortError');
      const result = await worker.recognize(file, undefined, { blocks: true });
      if (options.signal?.aborted) throw new DOMException('OCR cancelled.', 'AbortError');
      const bitmap = await createImageBitmap(file);
      const imageWidth = bitmap.width;
      const imageHeight = bitmap.height;
      bitmap.close();
      const lines = result.data.blocks?.flatMap((block) => block.paragraphs).flatMap((p) => p.lines) ?? [];
      pages.push({
        text: result.data.text.trim(),
        boxes: lines.filter((line) => line.text.trim()).map((line) => ({
          text: line.text.trim(),
          x: Math.max(0, line.bbox.x0 / imageWidth),
          y: Math.max(0, line.bbox.y0 / imageHeight),
          width: Math.max(0, (line.bbox.x1 - line.bbox.x0) / imageWidth),
          height: Math.max(0, (line.bbox.y1 - line.bbox.y0) / imageHeight),
          confidence: line.confidence,
        })),
      });
      options.onProgress?.(index + 1, files.length);
    }
    return pages;
  } finally {
    if (ownsWorker) await worker.terminate();
  }
}

export function browserOcrSupports(language: string): boolean {
  return Boolean(language.trim()) && Boolean(browserOcrModel(language));
}
