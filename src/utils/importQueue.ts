import type { SeriesEntry } from '../types/reader';
import type { ComicIdentificationMetadata, LibraryIdentificationEntry, StoredComicIdentification } from './identification';
import { naturalCompareFilenames } from './pdfUploadHelper';

const archivePattern = /\.(epub|zip|cbz)$/i;
const imagePattern = /\.(png|jpe?g|webp)$/i;
const dataPattern = /(?:^|\/)(manifest|data)\.json$/i;
const sidecarPattern = /(?:^|\/)ComicInfo\.xml$/i;
const mokuroPattern = /\.mokuro$/i;

export const COMIC_FILE_ACCEPT = '.pdf,.png,.jpg,.jpeg,.webp,.epub,.zip,.cbz,.mokuro,.opf,.json,.xml,application/pdf,image/png,image/jpeg,image/webp,application/epub+zip,application/zip,application/x-zip-compressed,application/octet-stream';

export type ImportKind = 'pdf' | 'archive' | 'pages' | 'processed' | 'unsupported';
export interface ImportSource {
  name: string;
  folder?: string;
  kind: ImportKind;
  files: File[];
}

export function importPath(file: File) {
  return (file.webkitRelativePath || file.name).replaceAll('\\', '/');
}

function folderPath(file: File) {
  const path = importPath(file);
  return path.substring(0, path.lastIndexOf('/'));
}

function stem(name: string) {
  return name.normalize('NFKC').replace(/\.(zip|cbz|epub|mokuro)$/i, '').toLowerCase();
}

function ignored(file: File) {
  return importPath(file).split('/').some((segment) => segment.startsWith('.') || segment === '__MACOSX');
}

function processedRoot(file: File) {
  const folder = folderPath(file);
  return /(?:^|\/)chapter_[^/]+$/i.test(folder) ? folder.substring(0, folder.lastIndexOf('/')) : folder;
}

/** Pair by local name first. Never break ties by selection order. */
function pairOpfs(sidecars: File[], sources: ImportSource[]) {
  const siblings = new Map<string, ImportSource[]>();
  const named = new Map<string, ImportSource[]>();
  const add = (index: Map<string, ImportSource[]>, key: string, source: ImportSource) => {
    if (!index.has(key)) index.set(key, []);
    index.get(key)!.push(source);
  };
  const key = (folder: string, name: string) => folder + '/' + name.normalize('NFKC').toLowerCase();
  for (const source of sources) {
    const folder = source.folder || '';
    add(siblings, folder, source);
    if (source.kind === 'pages' || source.kind === 'processed') {
      if (folder) {
        add(named, key(folder.substring(0, folder.lastIndexOf('/')), source.name), source);
        add(named, key(folder, source.name), source);
      }
    } else {
      add(named, key(folder, source.name.replace(/\.[^.]+$/, '')), source);
    }
  }
  const claims = new Map<ImportSource, File | null>();
  for (const file of sidecars) {
    const folder = folderPath(file);
    const name = file.name.slice(0, -4);
    const candidates = named.get(key(folder, name)) ??
      (/^(metadata|content|package)$/i.test(name) ? siblings.get(folder) : undefined);
    if (candidates?.length !== 1) continue;
    const [target] = candidates;
    claims.set(target, claims.has(target) ? null : file);
  }
  for (const [target, file] of claims) if (file) target.files.push(file);
}

