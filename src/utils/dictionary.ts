import type { CachedWordTranslation } from './cacheKeys';
import { cleanLanguage, ENGLISH, JAPANESE } from './languages';

// Chinese scripts share a headword index, which includes attested alternative forms.
export const DICTIONARY_LANGUAGES = [
  'en', 'ja', 'zh', 'ko', 'th', 'ar', 'es', 'fr', 'de', 'it', 'pt',
  'cs', 'el', 'id', 'nl', 'pl', 'ru', 'tr', 'vi',
] as const;
export type DictionaryLanguage = (typeof DICTIONARY_LANGUAGES)[number];

// Kaikki editions with glosses in these reader languages.
export const DICTIONARY_TARGETS = [
  'en', 'cs', 'de', 'el', 'es', 'fr', 'id', 'it', 'ja', 'ko', 'nl', 'pl', 'pt', 'ru', 'th', 'tr', 'vi',
] as const;
export type DictionaryTarget = (typeof DICTIONARY_TARGETS)[number];
export const DICTIONARY_SHARDS = 64;
export const MAX_DICTIONARY_BYTES = 64 * 1024 * 1024;
export const WIKTIONARY_LICENSE = 'https://creativecommons.org/licenses/by-sa/4.0/';
export const DICTIONARY_GLOSS_SEPARATOR = ' · ';

export interface DictionaryEntry {
  /** The Wiktionary page/lemma that supplied the gloss. */
  word: string;
  glosses: string[];
  reading?: string;
}

export type DictionaryIndex = Record<string, DictionaryEntry[]>;
export interface DictionaryPair {
  source: DictionaryLanguage;
  target: DictionaryTarget;
}

export interface DictionaryPack extends DictionaryPair {
  version: 1 | 2;
  /** The date of the Wiktionary dump, for attribution and reproducible updates. */
  snapshot: string;
  /** Included in files distributed outside the reader. V1 packs made before this field still open. */
  attribution?: { contributor: string; sourceUrl: string; licenseUrl: string; changes: string };
  shards: DictionaryIndex[];
}

export function dictionaryLanguage(source: unknown): DictionaryLanguage | null {
  const canonical = cleanLanguage(source);
  const language = canonical?.startsWith('zh-') ? 'zh' : canonical;
  return DICTIONARY_LANGUAGES.find((supported) => supported === language) ?? null;
}

export function dictionaryTarget(target: unknown): DictionaryTarget | null {
  const canonical = cleanLanguage(target);
  return DICTIONARY_TARGETS.find((supported) => supported === canonical) ?? null;
}

export function canUseDictionary(source: string, target: string): boolean {
  return dictionaryLanguage(source) !== null && dictionaryTarget(target) !== null;
}

// Keep the original English pack directories and IndexedDB keys readable.
export function dictionaryPackKey(source: DictionaryLanguage, target: DictionaryTarget): string {
  return target === ENGLISH ? source : `localized/${target}/${source}`;
}

export function normalizeDictionaryWord(raw: string): string {
  const word = raw
    .normalize('NFKC')
    .replace(/[’ʼ]/g, "'")
    .replace(/^[^\p{L}\p{M}\p{N}]+|[^\p{L}\p{M}\p{N}]+$/gu, '')
    .replace(/\s+/g, ' ')
    .toLowerCase();
  return word.length <= 80 && /\p{L}/u.test(word) ? word : '';
}

export function looseDictionaryWord(word: string, source: DictionaryLanguage): string {
  if (source === 'ar') {
    return word.replace(/[\u0610-\u061a\u0640\u064b-\u065f\u0670\u06d6-\u06ed]/gu, '');
  }
  if (source === JAPANESE) {
    return word.replace(/[ァ-ヶ]/gu, (kana) => String.fromCharCode(kana.charCodeAt(0) - 0x60));
  }
  return word;
}

