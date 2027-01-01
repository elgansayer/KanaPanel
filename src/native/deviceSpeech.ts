import { TextToSpeech } from '@capacitor-community/text-to-speech';
import { cleanLanguage, speechLocale } from '../utils/languages';
import { menuLanguageName } from '../i18n/languageNames';
import { t } from '../i18n/messages';

/** Chooses the installed voice of the closest locale, if the speech engine exposes one. */
async function localVoice(language: string): Promise<number> {
  const { voices } = await TextToSpeech.getSupportedVoices();
  const matches = (voice: SpeechSynthesisVoice) => voice.localService && cleanLanguage(voice.lang) === language;
  const locale = speechLocale(language).toLowerCase();
  const exact = voices.findIndex((voice) => matches(voice) && voice.lang.toLowerCase() === locale);
  return exact >= 0 ? exact : voices.findIndex(matches);
}

export async function hasNativeOfflineVoice(language: string): Promise<boolean> {
  return (await localVoice(language).catch(() => -1)) >= 0;
}

/** Speaks with the phone's own voice for a language. Web views have no `speechSynthesis`. */
export async function speakOnDevice(text: string, rate: number, language: string): Promise<void> {
  const lang = speechLocale(language);
  const voice = await localVoice(language).catch(() => -1);
  const { supported } = await TextToSpeech.isLanguageSupported({ lang });
  if (voice < 0 && (!supported || navigator.onLine === false)) {
    throw new Error(
      t('This phone has no voice for this language: {language}. Add one in the system text-to-speech settings.', {
        language: menuLanguageName(language),
      })
    );
  }
  await TextToSpeech.speak({ text, lang, rate, ...(voice >= 0 && { voice }) });
}

export function stopDeviceSpeech(): void {
  void TextToSpeech.stop().catch(() => {});
}