/** Each document/archive is one comic. Loose pages belong to their nearest selected folder. */
export function splitComicSelection(list: ArrayLike<File>): ImportSource[] {
  const selection = Array.from(list).filter((file) => !ignored(file));
  const files = selection.filter((file) => !/\.opf$/i.test(file.name));
  const results: ImportSource[] = [];
  const used = new Set<File>();
  const order = new Map(files.map((file, index) => [file, index]));

  const processed = new Map<string, File[]>();
  for (const file of files) {
    if (!dataPattern.test(file.name)) continue;
    const root = processedRoot(file);
    if (!processed.has(root)) processed.set(root, []);
  }
  for (const file of files) {
    if (!imagePattern.test(file.name) && !dataPattern.test(file.name) && !sidecarPattern.test(file.name)) continue;
    const path = importPath(file);
    const roots = [...processed.keys()].filter((root) => root ? path.startsWith(root + '/') : !folderPath(file) || /^chapter_[^/]+\//i.test(path));
    const root = roots.sort((a, b) => b.length - a.length)[0];
    if (root === undefined) continue;
    processed.get(root)!.push(file);
    used.add(file);
  }
  for (const [folder, documents] of processed) {
    if (!documents.length) continue;
    results.push({ kind: 'processed', folder, files: documents, name: folder.split('/').pop() || documents[0].name });
  }

  const annotations = files.filter((file) => !used.has(file) && mokuroPattern.test(file.name));
  const archives = files.filter((file) => !used.has(file) && archivePattern.test(file.name));
  for (const file of files) {
    if (used.has(file)) continue;
    if (/\.pdf$/i.test(file.name)) {
      used.add(file);
      results.push({ kind: 'pdf', name: file.name, folder: folderPath(file), files: [file] });
    } else if (archivePattern.test(file.name)) {
      const folder = folderPath(file);
      const siblings = annotations.filter((other) => !used.has(other) && folderPath(other) === folder);
      const matching = siblings.find((other) => stem(other.name) === stem(file.name));
      const singlePair = siblings.length === 1 && archives.filter((other) => folderPath(other) === folder).length === 1
        && !files.some((other) => !used.has(other) && folderPath(other) === folder && imagePattern.test(other.name));
      const sibling = matching ?? (singlePair ? siblings[0] : undefined);
      used.add(file);
      if (sibling) used.add(sibling);
      results.push({ kind: 'archive', name: file.name, folder: folderPath(file), files: sibling ? [file, sibling] : [file] });
    }
  }

  const pageFolders = new Map<string, File[]>();
  for (const file of files) {
    if (used.has(file) || (!imagePattern.test(file.name) && !sidecarPattern.test(file.name) && !mokuroPattern.test(file.name))) continue;
    const folder = folderPath(file);
    const group = pageFolders.get(folder) ?? [];
    group.push(file);
    pageFolders.set(folder, group);
  }
  for (const [folder, group] of pageFolders) {
    const pages = group.filter((file) => imagePattern.test(file.name)).sort((a, b) => naturalCompareFilenames(a.name, b.name));
    if (!pages.length) continue;
    const sidecars = group.filter((file) => !imagePattern.test(file.name));
    const comicFiles = [...pages, ...sidecars];
    for (const file of comicFiles) used.add(file);
    results.push({ kind: 'pages', name: folder.split('/').pop() || pages[0].name, folder, files: comicFiles });
  }
  pairOpfs(selection.filter((file) => /\.opf$/i.test(file.name)), results);
  for (const file of files) {
    if (!used.has(file)) results.push({ kind: 'unsupported', name: file.name, folder: folderPath(file), files: [file] });
  }

  return results.sort((a, b) => Math.min(...a.files.map((file) => order.get(file) ?? Infinity)) - Math.min(...b.files.map((file) => order.get(file) ?? Infinity)));
}

const MAX_DROP_FILES = 25_000;

/** Collects file handles only. Page contents are opened when the item is processed. */
export async function readDroppedComics(transfer: DataTransfer): Promise<File[]> {
  const fallback = Array.from(transfer.files);
  const roots = Array.from(transfer.items).filter((item) => item.kind === 'file')
    .map((item) => item.webkitGetAsEntry?.()).filter((entry): entry is FileSystemEntry => Boolean(entry));
  if (!roots.length) return fallback;
  const result: File[] = [];
  const pending = roots.map((entry) => ({ entry, parent: '' }));
  for (let index = 0; index < pending.length; index += 1) {
    const { entry, parent } = pending[index];
    if (entry.name.startsWith('.') || entry.name === '__MACOSX') continue;
    if (entry.isDirectory) {
      const reader = (entry as FileSystemDirectoryEntry).createReader();
      for (;;) {
        const batch = await new Promise<FileSystemEntry[]>((resolve, reject) => reader.readEntries(resolve, reject));
        if (!batch.length) break;
        if (pending.length + batch.length > MAX_DROP_FILES) throw new RangeError('Too many files');
        pending.push(...batch.map((child) => ({ entry: child, parent: parent + entry.name + '/' })));
      }
    } else if (entry.isFile) {
      const file = await new Promise<File>((resolve, reject) => (entry as FileSystemFileEntry).file(resolve, reject));
      if (parent) Object.defineProperty(file, 'webkitRelativePath', { value: parent + file.name });
      result.push(file);
    }
  }
  return result;
}

export type ImportLibraryEntry = LibraryIdentificationEntry & { canReplace?: boolean };

export function importLibraryEntries(library: readonly SeriesEntry[]): ImportLibraryEntry[] {
  return library.filter((series) => !series.is_gallery && !series.is_community && series.source_type !== 'bundled').map((series) => ({
    id: series.series_slug,
    metadata: {
      title: series.english_title,
      author: series.original_author,
      language: series.language,
      ...series.identification?.metadata,
    },
    fingerprint: series.identification?.fingerprint,
    fingerprints: series.identification?.fingerprints,
    canReplace: series.source_type === 'uploaded',
  }));
}

export function editImportMetadata<K extends keyof ComicIdentificationMetadata>(
  details: StoredComicIdentification,
  field: K,
  value: ComicIdentificationMetadata[K],
): StoredComicIdentification {
  const metadata = { ...details.metadata };
  if (value === undefined || value === '') delete metadata[field];
  else metadata[field] = value;
  return {
    ...details, metadata,
    manual: [...new Set([...(details.manual ?? []), field])],
    provenance: { ...details.provenance, [field]: { source: 'manual', confidence: 1 } },
  };
}

/** Match completion can preserve an explicit deletion when reviewing metadata. */
export function editImportMetadataText<K extends 'title' | 'author' | 'series' | 'volume' | 'chapter' | 'description' | 'publisher' | 'isbn'>(
  details: StoredComicIdentification, field: K, value: string,
): StoredComicIdentification {
  return editImportMetadata(details, field, value || undefined);
}

export type DuplicateDecision = { kind: 'keep' | 'edition' } | { kind: 'replace' | 'metadata'; slug: string };

/** Editions receive a separate identity even when their titles and chapter numbers are the same. */
export function freeImportSlug(base: string, occupied: Iterable<string>): string {
  const used = new Set(occupied);
  if (!used.has(base)) return base;
  for (let number = 2; ; number += 1) {
    const suffix = `-${number}`;
    const next = base.slice(0, 60 - suffix.length).replace(/-+$/, '') + suffix;
    if (!used.has(next)) return next;
  }
}

export function importChapterNumber(details: StoredComicIdentification): number {
  const chapter = Number(details.metadata.chapter?.trim());
  return Number.isFinite(chapter) && chapter > 0 && chapter <= 9999 ? chapter : 1;
}

interface DuplicateQueueItem {
  id: number;
  details?: StoredComicIdentification;
  selected?: boolean;
  state?: string;
}

/** Earlier selected imports are potential duplicates even before any of them reach the library. */
export function duplicateReviewEntries(
  item: DuplicateQueueItem,
  items: readonly DuplicateQueueItem[],
  library: readonly LibraryIdentificationEntry[],
): LibraryIdentificationEntry[] {
  return [
    ...library,
    ...items.flatMap((candidate): LibraryIdentificationEntry[] => {
      if (candidate.id >= item.id || !candidate.details || !candidate.selected
        || candidate.state === 'failed' || candidate.state === 'skipped') return [];
      return [{
        id: 'queue:' + candidate.id,
        metadata: candidate.details.metadata,
        fingerprint: candidate.details.fingerprint,
        fingerprints: candidate.details.fingerprints,
      }];
    }),
  ];
}
