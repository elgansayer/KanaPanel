import { Capacitor, registerPlugin } from '@capacitor/core';
import type { LocalOcrPage } from '../utils/localOcrTypes';

interface LocalOcrPlugin {
  recognize(options: { image: string; language: string }): Promise<LocalOcrPage>;
}

const NativeLocalOcr = registerPlugin<LocalOcrPlugin>('LocalOcr');

export function supportsNativeLocalOcr(language = ''): boolean {
  if (!Capacitor.isNativePlatform()) return false;
  if (Capacitor.getPlatform() !== 'android') return false;
  const code = language.toLowerCase().split('-')[0];
  if (!code) return false;
  const latin = new Set(['af', 'ca', 'cs', 'da', 'de', 'en', 'es', 'et', 'fi', 'fr', 'hr', 'hu', 'id', 'is', 'it', 'lt', 'lv', 'ms', 'nl', 'no', 'pl', 'pt', 'ro', 'sk', 'sl', 'sq', 'sv', 'sw', 'tl', 'tr', 'vi']);
  return latin.has(code) || ['ja', 'ko', 'zh', 'hi', 'mr', 'ne'].includes(code);
}

export async function recognizeNativeLocalPage(file: File, language: string): Promise<LocalOcrPage> {
  if (!supportsNativeLocalOcr(language)) throw new Error('Native OCR is unavailable for this language on this device.');
  const image = await readDataUrl(file);
  return NativeLocalOcr.recognize({ image, language });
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
