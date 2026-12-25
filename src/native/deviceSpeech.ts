import { TextToSpeech } from '@capacitor-community/text-to-speech';

/** Speaks with the phone's own Japanese voice. Web views have no `speechSynthesis`. */
export async function speakOnDevice(text: string, rate: number): Promise<void> {
  const { supported } = await TextToSpeech.isLanguageSupported({ lang: 'ja-JP' });
  if (!supported) {
    throw new Error('This phone has no Japanese voice. Add one in the system text-to-speech settings.');
  }
  await TextToSpeech.speak({ text, lang: 'ja-JP', rate });
}

export function stopDeviceSpeech(): void {
  void TextToSpeech.stop().catch(() => {});
}
