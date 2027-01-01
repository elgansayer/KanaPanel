import {
  comicMetadataKey, compareComicDuplicates, scoreComicDuplicates,
  type ComicDuplicate, type DuplicateCriteria, type LibraryIdentificationEntry,
} from './identificationLibrary';
import { cleanIsbn, type ComicIdentificationMetadata } from './identificationModel';

const keyCache = new WeakMap<ComicIdentificationMetadata, string[]>();

function searchKeys(metadata: ComicIdentificationMetadata) {
  const existing = keyCache.get(metadata);
  if (existing) return existing;
  const keys = new Set<string>();
  const add = (kind: string, value: string) => { if (value) keys.add(kind + ':' + value); };
  const aliases = (metadata.alternativeTitles ?? []).map(comicMetadataKey);
  const title = comicMetadataKey(metadata.title);
  add('title', title);
  for (const alias of aliases) add('title', alias);
  if (metadata.series) {
    add('series', comicMetadataKey(metadata.series));
    for (const alias of aliases) add('series', alias);
  }
  add('isbn', cleanIsbn(metadata.isbn ?? metadata.identifiers?.isbn) ?? '');
  for (const [kind, value] of Object.entries(metadata.identifiers ?? {})) {
    if (kind !== 'isbn' && kind !== 'wikidata' && value) add('identifier', JSON.stringify([kind, value]));
  }
  const author = comicMetadataKey(metadata.author);
  const secondary = [author && 'author:' + author, metadata.pageCount && 'pages:' + metadata.pageCount].filter(Boolean);
  if (title.length >= 4 && secondary.length) {
    // Fuzzy matches require the same creator or page count and shared words or title bigrams.
    const words = new Set(title.split(' ').map((word) => 'word:' + word));
    const letters = Array.from(title.slice(0, 180));
    for (let i = 1; i < letters.length; i++) words.add('pair:' + letters[i - 1] + letters[i]);
    for (const signal of secondary) for (const shared of words) add('fuzzy', signal + ':' + shared);
  }
  const result = [...keys];
  keyCache.set(metadata, result);
  return result;
}

function fingerprintKey(value: string) { return 'fingerprint:' + value; }

function criteriaKeys(candidate: { metadata: ComicIdentificationMetadata; fingerprint?: string }) {
  const metadata = searchKeys(candidate.metadata);
  return candidate.fingerprint ? [fingerprintKey(candidate.fingerprint), ...metadata] : metadata;
}

/** Indexes only the evidence needed to shortlist possible matches. The existing scorer decides all matches. */
export class ComicDuplicateIndex {
  private readonly buckets = new Map<string, { entries: Set<LibraryIdentificationEntry>; version: number }>();
  private readonly members = new Map<string, { keys: Set<string>; entry: LibraryIdentificationEntry }>();
  private version = 0;

  constructor(entries: readonly LibraryIdentificationEntry[] = []) {
    for (const entry of entries) this.set(entry);
  }

  set(entry: LibraryIdentificationEntry): void {
    this.remove(entry.id);
    const keys = new Set(criteriaKeys(entry));
    for (const fingerprint of entry.fingerprints ?? []) if (fingerprint) keys.add(fingerprintKey(fingerprint));
    this.members.set(entry.id, { entry, keys });
    const version = ++this.version;
    for (const key of keys) {
      let bucket = this.buckets.get(key);
      if (!bucket) this.buckets.set(key, bucket = { entries: new Set(), version });
      bucket.entries.add(entry);
      bucket.version = version;
    }
  }

  remove(id: string): void {
    const member = this.members.get(id);
    if (!member) return;
    this.members.delete(id);
    const version = ++this.version;
    for (const key of member.keys) {
      const bucket = this.buckets.get(key)!;
      bucket.entries.delete(member.entry);
      if (bucket.entries.size > 0) bucket.version = version;
      else this.buckets.delete(key);
    }
  }

  revision(candidate: DuplicateCriteria): number {
    let version = 0;
    for (const key of criteriaKeys(candidate)) version = Math.max(version, this.buckets.get(key)?.version ?? 0);
    return version;
  }

  * candidates(candidate: DuplicateCriteria, accept: (entry: LibraryIdentificationEntry) => boolean = () => true) {
    const seen = new Set<LibraryIdentificationEntry>();
    for (const key of criteriaKeys(candidate)) for (const entry of this.buckets.get(key)?.entries ?? []) {
      if (!seen.has(entry) && accept(entry)) {
        seen.add(entry);
        yield entry;
      }
    }
  }
}

