import { TextToSpeech } from '@capacitor-community/text-to-speech';
import { languageName, speechLocale } from '../utils/languages';

/** Speaks with the phone's own voice for a language. Web views have no `speechSynthesis`. */
export async function speakOnDevice(text: string, rate: number, language: string): Promise<void> {
  const lang = speechLocale(language);
  const { supported } = await TextToSpeech.isLanguageSupported({ lang });
  if (!supported) {
    throw new Error(`This phone has no ${languageName(language)} voice. Add one in the system text-to-speech settings.`);
  }
  await TextToSpeech.speak({ text, lang, rate });
}

export function stopDeviceSpeech(): void {
  void TextToSpeech.stop().catch(() => {});
}
