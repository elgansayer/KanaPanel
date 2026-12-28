import { TextToSpeech } from '@capacitor-community/text-to-speech';
import { speechLocale } from '../utils/languages';
import { menuLanguageName } from '../i18n/languageNames';
import { t } from '../i18n/messages';

/** Speaks with the phone's own voice for a language. Web views have no `speechSynthesis`. */
export async function speakOnDevice(text: string, rate: number, language: string): Promise<void> {
  const lang = speechLocale(language);
  const { supported } = await TextToSpeech.isLanguageSupported({ lang });
  if (!supported) {
    throw new Error(
      t('This phone has no voice for this language: {language}. Add one in the system text-to-speech settings.', {
        language: menuLanguageName(language),
      })
    );
  }
  await TextToSpeech.speak({ text, lang, rate });
}

export function stopDeviceSpeech(): void {
  void TextToSpeech.stop().catch(() => {});
}