interface QueueEntry {
  id: number;
  details?: { metadata: ComicIdentificationMetadata; fingerprint?: string; fingerprints?: string[] };
  state: string;
  selected: boolean;
  duplicate?: unknown;
  ai?: boolean;
  attempted?: readonly string[];
}

const queueKey = (id: number) => 'queue:' + id;
const canBeDuplicate = (item: QueueEntry) => item.selected && item.state !== 'failed' && item.state !== 'skipped';
const hasConversionAttempt = (item: QueueEntry) => item.ai && item.attempted?.includes('ai');

export class ImportDuplicateTracker {
  private readonly library: ComicDuplicateIndex;
  private readonly queue = new ComicDuplicateIndex();
  private readonly entries = new Map<number, QueueEntry['details']>();
  private readonly warnings = new Map<number, { details: QueueEntry['details']; revision: number; matches: boolean }>();
  private readonly libraryWarnings = new WeakMap<NonNullable<QueueEntry['details']>, boolean>();
  private active = new Map<number, QueueEntry>();
  private warningIds = new Set<number>();
  private lastMatch?: { id: number; details: QueueEntry['details']; revision: number; result: ComicDuplicate[] };

  constructor(library: readonly LibraryIdentificationEntry[]) { this.library = new ComicDuplicateIndex(library); }

  update(items: readonly QueueEntry[]): Set<number> {
    const remaining = new Set(this.entries.keys());
    const active = new Map<number, QueueEntry>();
    let indexChanged = false;
    let selectionChanged = false;
    for (const item of items) {
      if (item.state === 'ready' && item.details && !item.duplicate && !hasConversionAttempt(item)) {
        active.set(item.id, item);
        if (this.active.get(item.id)?.details !== item.details) selectionChanged = true;
      }
      const details = canBeDuplicate(item) ? item.details : undefined;
      if (this.entries.get(item.id) !== details) {
        indexChanged = true;
        if (details) {
          this.queue.set({ id: queueKey(item.id), ...details });
          this.entries.set(item.id, details);
        } else this.remove(item.id);
      }
      remaining.delete(item.id);
    }
    for (const id of remaining) this.remove(id);

    if (!indexChanged && !selectionChanged && !remaining.size && active.size === this.active.size) return this.warningIds;
    this.active = active;
    const next = new Set<number>();
    for (const item of active.values()) if (this.hasWarning(item, item.details!)) next.add(item.id);
    for (const id of this.warnings.keys()) if (!active.has(id)) this.warnings.delete(id);
    this.warningIds = next;
    return this.warningIds;
  }

  matches(item: QueueEntry): ComicDuplicate[] {
    if (!item.details || hasConversionAttempt(item)) return [];
    const candidate = { ...item.details, fingerprint: item.details.fingerprint ?? '' };
    const revision = this.queue.revision(candidate);
    if (this.lastMatch?.id === item.id && this.lastMatch.details === item.details && this.lastMatch.revision === revision) {
      return this.lastMatch.result;
    }
    const result = [
      ...scoreComicDuplicates(candidate, this.library.candidates(candidate)),
      ...scoreComicDuplicates(candidate, this.queue.candidates(candidate, (entry) => Number(entry.id.slice(6)) < item.id)),
    ].sort(compareComicDuplicates);
    this.lastMatch = { id: item.id, details: item.details, revision, result };
    return result;
  }

  private remove(id: number) {
    this.queue.remove(queueKey(id));
    this.entries.delete(id);
    this.warnings.delete(id);
  }

  private hasWarning(item: QueueEntry, details: NonNullable<QueueEntry['details']>): boolean {
    const candidate = { ...details, fingerprint: details.fingerprint ?? '' };
    let inLibrary = this.libraryWarnings.get(details);
    if (inLibrary === undefined) {
      inLibrary = !scoreComicDuplicates(candidate, this.library.candidates(candidate)).next().done;
      this.libraryWarnings.set(details, inLibrary);
    }
    if (inLibrary) return true;
    const revision = this.queue.revision(candidate);
    const cached = this.warnings.get(item.id);
    if (cached?.details === details && cached.revision === revision) return cached.matches;
    const entries = this.queue.candidates(candidate, (entry) => Number(entry.id.slice(6)) < item.id);
    const matches = !scoreComicDuplicates(candidate, entries).next().done;
    this.warnings.set(item.id, { revision, details, matches });
    return matches;
  }
}
