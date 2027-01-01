import type { ChapterData, LanguageIslandItem } from '../types/reader';
import { normalizeDictionaryWord, type DictionaryAttribution } from './dictionary';
import { lineLanguage, lineWords } from './comicLine';
import { ENGLISH, JAPANESE } from './languages';

export interface CachedWordTranslation {
  translation: string;
  kanji: string;
  /** How a word that is not Japanese is said, in Latin letters. */
  reading?: string;
  updatedAt?: number;
  /** Made by Google's offline translator, whose terms ask that readers are told so. */
  googleTranslate?: boolean;
  dictionary?: DictionaryAttribution;
}

const EDGE_PUNCT_RE = /^[。、！？…・,.!?\-ー「」『』（）()[\]【】"'`~\s]+|[。、！？…・,.!?\-ー「」『』（）()[\]【】"'`~\s]+$/g;
const INNER_SPACE_RE = /[\s\u3000]+/g;

function toHiragana(input: string): string {
  let out = '';
  for (let i = 0; i < input.length; i++) {
    const code = input.charCodeAt(i);
    if (code >= 0x30a1 && code <= 0x30f6) {
      out += String.fromCharCode(code - 0x60);
    } else {
      out += input[i];
    }
  }
  return out;
}

/**
 * Normalizes a Japanese word (kana or kanji) into a canonical cache key
 * independent of surrounding sentence context so identical words appearing
 * anywhere in any chapter or manga never trigger duplicate translations.
 */
export function normalizeWordCacheKey(word: string): string {
  if (!word) return '';
  const cleaned = word
    .normalize('NFKC')
    .replace(EDGE_PUNCT_RE, '')
    .replace(INNER_SPACE_RE, '')
    .trim();
  if (!cleaned) return '';
  return toHiragana(cleaned).toLowerCase();
}

/** Translations between other languages than Japanese to English, which came first and has no mark. */
const pairPrefix = (source: string, target: string): string =>
  source === JAPANESE && target === ENGLISH ? '' : `${source}>${target}|`;

/** Where the translation of a word is kept, for each pair of languages. Empty for text without a word. */
export function wordCacheKey(word: string, source: string, target: string): string {
  const key = normalizeWordCacheKey(word);
  return key && pairPrefix(source, target) + key;
}

/** Saved dictionary definitions match the printed spelling and the exact language pair. */
export function savedDictionaryWordKey(word: string, source: string, target: string): string {
  const printed = normalizeDictionaryWord(word);
  return printed && JSON.stringify([source, target, printed]);
}

/** Where the translation of a whole line is kept. Punctuation stays, because it changes a sentence. */
export const lineCacheKey = (line: string, source: string, target: string): string =>
  `${pairPrefix(source, target)}=${line.normalize('NFKC').replace(/\s+/g, ' ').trim()}`;

/**
 * Normalizes text for TTS audio cache lookup so trailing whitespace,
 * repeated spaces, or full-width/half-width space differences share one cached clip.
 */
export function normalizeTtsCacheKey(
  voice: string,
  kind: 'word' | 'sentence',
  text: string,
  language: string
): string {
  const cleanText = text
    .normalize('NFKC')
    .replace(/[\s\u3000]+/g, ' ')
    .trim()
    .slice(0, 600);
  return `${language === JAPANESE ? '' : `${language}:`}${voice.trim()}|${kind}|${cleanText}`;
}

/**
 * Builds a canonical chapter cache key from series slug + chapter ID.
 */
export function buildChapterCacheKey(seriesSlug: string, chapterId: string): string {
  return `${seriesSlug.trim().toLowerCase()}::${chapterId.trim()}`;
}

/**
 * Generic bounded LRU Map setter: refreshes key recency and evicts oldest entry when full.
 */
export function setLruMapEntry<K, V>(
  map: Map<K, V>,
  key: K,
  value: V,
  maxSize: number,
  onEvict?: (evictedKey: K, evictedValue: V) => void
): void {
  if (map.has(key)) {
    map.delete(key);
  } else if (map.size >= maxSize) {
    const oldestKey = map.keys().next().value;
    if (oldestKey !== undefined) {
      const oldestValue = map.get(oldestKey);
      map.delete(oldestKey);
      if (oldestValue !== undefined && onEvict) {
        onEvict(oldestKey, oldestValue);
      }
    }
  }
  map.set(key, value);
}

/**
 * Reads from an LRU Map while bumping the accessed key to most-recently-used.
 */
export function getLruMapEntry<K, V>(map: Map<K, V>, key: K): V | undefined {
  const value = map.get(key);
  if (value === undefined) return undefined;
  map.delete(key);
  map.set(key, value);
  return value;
}

/**
 * Coalesces concurrent async operations sharing the same key into a single in-flight promise.
 * Cleans up on both resolution and rejection so subsequent retries always execute freshly.
 */
export function coalesceInFlight<T>(
  inFlightMap: Map<string, Promise<T>>,
  key: string,
  factory: () => Promise<T>
): Promise<T> {
  const existing = inFlightMap.get(key);
  if (existing) {
    return existing;
  }
  const promise = Promise.resolve()
    .then(factory)
    .finally(() => {
      if (inFlightMap.get(key) === promise) {
        inFlightMap.delete(key);
      }
    });
  inFlightMap.set(key, promise);
  return promise;
}

/**
 * Extracts already-known word translations embedded in a chapter's dialogue tokens
 * so tapping those same words elsewhere in any manga resolves instantly with 0 API calls.
 */
export function harvestChapterWordGlosses(
  chapter: ChapterData
): Array<{ key: string; entry: CachedWordTranslation }> {
  const seen = new Map<string, CachedWordTranslation>();
  for (const panel of chapter.panels || []) {
    for (const dialogue of panel.dialogues || []) {
      for (const token of dialogue.tokens || []) {
        const gloss = (token.gloss || '').trim();
        if (!gloss) continue;
        const key = wordCacheKey(token.kana || token.surface || '', lineLanguage(dialogue), ENGLISH);
        if (!key || seen.has(key)) continue;
        seen.set(key, {
          translation: gloss,
          kanji: (token.surface || '').trim(),
        });
      }
    }
  }
  return Array.from(seen.entries()).map(([key, entry]) => ({ key, entry }));
}

/**
 * Extracts already-translated words from a user's saved Language Island items.
 */
export function harvestIslandWordGlosses(
  items: LanguageIslandItem[]
): Array<{ key: string; entry: CachedWordTranslation }> {
  const seen = new Map<string, CachedWordTranslation>();
  for (const item of items) {
    if (item.kind !== 'word') continue;
    const translation = (item.translation || '').trim();
    if (!translation) continue;
    const language = item.lang || JAPANESE;
    const reader = item.translationLang || ENGLISH;
    const key = item.dictionary
      ? savedDictionaryWordKey(item.originalJp || item.kana, language, reader)
      : wordCacheKey(item.kana || item.originalJp || '', language, reader);
    if (!key || seen.has(key)) continue;
    const reading = language === JAPANESE ? '' : item.romaji.trim();
    seen.set(key, {
      translation,
      kanji: language === JAPANESE ? (item.originalJp || '').trim() : '',
      ...(reading && { reading }),
      ...(item.dictionary && { dictionary: item.dictionary }),
    });
  }
  return Array.from(seen.entries()).map(([key, entry]) => ({ key, entry }));
}

/**
 * Returns the cache keys of a chapter's words that are not yet known
 * locally, capped to `maxWords` so a single lightweight server cache-lookup request
 * can warm the client cache for the whole chapter without triggering any Gemini calls.
 */
export function collectMissingChapterWords(
  chapter: ChapterData,
  reader: string,
  hasKnownWord: (key: string, rawToken: string) => boolean,
  maxWords = 180
): string[] {
  const missing: string[] = [];
  const seen = new Set<string>();

  for (const panel of chapter.panels || []) {
    for (const dialogue of panel.dialogues || []) {
      const candidates: string[] = [];
      const language = lineLanguage(dialogue);
      if (language !== JAPANESE) {
        for (const word of lineWords(dialogue)) if (!word.isPunctuation) candidates.push(word.kana);
      } else if (dialogue.tokens && dialogue.tokens.length > 0) {
        for (const tok of dialogue.tokens) {
          // The meanings that come with a comic are in English
          if ((!tok.gloss || reader !== ENGLISH) && (tok.kana || tok.surface)) {
            candidates.push(tok.kana || tok.surface);
          }
        }
      } else if (dialogue.spaced_kana) {
        for (const part of dialogue.spaced_kana.split(/\s+/)) {
          if (part) candidates.push(part);
        }
      }

      for (const raw of candidates) {
        const key = wordCacheKey(raw, language, reader);
        if (!key || key.length > 60 || seen.has(key)) continue;
        seen.add(key);
        if (!hasKnownWord(key, raw)) {
          missing.push(key);
          if (missing.length >= maxWords) {
            return missing;
          }
        }
      }
    }
  }

  return missing;
}

/**
 * Serializes an LRU map of cached word translations to a bounded plain record
 * (keeping the `maxEntries` most recent entries) for compact localStorage/disk persistence.
 */
export function serializeBoundedWordCache(
  entries: Iterable<[string, CachedWordTranslation]>,
  maxEntries: number,
  maxLength = 200
): Record<string, CachedWordTranslation> {
  const list = Array.from(entries);
  const sliced = list.length > maxEntries ? list.slice(list.length - maxEntries) : list;
  const out: Record<string, CachedWordTranslation> = {};
  for (const [key, value] of sliced) {
    if (key && value && typeof value.translation === 'string' && value.translation.trim()) {
      out[key] = {
        translation: value.translation.trim().slice(0, maxLength),
        kanji: typeof value.kanji === 'string' ? value.kanji.trim().slice(0, 80) : '',
        ...(typeof value.reading === 'string' && value.reading && { reading: value.reading.trim().slice(0, 80) }),
        ...(value.googleTranslate && { googleTranslate: true }),
        ...(value.dictionary && { dictionary: value.dictionary }),
      };
    }
  }
  return out;
}
