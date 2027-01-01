import type { WordColour, WordToken, WordType, WordTypeColours } from '../types/reader';
import { msg } from '../i18n/messages';

export const WORD_TYPES = {
  noun: { label: msg('Noun'), colour: 'blue' },
  verb: { label: msg('Verb'), colour: 'pink' },
  adjective: { label: msg('Adjective'), colour: 'green' },
  adverb: { label: msg('Adverb'), colour: 'orange' },
  particle: { label: msg('Particle'), colour: 'purple' },
  pronoun: { label: msg('Pronoun'), colour: 'teal' },
  determiner: { label: msg('Determiner'), colour: 'red' },
  adposition: { label: msg('Preposition or postposition'), colour: 'yellow' },
  conjunction: { label: msg('Conjunction'), colour: 'brown' },
  numeral: { label: msg('Numeral'), colour: 'indigo' },
  interjection: { label: msg('Interjection'), colour: 'grey' },
} satisfies Record<WordType, { label: string; colour: WordColour }>;

export const WORD_TYPE_IDS = Object.keys(WORD_TYPES) as WordType[];

export const WORD_COLOURS: Record<WordColour, string> = {
  blue: msg('Blue'),
  pink: msg('Pink'),
  green: msg('Green'),
  orange: msg('Orange'),
  purple: msg('Purple'),
  red: msg('Red'),
  teal: msg('Teal'),
  yellow: msg('Yellow'),
  brown: msg('Brown'),
  indigo: msg('Indigo'),
  grey: msg('Grey'),
  none: msg('No colour'),
};

const LEGACY_TYPES = new Map<string, WordType>([
  ['n', 'noun'], ['propn', 'noun'], ['proper noun', 'noun'], ['名詞', 'noun'],
  ['v', 'verb'], ['aux', 'verb'], ['auxiliary verb', 'verb'], ['動詞', 'verb'], ['助動詞', 'verb'],
  ['adj', 'adjective'], ['形容詞', 'adjective'], ['形容動詞', 'adjective'],
  ['adv', 'adverb'], ['副詞', 'adverb'],
  ['part', 'particle'], ['助詞', 'particle'],
  ['pron', 'pronoun'], ['代名詞', 'pronoun'],
  ['det', 'determiner'], ['article', 'determiner'], ['連体詞', 'determiner'],
  ['adp', 'adposition'], ['preposition', 'adposition'], ['postposition', 'adposition'],
  ['cconj', 'conjunction'], ['sconj', 'conjunction'], ['接続詞', 'conjunction'],
  ['num', 'numeral'],
  ['intj', 'interjection'], ['感動詞', 'interjection'],
]);

export const isWordType = (value: unknown): value is WordType =>
  typeof value === 'string' && Object.hasOwn(WORD_TYPES, value);

export const isWordColour = (value: unknown): value is WordColour =>
  typeof value === 'string' && Object.hasOwn(WORD_COLOURS, value);

export function wordTypeOf(word: Pick<WordToken, 'wordType' | 'partOfSpeech'>): WordType | undefined {
  if (isWordType(word.wordType)) return word.wordType;
  const tag = typeof word.partOfSpeech === 'string' ? word.partOfSpeech.normalize('NFKC').trim().toLowerCase() : '';
  return isWordType(tag) ? tag : LEGACY_TYPES.get(tag);
}

export function wordTypeColour(type: WordType, choices: WordTypeColours): string {
  const colour = choices[type] ?? WORD_TYPES[type].colour;
  return colour === 'none' ? 'var(--reader-text)' : `var(--reader-word-${colour})`;
}

export function sanitizeWordTypeColours(raw: unknown): WordTypeColours {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return {};
  return Object.fromEntries(Object.entries(raw).filter(([type, colour]) => isWordType(type) && isWordColour(colour)));
}
