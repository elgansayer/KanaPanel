import { asRecord } from './identificationEmbedded';
import { comicMetadataKey, comicTitleSimilarity } from './identificationLibrary';
import { cleanIsbn, languageFromLocalText, metadataText, ordinal, type ComicIdentificationMetadata } from './identificationModel';
import { entityMap, isComicEntity, searchIds, wikidataDependencies, wikidataDetails, type CatalogueRecord } from './catalogueWikidata';

export type CatalogueMatchReason = 'title' | 'alternativeTitle' | 'author' | 'artist' | 'series' | 'volume'
  | 'chapter' | 'publicationYear' | 'publisher' | 'isbn' | 'language' | 'identifier';

export interface CatalogueMatch extends CatalogueRecord {
  matchConfidence: number;
  matchReasons: CatalogueMatchReason[];
}

interface Provider {
  search(title: string, signal: AbortSignal): Promise<CatalogueRecord[]>;
}

const MAX_RESPONSE_BYTES = 2 * 1024 * 1024;
const REQUEST_TIMEOUT = 8000;
const SUCCESS_TTL = 15 * 60 * 1000;
const EMPTY_TTL = 60 * 1000;
const CACHE_LIMIT = 100;
const REQUEST_URL = 'https://www.wikidata.org/w/api.php';
const USER_AGENT = 'KanaPanel/1.6 (https://github.com/elgansayer/KanaPanel)';

function wait(ms: number, signal: AbortSignal): Promise<void> {
  signal.throwIfAborted();
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', abort);
      resolve();
    }, ms);
    function abort() { clearTimeout(timer); reject(signal.reason); }
    signal.addEventListener('abort', abort, { once: true });
  });
}

async function boundedJson(response: Response): Promise<unknown> {
  if (!response.body || Number(response.headers.get('content-length')) > MAX_RESPONSE_BYTES) throw new Error('Catalogue response too large');
  const reader = response.body.getReader();
  const decode = new TextDecoder();
  let size = 0;
  const parts: string[] = [];
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_RESPONSE_BYTES) throw new Error('Catalogue response too large');
      parts.push(decode.decode(value, { stream: true }));
    }
    parts.push(decode.decode());
    return JSON.parse(parts.join(''));
  } finally {
    void reader.cancel().catch(() => {});
  }
}

function retryAfter(response: Response): number {
  const value = response.headers.get('Retry-After');
  if (!value) return 30000;
  const parsed = /^\d+$/.test(value) ? Number(value) * 1000 : Date.parse(value) - Date.now();
  return Number.isFinite(parsed) ? Math.max(1000, parsed) : 30000;
}

function catalogueRequest(fetcher: typeof fetch, interval: number, endpoint: string) {
  let queue = Promise.resolve<unknown>(undefined);
  let nextRequest = 0;

  function request(parameters: Record<string, string>, signal: AbortSignal): Promise<unknown> {
    const pending = queue.then(async () => {
      signal.throwIfAborted();
      const delay = nextRequest - Date.now();
      if (delay > REQUEST_TIMEOUT) throw new Error('Catalogue is temporarily busy');
      await wait(delay, signal);
      signal.throwIfAborted();
      const url = new URL(endpoint);
      url.search = new URLSearchParams(parameters).toString();
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT);
      const abort = () => controller.abort(signal.reason);
      signal.addEventListener('abort', abort, { once: true });
      nextRequest = Date.now() + interval;
      try {
        const response = await fetcher(url, {
          headers: endpoint === REQUEST_URL ? { 'Api-User-Agent': USER_AGENT } : undefined,
          referrerPolicy: 'no-referrer',
          credentials: 'omit',
          cache: 'no-store',
          redirect: 'error',
          signal: controller.signal,
        });
        if (response.status === 429 || response.status === 503) nextRequest = Math.max(nextRequest, Date.now() + retryAfter(response));
        if (!response.ok) throw new Error('Catalogue request failed');
        const data = await boundedJson(response);
        const error = asRecord(data).error;
        if (asRecord(error).code === 'maxlag' || asRecord(error).code === 'ratelimited') {
          nextRequest = Math.max(nextRequest, Date.now() + retryAfter(response));
        }
        if (error) throw new Error('Catalogue request failed');
        return data;
      } finally {
        clearTimeout(timer);
        signal.removeEventListener('abort', abort);
      }
    });
    queue = pending.catch(() => {});
    return pending;
  }

  return request;
}

