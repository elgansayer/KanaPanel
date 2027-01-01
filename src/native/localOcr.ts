import { Capacitor, registerPlugin } from '@capacitor/core';

export interface LocalOcrBox {
  text: string;
  /** Normalized coordinates, measured from the top-left corner. */
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface LocalOcrPage {
  text: string;
  boxes: LocalOcrBox[];
}

interface LocalOcrPlugin {
  recognize(options: { image: string; language: string }): Promise<LocalOcrPage>;
}

const NativeLocalOcr = registerPlugin<LocalOcrPlugin>('LocalOcr');

export function supportsNativeLocalOcr(language = ''): boolean {
  if (!Capacitor.isNativePlatform()) return false;
  const platform = Capacitor.getPlatform();
  if (platform !== 'ios' && platform !== 'android') return false;
  const code = language.toLowerCase().split('-')[0];
  if (!code) return false;
  const ios = new Set(['ar', 'bn', 'de', 'en', 'es', 'fr', 'hi', 'it', 'ja', 'ko', 'pt', 'ru', 'th', 'vi', 'zh']);
  if (platform === 'ios') return ios.has(code);
  const latin = new Set(['af', 'ca', 'cs', 'da', 'de', 'en', 'es', 'et', 'fi', 'fr', 'hr', 'hu', 'id', 'is', 'it', 'lt', 'lv', 'ms', 'nl', 'no', 'pl', 'pt', 'ro', 'sk', 'sl', 'sq', 'sv', 'sw', 'tl', 'tr', 'vi']);
  return latin.has(code) || ['ja', 'ko', 'zh', 'hi', 'mr', 'ne'].includes(code);
}

export async function recognizeNativeLocalPage(file: File, language: string): Promise<LocalOcrPage> {
  if (!supportsNativeLocalOcr(language)) throw new Error('Native OCR is unavailable for this language on this device.');
  const image = await readDataUrl(file);
  return NativeLocalOcr.recognize({ image, language });
}

export async function recognizeNativeLocalPages(
  files: File[],
  language: string,
  options: { signal?: AbortSignal } = {},
): Promise<LocalOcrPage[]> {
  const pages: LocalOcrPage[] = [];
  for (const file of files) {
    if (options.signal?.aborted) throw new DOMException('OCR was cancelled.', 'AbortError');
    pages.push(await recognizeNativeLocalPage(file, language));
  }
  return pages;
}

function readDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error ?? new Error('Could not read the comic page.'));
    reader.onload = () => typeof reader.result === 'string'
      ? resolve(reader.result)
      : reject(new Error('Could not read the comic page.'));
    reader.readAsDataURL(file);
  });
}
