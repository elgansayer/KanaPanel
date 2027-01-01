import { TextToSpeech } from '@capacitor-community/text-to-speech';
import { menuLanguageName } from '../i18n/languageNames';
import { t } from '../i18n/messages';
import { findInstalledVoice } from '../utils/speechVoices';

let speechTurn = 0;

/** Chooses the installed voice of the closest locale, if the speech engine exposes one. */
async function localVoice(language: string): Promise<{ voice: number; lang: string } | null> {
  const { voices } = await TextToSpeech.getSupportedVoices();
  const installed = findInstalledVoice(voices, language);
  return installed ? { voice: voices.indexOf(installed), lang: installed.lang } : null;
}

export async function hasNativeOfflineVoice(language: string): Promise<boolean> {
  return (await localVoice(language).catch(() => null)) !== null;
}

/** Speaks with the phone's own voice for a language. Web views have no `speechSynthesis`. */
export async function speakOnDevice(text: string, rate: number, language: string): Promise<void> {
  const turn = ++speechTurn;
  const installed = await localVoice(language).catch(() => null);
  if (turn !== speechTurn) return;
  if (!installed) {
    throw new Error(
      t('This phone has no voice for this language: {language}. Add one in the system text-to-speech settings.', {
        language: menuLanguageName(language),
      })
    );
  }
  await TextToSpeech.speak({ text, rate, ...installed });
}

export function stopDeviceSpeech(): void {
  speechTurn += 1;
  void TextToSpeech.stop().catch(() => {});
}