// https://openlibrary.org/developers/api — individual reader lookups only.
// Browsers control User-Agent, so stay below the default one request per second.
export function createOpenLibraryProvider(fetcher: typeof fetch = fetch): Provider {
  const request = catalogueRequest(fetcher, 1100, 'https://openlibrary.org/search.json');
  return { async search(title, signal) {
    const { docs } = asRecord(await request({
      title, fields: 'key,title,author_name,first_publish_year', limit: '12',
    }, signal));
    if (!Array.isArray(docs)) throw new Error('Invalid Open Library response');
    const works = new Map<string, CatalogueRecord>();
    for (const row of docs.slice(0, 12)) {
      const { key, title, author_name, first_publish_year: year } = asRecord(row);
      const id = typeof key === 'string' && /^(?:\/works\/)?(OL[1-9]\d{0,14}W)$/.exec(key)?.[1];
      const name = metadataText(title);
      if (!name || !id || works.has(id)) continue;
      works.set(id, {
        title: name, identifiers: { openLibrary: id },
        author: Array.isArray(author_name) ? metadataText(author_name[0]) : undefined,
        publicationYear: typeof year === 'number' && Number.isInteger(year) && year >= 1000 && year < 2200 ? year : undefined,
      });
    }
    if (docs.length && !works.size) throw new Error('Invalid Open Library records');
    return [...works.values()];
  } };
}

export function createWikidataProvider(fetcher: typeof fetch = fetch, interval = 1000): Provider {
  const send = catalogueRequest(fetcher, interval, REQUEST_URL);
  const request = (parameters: Record<string, string>, signal: AbortSignal) =>
    send({ format: 'json', formatversion: '2', origin: '*', maxlag: '5', ...parameters }, signal);

  return { async search(title, signal) {
    // Derive the search locale only from the text approved for sharing. Library metadata stays local.
    const detected = languageFromLocalText([title]) ?? (/\p{Script=Han}/u.test(title) ? 'zh' : 'en');
    const locales = [...new Set([detected, 'en'])];
    const found = new Set<string>();
    for (const language of locales) {
      const data = await request({ action: 'wbsearchentities', search: title, language, limit: '12', type: 'item' }, signal);
      for (const id of searchIds(data)) found.add(id);
      if (found.size) break;
    }
    if (!found.size) return [];
    const response = await request({
      action: 'wbgetentities', ids: [...found].join('|'), props: 'labels|aliases|descriptions|claims|info',
      languages: locales.join('|'), languagefallback: '1',
    }, signal);
    const entities = Object.fromEntries(Object.entries(entityMap(response)).filter(([, item]) => isComicEntity(item)));
    const related = wikidataDependencies(entities);
    let dependencies: ReturnType<typeof entityMap> = {};
    if (related.length) {
      try {
        dependencies = entityMap(await request({
          action: 'wbgetentities', ids: related.join('|'), props: 'labels|claims', languages: locales.join('|'), languagefallback: '1',
        }, signal));
      } catch { signal.throwIfAborted(); }
    }
    return Object.entries(entities).map(([id, entity]) => wikidataDetails(id, entity, dependencies, locales))
      .filter((item) => Boolean(item.title));
  } };
}

