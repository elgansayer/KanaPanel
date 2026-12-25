/** What every AI translator is asked, on the server and in the reader's own browser. */
export interface TranslationRequest {
  /** One word in kana, or a whole sentence. */
  text: string;
  kind: 'word' | 'sentence';
  /** The word with its kanji, if known. Simple translators often do not know a word in kana. */
  written?: string;
  sentenceKana?: string;
  sentenceJp?: string;
  sentenceTranslation?: string;
}

export const WORD_INSTRUCTION =
  'You are a concise Japanese-to-English manga dictionary. Given a single Japanese word in kana and its surrounding sentence, return ONLY its accurate contextual English meaning (short dictionary gloss, e.g. "suddenly; all of a sudden" or "older brother") and its standard kanji form in that sentence (or empty string if usually kana-only). Never add instructions or explanations.';

export const SENTENCE_INSTRUCTION =
  'You translate Japanese manga dialogue into natural English. Return ONLY the English translation of the given line in "translation" and an empty string in "kanji". Never add notes or explanations.';

export const TRANSLATION_SCHEMA = {
  type: 'object',
  properties: {
    translation: {
      type: 'string',
      description:
        'Concise, natural English translation. For a single word, its meaning as used in the sentence (e.g. "suddenly; all of a sudden"), max 10 words, no extra commentary.',
    },
    kanji: {
      type: 'string',
      description:
        'Standard Japanese kanji/surface form matching the word in context (e.g. "突如"), or empty string if normally written only in kana.',
    },
  },
  required: ['translation', 'kanji'],
  additionalProperties: false,
};

/** For services that promise JSON but do not take a schema. */
export const JSON_INSTRUCTION = 'Answer only with JSON in this form: {"translation": "...", "kanji": "..."}';

export function buildTranslationPrompt(req: TranslationRequest): { instruction: string; input: string } {
  if (req.kind === 'sentence') {
    return { instruction: SENTENCE_INSTRUCTION, input: req.sentenceJp || req.text };
  }
  return {
    instruction: WORD_INSTRUCTION,
    input: [
      `Target word (kana): ${req.text}`,
      req.sentenceJp ? `Original sentence (Japanese): ${req.sentenceJp}` : '',
      req.sentenceKana ? `Sentence (spaced kana): ${req.sentenceKana}` : '',
      req.sentenceTranslation ? `Sentence English meaning: ${req.sentenceTranslation}` : '',
    ]
      .filter(Boolean)
      .join('\n'),
  };
}

/** Reads the JSON a model answered with. Small local models may add thinking or a code fence around it. */
export function parseTranslationReply(raw: string, kind: 'word' | 'sentence'): { translation: string; kanji: string } {
  const withoutThinking = raw.replace(/<think>[\s\S]*?<\/think>/g, '');
  const json = withoutThinking.slice(withoutThinking.indexOf('{'), withoutThinking.lastIndexOf('}') + 1);
  const parsed = JSON.parse(json) as { translation?: unknown; kanji?: unknown };
  const translation =
    typeof parsed.translation === 'string'
      ? parsed.translation.trim().replace(/^\[(.*)\]$/s, '$1').slice(0, kind === 'word' ? 160 : 1000)
      : '';
  if (!translation) throw new Error('Empty translation returned.');
  // Models also name a word's kanji for a sentence, where it would replace the whole line
  const kanji = kind === 'word' && typeof parsed.kanji === 'string' ? parsed.kanji.trim().slice(0, 80) : '';
  return { translation, kanji };
}
