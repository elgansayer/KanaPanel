import { cleanLanguage, speechLocale } from './languages';

/** Finds an installed voice that can read the requested language and script. */
export function findInstalledVoice<T extends Pick<SpeechSynthesisVoice, 'lang' | 'localService'>>(
  voices: readonly T[],
  language: string,
  preferred?: (voice: T) => boolean,
): T | undefined {
  const code = cleanLanguage(language);
  if (!code) return undefined;
  const local = voices.filter((voice) => voice.localService && cleanLanguage(voice.lang) === code);
  const locale = speechLocale(language).toLowerCase();
  return (preferred && local.find(preferred)) ?? local.find((voice) => voice.lang.toLowerCase() === locale) ?? local[0];
}
