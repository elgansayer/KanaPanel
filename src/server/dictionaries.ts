import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import type { Response } from 'express';
import {
  canUseDictionary,
  dictionaryEntries,
  dictionaryKeys,
  dictionaryLanguage,
  dictionaryReply,
  dictionaryShard,
  MAX_DICTIONARY_BYTES,
  type DictionaryLanguage,
  type DictionaryIndex,
} from '../utils/dictionary';

const TTL_MS = 5 * 60 * 1000;
const MAX_LOADED_SHARDS = 24;

export function createDictionaryStore(root: string) {
  const cache = new Map<string, { expires: number; loaded: Promise<DictionaryIndex | null> }>();
  const snapshots = new Map<DictionaryLanguage, { expires: number; loaded: Promise<string> }>();
  const filepath = (source: DictionaryLanguage, name: string) => path.resolve(root, source, name);

  function snapshot(source: DictionaryLanguage): Promise<string> {
    const current = snapshots.get(source);
    if (current && current.expires > Date.now()) return current.loaded;
    const loaded = readFile(filepath(source, 'snapshot'), 'utf8')
      .then((date) => date.trim())
      .catch(() => '');
    snapshots.set(source, { expires: Date.now() + TTL_MS, loaded });
    return loaded;
  }

  function loadShard(source: DictionaryLanguage, number: number): Promise<DictionaryIndex | null> {
    const key = `${source}/${number}`;
    const current = cache.get(key);
    cache.delete(key);
    if (current && current.expires > Date.now()) {
      cache.set(key, current);
      return current.loaded;
    }
    const loaded = readFile(filepath(source, `${number}.json`), 'utf8')
      .then((json) => JSON.parse(json) as DictionaryIndex)
      .catch(() => null);
    cache.set(key, { expires: Date.now() + TTL_MS, loaded });
    if (cache.size > MAX_LOADED_SHARDS) cache.delete(cache.keys().next().value!);
    return loaded;
  }

  return {
    async lookup(text: string, written: string, source: string, target: string) {
      if (!canUseDictionary(source, target)) return null;
      const language = dictionaryLanguage(source)!;
      const date = await snapshot(language);
      if (!date) return null;
      for (const key of dictionaryKeys(text, written, language)) {
        const shard = await loadShard(language, dictionaryShard(key));
        const entries = shard && dictionaryEntries(shard, key);
        if (!entries) continue;
        const found = dictionaryReply(entries, date);
        if (found) return found;
      }
      return null;
    },

    async download(source: string, response: Response) {
      const language = dictionaryLanguage(source);
      const file = language && filepath(language, 'pack.json');
      const info = file && await stat(file).catch(() => null);
      if (!file || !info || !info.isFile() || info.size > MAX_DICTIONARY_BYTES) {
        response.sendStatus(404);
        return;
      }
      response.sendFile(file, { cacheControl: false, headers: { 'Cache-Control': 'private, no-store' } });
    },
  };
}
