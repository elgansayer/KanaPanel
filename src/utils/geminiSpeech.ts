import { JAPANESE, languageName, speechLocale } from './languages';

/**
 * Languages that Google lists for its quick voice model. The larger one speaks the others too, among
 * them Thai: the quick one says some Thai words wrong.
 * https://aistudio.google.com/docs/speech-generation
 */
const QUICK_VOICE_LANGUAGES = new Set(
  (
    'af am ar az be bg bn bs ca ceb cs da de el en es et eu fa fil fr gl gu ha he hi hr ht hu hy id is it ja jv ka ' +
    'kk km kn ko ky lo lv mk ml mn mr ms mt ne nl no or pa pl ps pt ro ru rw si sk sr ta te tr uz vi yue zh-Hans zh-Hant'
  ).split(' ')
);

/** What Google is asked for a voice, with KanaPanel's key on the server or the reader's own in the browser. */
export function geminiSpeechRequest(text: string, voice: string, kind: 'word' | 'sentence', language: string) {
  const name = languageName(language);
  const comic = language === JAPANESE ? 'manga' : 'comic';
  return {
    model: QUICK_VOICE_LANGUAGES.has(language) ? 'gemini-3.8-flash-lite-tts' : 'gemini-3.8-flash-tts',
    input: [
      {
        type: 'text' as const,
        text,
        annotations: [
          {
            type: 'speech_metadata' as const,
            style:
              kind === 'word'
                ? `Clear, articulate native ${name} dictionary pronunciation at a steady pace`
                : `Natural, expressive native ${name} ${comic} dialogue reading with clear diction`,
          },
        ],
      },
    ],
    response_format: { type: 'audio' as const },
    generation_config: { speech_config: [{ language: speechLocale(language), voice }] },
    store: false,
  };
}