export function rankCatalogueMatches(
  input: ComicIdentificationMetadata, candidates: readonly CatalogueRecord[],
): CatalogueMatch[] {
  const sort = (a: CatalogueMatch, b: CatalogueMatch) => b.matchConfidence - a.matchConfidence
    || (a.title ?? '').localeCompare(b.title ?? '');
  const ranked: CatalogueMatch[] = [];
  const keys = (text: string | undefined) => comicMetadataKey(text);
  const matches = (a?: string, b?: string) => Boolean(keys(a) && keys(a) === keys(b));
  const signal = (a?: string, b?: string) => a && b ? (matches(a, b) ? 1 : -1) : 0;
  const numberSignal = (a?: string, b?: string) => {
    const value = (text?: string) => ordinal(text)?.split('-').map(Number).join('-');
    const left = value(a);
    const right = value(b);
    return left && right ? (left === right ? 1 : -1) : 0;
  };
  for (const candidate of candidates) {
    const reasons: CatalogueMatchReason[] = [];
    const titles = [candidate.title, ...candidate.alternativeTitles ?? []];
    const alias = [input.title, ...input.alternativeTitles ?? []].some((title) => titles.some((item) => matches(title, item)));
    const similarity = Math.max(0, ...titles.map((item) => comicTitleSimilarity(input.title || input.series, item)));
    if (matches(input.title, candidate.title)) reasons.push('title');
    else if (alias) reasons.push('alternativeTitle');
    else if (similarity >= 0.70) reasons.push('title');
    let score = alias ? 0.62 : similarity * 0.54;
    const add = (same: number, reason: CatalogueMatchReason, gain: number, loss: number) => {
      if (same > 0) { reasons.push(reason); score += gain; }
      if (same < 0) score -= loss;
    };
    add(signal(input.author, candidate.author), 'author', 0.19, 0.20);
    add(input.artists?.some((artist) => candidate.artists?.some((other) => matches(artist, other))) ? 1 : 0, 'artist', 0.08, 0);
    add(signal(input.series, candidate.series), 'series', 0.12, 0.15);
    add(numberSignal(input.volume, candidate.volume), 'volume', 0.09, 0.22);
    add(numberSignal(input.chapter, candidate.chapter), 'chapter', 0.09, 0.22);
    add(signal(input.language, candidate.language), 'language', 0.08, 0.14);
    add(signal(input.publisher, candidate.publisher), 'publisher', 0.08, 0.07);
    if (input.publicationYear && candidate.publicationYear) {
      add(input.publicationYear === candidate.publicationYear ? 1 : -1, 'publicationYear', 0.08, 0.09);
    }
    const isbn = cleanIsbn(input.isbn ?? input.identifiers?.isbn);
    const otherIsbn = cleanIsbn(candidate.isbn ?? candidate.identifiers?.isbn);
    if (isbn && otherIsbn) {
      if (isbn === otherIsbn) { reasons.unshift('isbn'); score = 0.995; }
      else score -= 0.25;
    }
    const sharedId = Object.entries(input.identifiers ?? {}).some(([id, value]) => id !== 'isbn' && value === candidate.identifiers?.[id]);
    if (sharedId) { reasons.unshift('identifier'); score = Math.max(score, 0.96); }
    if (score >= 0.28) ranked.push({ ...candidate, matchConfidence: Math.min(0.995, score), matchReasons: reasons });
  }
  return ranked.sort(sort).slice(0, 8);
}

interface SearchEntry {
  controller: AbortController;
  subscribers: number;
  promise: Promise<CatalogueRecord[]>;
}

export function createCatalogueSearch(providers: readonly Provider[]) {
  const inFlight = new Map<string, SearchEntry>();
  const cache = new Map<string, { results: CatalogueRecord[]; expires: number }>();
  return async (details: ComicIdentificationMetadata, signal: AbortSignal): Promise<CatalogueMatch[]> => {
    signal.throwIfAborted();
    const title = metadataText(details.title || details.series, 200);
    if (!title) return [];
    const key = title.normalize('NFC').toLowerCase();
    const cached = cache.get(key);
    if (cached && cached.expires > Date.now()) return rankCatalogueMatches(details, cached.results);
    if (cached) cache.delete(key);
    let entry = inFlight.get(key);
    if (!entry) {
      const controller = new AbortController();
      const promise = (async () => {
        let completed = false;
        const results: CatalogueRecord[] = [];
        for (const provider of providers) {
          try {
            results.push(...await provider.search(title, controller.signal));
            completed = true;
            if (results.length) break;
          } catch { controller.signal.throwIfAborted(); }
        }
        if (!completed) throw new Error('Catalogue temporarily unavailable');
        controller.signal.throwIfAborted();
        if (cache.size >= CACHE_LIMIT) cache.delete(cache.keys().next().value!);
        cache.set(key, { results, expires: Date.now() + (results.length ? SUCCESS_TTL : EMPTY_TTL) });
        return results;
      })().finally(() => {
        if (inFlight.get(key)?.controller === controller) inFlight.delete(key);
      });
      entry = { controller, promise, subscribers: 0 };
      inFlight.set(key, entry);
    }
    const active = entry;
    active.subscribers++;
    return new Promise<CatalogueMatch[]>((resolve, reject) => {
      const abort = () => {
        if (--active.subscribers === 0) {
          active.controller.abort();
          if (inFlight.get(key) === active) inFlight.delete(key);
        }
        reject(signal.reason);
      };
      signal.addEventListener('abort', abort, { once: true });
      active.promise.then(
        (results) => { if (!signal.aborted) { active.subscribers--; resolve(rankCatalogueMatches(details, results)); } },
        (error) => { if (!signal.aborted) { active.subscribers--; reject(error); } },
      ).finally(() => signal.removeEventListener('abort', abort));
    });
  };
}

export const searchCatalogue = createCatalogueSearch([createWikidataProvider()]);
// Separate caches and queues prevent a miss or error from contacting another provider.
export const searchOpenLibrary = createCatalogueSearch([createOpenLibraryProvider()]);
