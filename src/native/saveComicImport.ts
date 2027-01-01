import { t } from '../i18n/messages';
import type { ImportItem } from '../components/useImportQueue';
import { findComicDuplicates, type StoredComicIdentification } from '../utils/identification';
import { freeImportSlug, importChapterNumber, importLibraryEntries } from '../utils/importQueue';
import { importPageFiles, isUnprocessedImport, prepareComicImport } from '../utils/prepareComicImport';
import type { SeriesEntry } from '../types/reader';
import type { ProcessedComic } from '../utils/processedComic';
import { chapterIdFor, comicSlug, type ComicMeta } from './comicImport';
import { findDeviceComics, savePlainComic, saveProcessedComic, type SavedComic } from './comicStore';

export function requireImportDetails(item: ImportItem): StoredComicIdentification {
  if (!item.details?.metadata.title?.trim()) throw new Error(t('Enter a title.'));
  return item.details;
}

export async function applyDuplicateChoice(
  item: ImportItem,
  library: readonly SeriesEntry[],
  update?: (slug: string, details: StoredComicIdentification) => Promise<void>,
) {
  const details = requireImportDetails(item);
  const duplicates = findComicDuplicates({ metadata: details.metadata, fingerprint: details.fingerprint ?? '' }, importLibraryEntries(library));
  if (duplicates.length && !item.duplicate) throw new Error(t('Choose how to handle this duplicate.'));
  const decision = item.duplicate;
  if (decision?.kind !== 'metadata' && decision?.kind !== 'replace') return false;
  const candidate = duplicates.find(({ entry }) => entry.id === decision.slug);
  if (!candidate || !update) throw new Error(t('This comic is no longer available.'));
  if (decision.kind === 'replace' && !candidate.exact) throw new Error(t('Choose a separate edition to keep reading data safe.'));
  // An exact copy keeps its existing pages and any subsequent AI, bookmark or note changes.
  // A metadata-only choice never records a fingerprint for pages that were not saved.
  const { fingerprint, fingerprints, manual, ...metadata } = details;
  const provenance = Object.fromEntries(Object.entries(details.provenance ?? {}).map(([field, evidence]) =>
    [field, evidence?.source === 'manual' ? { source: 'existing', confidence: 1 } : evidence]));
  await update(decision.slug, { ...metadata, provenance });
  return true;
}

export function importBaseSlug(details: StoredComicIdentification, suppliedSlug?: string) {
  const { title, volume, chapter } = details.metadata;
  return comicSlug(suppliedSlug || [title, volume && `v${volume}`, chapter && `ch${chapter}`].filter(Boolean).join(' '));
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

export async function saveDeviceImport(
  profileId: string,
  item: ImportItem,
  options: {
    library: readonly SeriesEntry[];
    signal?: AbortSignal;
    onProgress?: (done: number, total: number) => void;
    convert?: (meta: ComicMeta, files: File[]) => Promise<SavedComic>;
  },
): Promise<SavedComic> {
  const { signal, onProgress } = options;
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
    slug: freeImportSlug(importBaseSlug(details, comic?.slug), occupied),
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