export function dictionaryKeys(text: string, written: string, source: DictionaryLanguage): string[] {
  const printed = normalizeDictionaryWord(written);
  const shown = normalizeDictionaryWord(text);
  // When we know the kanji, the kana could identify an unrelated homophone.
  const options = source === JAPANESE && /\p{Script=Han}/u.test(printed) ? [printed] : [printed, shown];
  return [...new Set(options.flatMap((word) => [word, looseDictionaryWord(word, source)]).filter(Boolean))];
}

export function dictionaryShard(word: string): number {
  let hash = 0;
  for (let i = 0; i < word.length; i += 1) hash = Math.imul(31, hash) + word.charCodeAt(i);
  return (hash >>> 0) % DICTIONARY_SHARDS;
}

export function dictionaryEntries(shard: DictionaryIndex, key: string): DictionaryEntry[] | undefined {
  if (!shard || typeof shard !== 'object' || !Object.hasOwn(shard, key)) return undefined;
  const entries = shard[key];
  if (!Array.isArray(entries)) return undefined;
  return entries.filter((entry) =>
    entry && typeof entry.word === 'string' && entry.word.length <= 80 && normalizeDictionaryWord(entry.word) &&
    Array.isArray(entry.glosses) && entry.glosses.length <= 3 &&
    entry.glosses.every((gloss) => typeof gloss === 'string' && gloss.length <= 160) &&
    (entry.reading === undefined || (typeof entry.reading === 'string' && entry.reading.length <= 80)),
  ).slice(0, 3);
}

export interface DictionaryAttribution {
  snapshot: string;
  edition?: DictionaryTarget;
  words: string[];
}

export function cleanDictionaryAttribution(raw: unknown): DictionaryAttribution | undefined {
  if (!raw || typeof raw !== 'object') return;
  const { words, snapshot, edition } = raw as Partial<DictionaryAttribution>;
  if (edition !== undefined && !DICTIONARY_TARGETS.includes(edition)) return;
  if (typeof snapshot !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(snapshot) || !Array.isArray(words)) return;
  const validWords = words.filter((word) => typeof word === 'string' && word.length <= 80 && normalizeDictionaryWord(word)).slice(0, 3);
  if (validWords.length) return { words: validWords, snapshot, ...(edition && { edition }) };
}

export function dictionaryReply(
  entries: readonly DictionaryEntry[],
  snapshot: string,
  target: DictionaryTarget = ENGLISH,
): CachedWordTranslation | null {
  const words = new Set<string>();
  const glosses = new Set<string>();
  // Show one sense from each possible lemma before filling in additional senses.
  for (let index = 0; index < 3 && glosses.size < 3; index += 1) {
    for (const entry of entries) {
      if (glosses.size === 3) break;
      const gloss = entry.glosses[index];
      if (gloss && !glosses.has(gloss)) {
        glosses.add(gloss);
        words.add(entry.word);
      }
    }
  }
  if (!glosses.size) return null;
  const dictionary = cleanDictionaryAttribution({
    words: [...words], snapshot, ...(target !== ENGLISH && { edition: target }),
  });
  if (!dictionary) return null;
  const reading = entries.find((entry) => entry.reading)?.reading;
  return { translation: [...glosses].join(DICTIONARY_GLOSS_SEPARATOR), kanji: '', ...(reading && { reading }), dictionary };
}

export function isDictionaryPack(
  raw: unknown,
  source: DictionaryLanguage,
  target: DictionaryTarget = ENGLISH,
): raw is DictionaryPack {
  if (!raw || typeof raw !== 'object') return false;
  const pack = raw as Partial<DictionaryPack>;
  return pack.version === (target === ENGLISH ? 1 : 2) && pack.source === source && pack.target === target &&
    typeof pack.snapshot === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(pack.snapshot) &&
    Array.isArray(pack.shards) && pack.shards.length === DICTIONARY_SHARDS &&
    pack.shards.every((shard) => shard && typeof shard === 'object' && !Array.isArray(shard));
}

export const wiktionaryEntryUrl = (word: string, edition: DictionaryTarget = ENGLISH) =>
  `https://${dictionaryTarget(edition) ?? ENGLISH}.wiktionary.org/wiki/${encodeURIComponent(word)}`;
