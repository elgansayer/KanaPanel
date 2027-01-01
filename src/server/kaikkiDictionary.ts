import {
  DICTIONARY_SHARDS,
  dictionaryLanguage,
  dictionaryShard,
  looseDictionaryWord,
  normalizeDictionaryWord,
  type DictionaryEntry,
  type DictionaryIndex,
  type DictionaryLanguage,
} from '../utils/dictionary';

interface Form {
  form?: string;
  tags?: string[];
}
interface Sense {
  glosses?: string[];
  tags?: string[];
  form_of?: { word?: string }[];
  alt_of?: { word?: string }[];
}
interface KaikkiWord {
  word?: string;
  lang_code?: string;
  forms?: Form[];
  senses?: Sense[];
}

const MAX_GLOSS = 160;
const MAX_DEFINITIONS = 3;
const MAX_MATCHES = 3;
const PRONUNCIATIONS = new Set(['romanization', 'transliteration', 'pinyin', 'jyutping', 'revised-romanization']);
const EXCLUDED_FORMS = new Set(['table-tags', 'class', 'inflection-template', 'no-gloss']);
const EXCLUDED_GLOSSES = new Set(['no-gloss', 'obsolete', 'archaic']);
const isText = (value: unknown): value is string => typeof value === 'string';
const boundedGloss = (text: string) => text.replace(/\s+/gu, ' ').trim();

/** Index real headwords, their forms and Wiktionary's form-of/alternative-form links. */
export function buildDictionary(source: DictionaryLanguage) {
  const entries = new Map<string, DictionaryEntry[]>();
  const aliases = new Map<string, Set<string>>();

  function alias(form: string, word: string) {
    if (!form || !word || form === word) return;
    const origins = aliases.get(form) ?? new Set<string>();
    if (origins.size < MAX_MATCHES) origins.add(word);
    aliases.set(form, origins);
  }

  function add(raw: unknown) {
    if (!raw || typeof raw !== 'object') return;
    const row = raw as KaikkiWord;
    if (!isText(row.word) || (row.lang_code !== source && dictionaryLanguage(row.lang_code) !== source)) return;
    const headword = row.word.trim();
    const key = normalizeDictionaryWord(headword);
    if (!key || headword.length > 80) return;
    const senses = Array.isArray(row.senses) ? row.senses : [];
    let hasLemmaLink = false;
    for (const sense of senses) {
      for (const group of [sense?.form_of, sense?.alt_of]) {
        if (!Array.isArray(group)) continue;
        for (const link of group) {
          const lemma = isText(link?.word) ? normalizeDictionaryWord(link.word) : '';
          if (!lemma || lemma === key) continue;
          alias(key, lemma);
          hasLemmaLink = true;
        }
      }
    }
    const glosses = [...new Set(senses.flatMap((sense) => {
      if (!Array.isArray(sense?.glosses) || sense.form_of?.length || sense.alt_of?.length ||
        (Array.isArray(sense.tags) && sense.tags.some((tag) => EXCLUDED_GLOSSES.has(tag)))) return [];
      return sense.glosses.filter(isText).map(boundedGloss).filter((gloss) => gloss && gloss.length <= MAX_GLOSS);
    }))].slice(0, MAX_DEFINITIONS);
    if (!glosses.length && !hasLemmaLink) return;

    let reading: string | undefined;
    for (const form of Array.isArray(row.forms) ? row.forms : []) {
      if (!isText(form?.form) || !Array.isArray(form.tags)) continue;
      if (form.tags.some((tag) => PRONUNCIATIONS.has(tag))) {
        if (/^[-' .\p{Script=Latin}\p{M}\d]{1,80}$/u.test(form.form)) reading ??= form.form;
      } else if (!form.tags.some((tag) => EXCLUDED_FORMS.has(tag))) {
        const formKey = normalizeDictionaryWord(form.form);
        alias(formKey, key);
        alias(looseDictionaryWord(formKey, source), key);
      }
    }
    alias(looseDictionaryWord(key, source), key);
    if (!glosses.length) return;

    const current = entries.get(key) ?? [];
    const existing = current.find((entry) => entry.word === headword && entry.reading === reading);
    if (existing) existing.glosses = [...new Set([...existing.glosses, ...glosses])].slice(0, MAX_DEFINITIONS);
    else if (current.length < MAX_MATCHES) current.push({ word: headword, glosses, ...(reading && { reading }) });
    entries.set(key, current);
  }

  function resolve(key: string, remaining: number, visited: Set<string>): DictionaryEntry[] {
    if (visited.has(key)) return [];
    const direct = entries.get(key) ?? [];
    const origins = aliases.get(key);
    if (!remaining || !origins || direct.length === MAX_MATCHES) return direct;
    const matches = new Set(direct);
    visited.add(key);
    for (const word of origins) {
      for (const entry of resolve(word, remaining - 1, visited)) {
        matches.add(entry);
        if (matches.size === MAX_MATCHES) break;
      }
      if (matches.size === MAX_MATCHES) break;
    }
    visited.delete(key);
    return [...matches];
  }

  function shards(): DictionaryIndex[] {
    const output = Array.from({ length: DICTIONARY_SHARDS }, () => Object.create(null) as DictionaryIndex);
    for (const key of new Set([...entries.keys(), ...aliases.keys()])) {
      const definitions = resolve(key, 4, new Set());
      if (definitions.length) output[dictionaryShard(key)][key] = definitions;
    }
    return output;
  }

  return { add, shards };
}

/** Keep the offline download bounded even when the server index contains millions of forms. */
export function offlineDictionaryShards(shards: DictionaryIndex[], budget: number): DictionaryIndex[] {
  const perShard = Math.floor(budget / shards.length);
  return shards.map((shard) => {
    const output = Object.create(null) as DictionaryIndex;
    // Prefer short headwords with several senses before longer or inflected alternatives.
    const rank = (key: string, entries: DictionaryEntry[]) =>
      key.length - Math.max(...entries.map((entry) => entry.glosses.length)) -
      (entries.some((entry) => normalizeDictionaryWord(entry.word) === key) ? 4 : 0);
    const byRank = Object.entries(shard).map(([key, entries]) => ({ key, entries, rank: rank(key, entries) }))
      .sort((a, b) => a.rank - b.rank || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
    let size = 2;
    for (const { key, entries } of byRank) {
      const bytes = Buffer.byteLength(JSON.stringify(key)) + Buffer.byteLength(JSON.stringify(entries)) + 2;
      if (size + bytes > perShard) break;
      output[key] = entries;
      size += bytes;
    }
    return output;
  });
}
