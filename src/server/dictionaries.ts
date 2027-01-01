import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import type { Response } from 'express';
import {
  dictionaryEntries,
  dictionaryKeys,
  dictionaryLanguage,
  dictionaryPackKey,
  dictionaryReply,
  dictionaryShard,
  dictionaryTarget,
  MAX_DICTIONARY_BYTES,
  type DictionaryIndex,
} from '../utils/dictionary';

const TTL_MS = 5 * 60 * 1000;
const MAX_LOADED_SHARDS = 24;
const MAX_CACHED_SHARD_BYTES = 32 * 1024 * 1024;

export function createDictionaryStore(root: string, maxCachedShardBytes = MAX_CACHED_SHARD_BYTES) {
  const cache = new Map<string, { expires: number; bytes: number; loaded: Promise<DictionaryIndex | null> }>();
  let cachedShardBytes = 0;
  const snapshots = new Map<string, { expires: number; loaded: Promise<string> }>();
  const filepath = (pack: string, name: string) => path.resolve(root, pack, name);

  function snapshot(pack: string): Promise<string> {
    const current = snapshots.get(pack);
    if (current && current.expires > Date.now()) return current.loaded;
    const loaded = readFile(filepath(pack, 'snapshot'), 'utf8')
      .then((date) => date.trim())
      .catch(() => '');
    snapshots.set(pack, { expires: Date.now() + TTL_MS, loaded });
    return loaded;
  }

  function evict(key: string) {
    cachedShardBytes -= cache.get(key)?.bytes ?? 0;
    cache.delete(key);
  }

  function limitCache() {
    while (cache.size > MAX_LOADED_SHARDS || cachedShardBytes > maxCachedShardBytes) {
      const oldest = cache.keys().next().value;
      if (oldest === undefined) break;
      evict(oldest);
    }
  }

  function loadShard(pack: string, number: number): Promise<DictionaryIndex | null> {
    const key = `${pack}/${number}`;
    const current = cache.get(key);
    if (current && current.expires > Date.now()) {
      cache.delete(key);
      cache.set(key, current);
      return current.loaded;
    }
    evict(key);
    const loaded = readFile(filepath(pack, `${number}.json`))
      .then((json) => {
        const index = JSON.parse(json.toString('utf8')) as DictionaryIndex;
        if (cache.get(key) === entry) {
          // Large localized editions need a size limit as well as a shard count limit.
          entry.bytes = json.byteLength;
          cachedShardBytes += entry.bytes;
          limitCache();
        }
        return index;
      })
      .catch(() => null);
    const entry = { expires: Date.now() + TTL_MS, bytes: 0, loaded };
    cache.set(key, entry);
    limitCache();
    return loaded;
  }

  return {
    async lookup(text: string, written: string, source: string, target: string) {
      const language = dictionaryLanguage(source);
      const edition = dictionaryTarget(target);
      if (!language || !edition) return null;
      const pack = dictionaryPackKey(language, edition);
      const date = await snapshot(pack);
      if (!date) return null;
      for (const key of dictionaryKeys(text, written, language)) {
        const shard = await loadShard(pack, dictionaryShard(key));
        const entries = shard && dictionaryEntries(shard, key);
        if (!entries) continue;
        const found = dictionaryReply(entries, date, edition);
        if (found) return found;
      }
      return null;
    },

    async download(source: string, target: unknown, response: Response) {
      const language = dictionaryLanguage(source);
      const edition = dictionaryTarget(target);
      const file = language && edition && filepath(dictionaryPackKey(language, edition), 'pack.json');
      const info = file && await stat(file).catch(() => null);
      if (!file || !info || !info.isFile() || info.size > MAX_DICTIONARY_BYTES) {
        response.sendStatus(404);
        return;
      }
      response.sendFile(file, { cacheControl: false, headers: { 'Cache-Control': 'private, no-store' } });
    },
  };
}
