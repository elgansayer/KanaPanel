import { getFirebaseAuthHeaders } from '../firebase';
import {
  dictionaryEntries,
  dictionaryKeys,
  dictionaryLanguage,
  dictionaryPackKey,
  dictionaryReply,
  dictionaryShard,
  dictionaryTarget,
  DICTIONARY_LANGUAGES,
  DICTIONARY_SHARDS,
  DICTIONARY_TARGETS,
  isDictionaryPack,
  MAX_DICTIONARY_BYTES,
  type DictionaryIndex,
  type DictionaryPair,
} from './dictionary';
import { resolveApiUrl } from './profileStorage';

const STORE = 'entries';
const changes = new EventTarget();
let database: Promise<IDBDatabase> | undefined;

function openDictionaries(): Promise<IDBDatabase> {
  database ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('kanapanel-dictionaries', 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => {
      request.result.onversionchange = () => {
        request.result.close();
        database = undefined;
      };
      resolve(request.result);
    };
    request.onerror = () => reject(request.error);
  }).catch((error) => {
    database = undefined;
    throw error;
  });
  return database;
}

async function read<T>(key: string): Promise<T | undefined> {
  const db = await openDictionaries();
  return new Promise((resolve, reject) => {
    const request = db.transaction(STORE).objectStore(STORE).get(key);
    request.onsuccess = () => resolve(request.result as T | undefined);
    request.onerror = () => reject(request.error);
  });
}

async function write(change: (store: IDBObjectStore) => void): Promise<void> {
  const db = await openDictionaries();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE, 'readwrite');
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error);
    change(transaction.objectStore(STORE));
  });
}

const dateKey = (pack: string) => `${pack}:snapshot`;
const shardKey = (pack: string, number: number) => `${pack}:${number}`;

export function subscribeToDictionaryChanges(listener: () => void) {
  changes.addEventListener('change', listener);
  return () => changes.removeEventListener('change', listener);
}

export async function downloadedDictionaries(): Promise<DictionaryPair[]> {
  const db = await openDictionaries();
  const keys = await new Promise<Set<IDBValidKey>>((resolve, reject) => {
    const request = db.transaction(STORE).objectStore(STORE).getAllKeys();
    request.onsuccess = () => resolve(new Set(request.result));
    request.onerror = () => reject(request.error);
  });
  return DICTIONARY_LANGUAGES.flatMap((source) => DICTIONARY_TARGETS
    .filter((target) => keys.has(dateKey(dictionaryPackKey(source, target))))
    .map((target) => ({ source, target })));
}

export async function availableDictionaries(signal: AbortSignal): Promise<DictionaryPair[]> {
  const headers = await getFirebaseAuthHeaders();
  if (!headers.Authorization) throw new Error('Dictionary download requires signing in.');
  const response = await fetch(resolveApiUrl('/api/dictionaries'), { headers, signal });
  if (!response.ok) throw new Error('Dictionary list unavailable.');
  const pairs: unknown = await response.json();
  if (!Array.isArray(pairs)) throw new Error('Invalid dictionary list.');
  return pairs.flatMap((pair) => {
    const source = dictionaryLanguage(pair?.source);
    const target = dictionaryTarget(pair?.target);
    return source && target ? [{ source, target }] : [];
  });
}

export async function installedDictionary(source: string, target = 'en'): Promise<boolean> {
  const language = dictionaryLanguage(source);
  const edition = dictionaryTarget(target);
  if (!language || !edition) return false;
  return Boolean(await read<string>(dateKey(dictionaryPackKey(language, edition))).catch(() => undefined));
}

export async function installDictionary(source: string, target = 'en'): Promise<void> {
  const language = dictionaryLanguage(source);
  const edition = dictionaryTarget(target);
  if (!language || !edition) throw new Error('Unsupported dictionary language.');
  const headers = await getFirebaseAuthHeaders();
  if (!headers.Authorization) throw new Error('Dictionary download requires signing in.');
  const response = await fetch(resolveApiUrl(`/api/dictionaries/${language}?target=${edition}`), { headers });
  if (!response.ok || Number(response.headers.get('Content-Length')) > MAX_DICTIONARY_BYTES) {
    throw new Error('Dictionary download unavailable.');
  }
  const content = await response.blob();
  if (content.size > MAX_DICTIONARY_BYTES) throw new Error('Dictionary download is too large.');
  const pack: unknown = JSON.parse(await content.text());
  if (!isDictionaryPack(pack, language, edition)) throw new Error('Invalid dictionary pack.');
  const key = dictionaryPackKey(language, edition);
  await write((store) => {
    store.put(pack.snapshot, dateKey(key));
    pack.shards.forEach((index, number) => store.put(index, shardKey(key, number)));
  });
  changes.dispatchEvent(new Event('change'));
}

export async function removeDictionary(source: string, target = 'en'): Promise<void> {
  const language = dictionaryLanguage(source);
  const edition = dictionaryTarget(target);
  if (!language || !edition) return;
  const key = dictionaryPackKey(language, edition);
  await write((store) => {
    store.delete(dateKey(key));
    for (let i = 0; i < DICTIONARY_SHARDS; i += 1) store.delete(shardKey(key, i));
  });
  changes.dispatchEvent(new Event('change'));
}

async function readWordShards(pack: string, numbers: Set<number>) {
  const db = await openDictionaries();
  return new Promise<{ snapshot?: string; shards: Map<number, DictionaryIndex | undefined> }>((resolve, reject) => {
    const transaction = db.transaction(STORE);
    const store = transaction.objectStore(STORE);
    const snapshot = store.get(dateKey(pack));
    const reads = [...numbers].map((number) => [number, store.get(shardKey(pack, number))] as const);
    transaction.oncomplete = () => resolve({
      snapshot: snapshot.result as string | undefined,
      shards: new Map(reads.map(([number, request]) => [number, request.result as DictionaryIndex | undefined])),
    });
    transaction.onabort = () => reject(transaction.error);
  });
}

export async function lookupDownloadedDictionary(text: string, written: string, source: string, target: string) {
  const language = dictionaryLanguage(source);
  const edition = dictionaryTarget(target);
  if (!language || !edition) return null;
  const keys = dictionaryKeys(text, written, language);
  if (!keys.length) return null;
  try {
    const { snapshot, shards } = await readWordShards(
      dictionaryPackKey(language, edition), new Set(keys.map(dictionaryShard)),
    );
    if (!snapshot) return null;
    for (const key of keys) {
      const index = shards.get(dictionaryShard(key));
      if (!index) continue;
      const definitions = dictionaryEntries(index, key);
      if (!definitions) continue;
      const found = dictionaryReply(definitions, snapshot, edition);
      if (found) return found;
    }
  } catch {
    // The reader can still look up a word when storage is blocked or was evicted.
  }
  return null;
}
