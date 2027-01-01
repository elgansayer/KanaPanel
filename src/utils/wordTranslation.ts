import { ENGLISH, isReadersLanguage, JAPANESE, languageName, usesLatinLetters } from './languages';

/** What every AI translator is asked, on the server and in the reader's own browser. */
export interface TranslationRequest {
  /** One word as it is shown (Japanese in kana), or a whole sentence. */
  text: string;
  kind: 'word' | 'sentence';
  /** Language of the text, as in `languages.ts`. */
  source: string;
  /** Language of the reader. */
  target: string;
  /** The word with its kanji, if known. Simple translators often do not know a word in kana. */
  written?: string;
  /** Explicit request to explain this use of the word, bypassing generic dictionary entries. */
  contextual?: boolean;
  sentenceKana?: string;
  sentenceJp?: string;
  sentenceTranslation?: string;
}

export interface TranslationReply {
  translation: string;
  /** How a Japanese word is written. Empty for other languages. */
  kanji: string;
  /** How a word of another language is said, in Latin letters. */
  reading?: string;
}

/** The shared word cache can only store answers that do not depend on where the word appeared. */
export function isContextFreeWord(req: TranslationRequest): boolean {
  const written = req.written?.trim();
  return req.kind === 'word' && !req.contextual && (!written || written === req.text.trim()) &&
    !req.sentenceJp?.trim() && !req.sentenceTranslation?.trim() &&
    (req.source !== JAPANESE || !req.sentenceKana?.trim());
}

function wordInstruction(source: string, target: string): string {
  if (source === JAPANESE) {
    const example = target === ENGLISH ? ' (short dictionary gloss, e.g. "suddenly; all of a sudden" or "older brother")' : ' (short dictionary gloss)';
    return `You are a concise Japanese-to-${languageName(target)} manga dictionary. Given a single Japanese word in kana and its surrounding sentence, return ONLY its accurate contextual ${languageName(target)} meaning${example} and its standard kanji form in that sentence (or empty string if usually kana-only). Never add instructions or explanations.`;
  }
  const reading = usesLatinLetters(source)
    ? 'an empty string in "reading"'
    : 'its pronunciation in Latin letters in "reading"';
  if (isReadersLanguage(source, target)) {
    return `You are a concise ${languageName(source)} dictionary. Given a single ${languageName(source)} word from a comic and its surrounding sentence, return ONLY what it means there, in other simple ${languageName(target)} words, in "translation", and ${reading}. Never add instructions or notes.`;
  }
  return `You are a concise ${languageName(source)}-to-${languageName(target)} comic dictionary. Given a single ${languageName(source)} word and its surrounding sentence, return ONLY its accurate contextual ${languageName(target)} meaning (short dictionary gloss) in "translation" and ${reading}. Never add instructions or explanations.`;
}

/** The field for how a word is written or said. */
const extraField = (source: string) => (source === JAPANESE ? 'kanji' : 'reading');

function sentenceInstruction(source: string, target: string): string {
  const comic = source === JAPANESE ? 'manga' : 'comic';
  return `You translate ${languageName(source)} ${comic} dialogue into natural ${languageName(target)}. Return ONLY the ${languageName(target)} translation of the given line in "translation" and an empty string in "${extraField(source)}". Never add notes or explanations.`;
}

export function translationSchema(source: string, target: string) {
  return {
    type: 'object',
    properties: {
      translation: {
        type: 'string',
        description: `Concise, natural ${languageName(target)} translation. For a single word, its meaning as used in the sentence${target === ENGLISH ? ' (e.g. "suddenly; all of a sudden")' : ''}, max 10 words, no extra commentary.`,
      },
      [extraField(source)]: {
        type: 'string',
        description:
          source === JAPANESE
            ? 'Standard Japanese kanji/surface form matching the word in context (e.g. "突如"), or empty string if normally written only in kana.'
            : 'Pronunciation of the word in Latin letters, or empty string if it is written in Latin letters.',
      },
    },
    required: ['translation', extraField(source)],
    additionalProperties: false,
  };
}

/** For services that promise JSON but do not take a schema. */
export const jsonInstruction = (source: string): string =>
  `Answer only with JSON in this form: {"translation": "...", "${extraField(source)}": "..."}`;

export function buildTranslationPrompt(req: TranslationRequest): { instruction: string; input: string } {
  const { source, target } = req;
  if (req.kind === 'sentence') {
    return { instruction: sentenceInstruction(source, target), input: req.sentenceJp || req.text };
  }
  return {
    instruction: wordInstruction(source, target),
    input: [
      source === JAPANESE ? `Target word (kana): ${req.text}` : `Target word: ${req.text}`,
      req.written && req.written !== req.text ? `Printed target word: ${req.written}` : '',
      req.sentenceJp ? `Original sentence (${languageName(source)}): ${req.sentenceJp}` : '',
      req.sentenceKana && source === JAPANESE ? `Sentence (spaced kana): ${req.sentenceKana}` : '',
      req.sentenceTranslation ? `Sentence ${languageName(target)} meaning: ${req.sentenceTranslation}` : '',
    ]
      .filter(Boolean)
      .join('\n'),
  };
}

/** Finds the JSON in an answer. Small local models may add thinking or a code fence around it. */
function readJson(raw: string): Record<string, unknown> {
  const withoutThinking = raw.replace(/<think>[\s\S]*?<\/think>/g, '');
  return JSON.parse(withoutThinking.slice(withoutThinking.indexOf('{'), withoutThinking.lastIndexOf('}') + 1));
}

const MAX_LINE = 1000;
/** How many lines are translated in one question. More make the AI lose some. */
export const MAX_LINES_TOGETHER = 40;

export function parseTranslationReply(raw: string, kind: 'word' | 'sentence'): TranslationReply {
  const parsed = readJson(raw);
  const translation =
    typeof parsed.translation === 'string'
      ? parsed.translation.trim().replace(/^\[(.*)\]$/s, '$1').slice(0, kind === 'word' ? 160 : MAX_LINE)
      : '';
  if (!translation) throw new Error('Empty translation returned.');
  // Models also name a word's kanji for a sentence, where it would replace the whole line
  const ofWord = (value: unknown) => (kind === 'word' && typeof value === 'string' ? value.trim().slice(0, 80) : '');
  const reading = ofWord(parsed.reading);
  return { translation, kanji: ofWord(parsed.kanji), ...(reading && { reading }) };
}

/** Asks for the lines of a comic together: the AI sees the conversation, and one question costs less than many. */
export function buildLinesPrompt(lines: readonly string[], source: string, target: string) {
  return {
    instruction:
      `You translate ${languageName(source)} comic dialogue into natural, concise ${languageName(target)}. ` +
      'You get a JSON array with lines that follow each other in the comic. ' +
      'Return the translation of every line in "translations", in the same order and with the same number of entries. Never join, split, skip or explain lines.',
    input: JSON.stringify(lines),
    schema: {
      type: 'object',
      properties: {
        translations: {
          type: 'array',
          description: `The ${lines.length} ${languageName(target)} translations, one for each line.`,
          items: { type: 'string' },
        },
      },
      required: ['translations'],
    },
  };
}

/** Throws when lines are missing, because a translation must never end up under another line. */
export function parseLinesReply(raw: string, count: number): string[] {
  const { translations } = readJson(raw);
  if (!Array.isArray(translations) || translations.length !== count || !translations.every((t) => typeof t === 'string' && t.trim())) {
    throw new Error('The translation does not have the same lines.');
  }
  return translations.map((t: string) => t.trim().slice(0, MAX_LINE));
}
