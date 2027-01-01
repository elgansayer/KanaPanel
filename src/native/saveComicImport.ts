import { t } from '../i18n/messages';
import type { ImportItem } from '../components/useImportQueue';
import { findComicDuplicates, type StoredComicIdentification } from '../utils/identification';
import { freeImportSlug, importChapterNumber, importLibraryEntries } from '../utils/importQueue';
import { importPageFiles, isUnprocessedImport, prepareComicImport } from '../utils/prepareComicImport';
import type { SeriesEntry } from '../types/reader';
import { DEVICE_PREFIX } from './devicePaths';
import type { ProcessedComic } from '../utils/processedComic';
import { chapterIdFor, comicSlug, type ComicMeta } from './comicImport';
import { findDeviceComics, savePlainComic, saveProcessedComic, replaceDeviceComic, type SavedComic } from './comicStore';

export function requireImportDetails(item: ImportItem): StoredComicIdentification {
  if (!item.details?.metadata.title?.trim()) throw new Error(t('Enter a title.'));
  return item.details;
}

export async function applyDuplicateChoice(
  item: ImportItem,
  library: readonly SeriesEntry[],
  options: {
    profileId: string;
    update?: (slug: string, details: StoredComicIdentification) => Promise<void>;
    signal?: AbortSignal;
    onProgress?: (done: number, total: number) => void;
  },
): Promise<{ handled: boolean; replacement?: Awaited<ReturnType<typeof replaceDeviceComic>> }> {
  const details = requireImportDetails(item);
  const duplicates = findComicDuplicates({ metadata: details.metadata, fingerprint: details.fingerprint ?? '' }, importLibraryEntries(library));
  if (duplicates.length && !item.duplicate) throw new Error(t('Choose how to handle this duplicate.'));
  const decision = item.duplicate;
  if (decision?.kind !== 'metadata' && decision?.kind !== 'replace') return { handled: false };
  const candidate = duplicates.find(({ entry }) => entry.id === decision.slug);
  if (!candidate) throw new Error(t('This comic is no longer available.'));
  if (decision.kind === 'replace' && !candidate.exact) {
    const existing = library.find((comic) => comic.series_slug === decision.slug);
    if (!existing?.manifest_url.startsWith(DEVICE_PREFIX)) {
      throw new Error(t('Open a copy on this device before replacing its pages.'));
    }
    const chapterNumber = importChapterNumber(details);
    const comic = renumberImportedComic(await prepareComicImport(item, details.metadata.title!, options), chapterNumber);
    return {
      handled: true,
      replacement: await replaceDeviceComic(options.profileId, decision.slug, comic, details, options.signal),
    };
  }
  if (!options.update) throw new Error(t('This comic is no longer available.'));
  // An exact copy keeps its existing pages and any subsequent AI, bookmark or note changes.
  // A metadata-only choice never records a fingerprint for pages that were not saved.
  const { fingerprint, fingerprints, manual, ...metadata } = details;
  const provenance = Object.fromEntries(Object.entries(details.provenance ?? {}).map(([field, evidence]) =>
    [field, evidence?.source === 'manual' ? { source: 'existing', confidence: 1 } : evidence]));
  await options.update(decision.slug, { ...metadata, provenance });
  return { handled: true };
}

export function importBaseSlug(details: StoredComicIdentification, suppliedSlug?: string) {
  const { title, volume, chapter } = details.metadata;
  return comicSlug(suppliedSlug || [title, volume && `v${volume}`, chapter && chapter !== '1' && `ch${chapter}`].filter(Boolean).join(' '));
}

export function renumberImportedComic(comic: ProcessedComic, chapterNumber: number): ProcessedComic {
  if (comic.chapters.length !== 1 || comic.slug || chapterNumber === comic.chapters[0].chapter_number) return comic;
  const chapter = comic.chapters[0];
  const chapterId = chapterIdFor(chapterNumber);
  return { ...comic, chapters: [{
    ...chapter,
    chapter_id: chapterId,
    chapter_number: chapterNumber,
    title: t('Chapter {chapterNumber}', { chapterNumber }),
    panels: chapter.panels.map((panel) => ({ ...panel, panel_id: panel.panel_id.replace(/^[^/]+?_p/, chapterId + '_p') })),
  }] };
}

interface DeviceImportOptions {
  library: readonly SeriesEntry[];
  signal?: AbortSignal;
  onProgress?: (done: number, total: number) => void;
  convert?: (meta: ComicMeta, files: File[]) => Promise<SavedComic>;
  accountId?: string;
}

let deviceImports: Promise<unknown> = Promise.resolve();

/** The slug lookup and first write must stay together, including in other browser tabs. */
export function saveDeviceImport(profileId: string, item: ImportItem, options: DeviceImportOptions): Promise<SavedComic> {
  const write = () => saveUnclaimedDeviceImport(profileId, item, options);
  if (typeof navigator !== 'undefined' && navigator.locks) {
    return navigator.locks.request(`kanapanel-import-${profileId}`, { signal: options.signal }, write);
  }
  const result = deviceImports.then(write);
  deviceImports = result.catch(() => {});
  return result;
}

async function saveUnclaimedDeviceImport(
  profileId: string,
  item: ImportItem,
  options: DeviceImportOptions,
): Promise<SavedComic> {
  const { signal, onProgress } = options;
  signal?.throwIfAborted();
  const details = requireImportDetails(item);
  const title = details.metadata.title!.trim().slice(0, 160);
  const author = details.metadata.author?.trim().slice(0, 160) ?? '';
  const chapterNumber = importChapterNumber(details);
  const { manifests } = await findDeviceComics(profileId);
  const occupied = [...manifests.keys(), ...options.library.map((entry) => entry.series_slug)];
  const loosePages = item.kind === 'pages' && isUnprocessedImport(item);
  const comic = item.ai || loosePages ? undefined : await prepareComicImport(item, title, { signal, onProgress });
  signal?.throwIfAborted();
  const edition = item.duplicate?.kind === 'edition' && !details.metadata.edition ? { edition: t('Another edition') } : {};
  const meta: ComicMeta = {
    slug: freeImportSlug(options.accountId ?? importBaseSlug(details, comic?.slug), occupied),
    title,
    author,
    chapterNumber,
    sourceUrl: comic?.sourceUrl,
    identification: { ...details, metadata: { ...details.metadata, ...edition } },
  };
  if (item.ai) {
    if (!options.convert) throw new Error(t('Sign in with Google to use AI.'));
    return options.convert(meta, loosePages ? importPageFiles(item) : item.files);
  }
  if (loosePages) {
    return savePlainComic(profileId, meta, importPageFiles(item));
  }
  return saveProcessedComic(profileId, meta, renumberImportedComic(comic!, chapterNumber));
}
