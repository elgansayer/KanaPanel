import { getFirebaseAuthHeaders } from '../firebase';
import {
  canUseDictionary,
  dictionaryEntries,
  dictionaryKeys,
  dictionaryLanguage,
  dictionaryReply,
  dictionaryShard,
  DICTIONARY_SHARDS,
  isDictionaryPack,
  MAX_DICTIONARY_BYTES,
  type DictionaryIndex,
  type DictionaryLanguage,
} from './dictionary';
import { resolveApiUrl } from './profileStorage';

const STORE = 'entries';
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

const dateKey = (language: DictionaryLanguage) => `${language}:snapshot`;
const shardKey = (language: DictionaryLanguage, number: number) => `${language}:${number}`;

export async function installedDictionary(source: string): Promise<boolean> {
  const language = dictionaryLanguage(source);
  return language ? Boolean(await read<string>(dateKey(language)).catch(() => undefined)) : false;
}

export async function installDictionary(source: string): Promise<void> {
  const language = dictionaryLanguage(source);
  if (!language) throw new Error('Unsupported dictionary language.');
  const headers = await getFirebaseAuthHeaders();
  if (!headers.Authorization) throw new Error('Dictionary download requires signing in.');
  const response = await fetch(resolveApiUrl(`/api/dictionaries/${language}`), { headers });
  if (!response.ok || Number(response.headers.get('Content-Length')) > MAX_DICTIONARY_BYTES) {
    throw new Error('Dictionary download unavailable.');
  }
  const content = await response.blob();
  if (content.size > MAX_DICTIONARY_BYTES) throw new Error('Dictionary download is too large.');
  const pack: unknown = JSON.parse(await content.text());
  if (!isDictionaryPack(pack, language)) throw new Error('Invalid dictionary pack.');
  await write((store) => {
    store.put(pack.snapshot, dateKey(language));
    pack.shards.forEach((index, number) => store.put(index, shardKey(language, number)));
  });
}

export async function removeDictionary(source: string): Promise<void> {
  const language = dictionaryLanguage(source);
  if (!language) return;
  await write((store) => {
    store.delete(dateKey(language));
    for (let i = 0; i < DICTIONARY_SHARDS; i += 1) store.delete(shardKey(language, i));
  });
}

export async function lookupDownloadedDictionary(text: string, written: string, source: string, target: string) {
  if (!canUseDictionary(source, target)) return null;
  const language = dictionaryLanguage(source)!;
  try {
    const snapshot = await read<string>(dateKey(language));
    if (!snapshot) return null;
    const loaded = new Map<number, DictionaryIndex>();
    for (const key of dictionaryKeys(text, written, language)) {
      const number = dictionaryShard(key);
      const index = loaded.get(number) ?? await read<DictionaryIndex>(shardKey(language, number));
      if (!index) continue;
      loaded.set(number, index);
      const definitions = dictionaryEntries(index, key);
      if (!definitions) continue;
      const found = dictionaryReply(definitions, snapshot);
      if (found) return found;
    }
  } catch {
    // The reader can still look up a word when storage is blocked or was evicted.
  }
  return null;
}
