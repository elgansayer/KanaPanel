import { t } from '../i18n/messages';
import type { ImportItem } from '../components/useImportQueue';
import { findComicDuplicates, type StoredComicIdentification } from '../utils/identification';
import { importChapterNumber, importLibraryEntries } from '../utils/importQueue';
import { conversionFiles, importPageFiles, isUnprocessedImport, withPreparedComicImport } from '../utils/prepareComicImport';
import type { SeriesEntry } from '../types/reader';
import { DEVICE_PREFIX } from './devicePaths';
import { forReplacementEdition } from '../utils/comicEditions';
import { GUEST_PROFILE_ID } from '../utils/profileStorage';
import type { PreparedComic } from '../utils/processedComic';
import { groupUploadPages, hasPossibleDuplicateFiles, placeUploadedChapter, validVolume } from '../utils/uploadSuggestions';
import { chapterIdFor, comicSlug, type ComicMeta } from './comicImport';
import { findFreeDeviceComicSlug, IncompatibleReplacementLayout, savePlainComic, saveProcessedComic, replaceDeviceComic, savedDeviceImport, type SavedComic } from './comicStore';

export function requireImportDetails(item: ImportItem): StoredComicIdentification {
  if (!item.details?.metadata.title?.trim()) throw new Error(t('Enter a title.'));
  return item.details;
}

export function validateImportPages(item: ImportItem, confirmed: WeakSet<File[]>) {
  if (item.kind !== 'pages' || !isUnprocessedImport(item) || item.attempted?.includes('ai')) return;
  if (item.ai && groupUploadPages(item.files, (file) => file.webkitRelativePath || file.name).hasMixedChapters) {
    throw new Error(t('The selected pages may belong to different chapters. Choose pages for one chapter at a time when using AI.'));
  }
  if (hasPossibleDuplicateFiles(item.files) && !confirmed.has(item.files)) {
    confirmed.add(item.files);
    throw new Error(t('Some selected files may be duplicates. Submit again to keep them all.'));
  }
}

type SavedReplacement =
  | { kind: 'pages'; saved: SavedComic; undo: () => Promise<SavedComic> }
  | { kind: 'edition'; saved: SavedComic };

export async function applyDuplicateChoice(
  item: ImportItem,
  library: readonly SeriesEntry[],
  options: {
    profileId: string;
    update?: (slug: string, details: StoredComicIdentification) => Promise<void>;
    signal?: AbortSignal;
    onProgress?: (done: number, total: number) => void;
  },
): Promise<{ handled: boolean; replacement?: SavedReplacement }> {
  const details = requireImportDetails(item);
  const duplicates = findComicDuplicates({ metadata: details.metadata, fingerprint: details.fingerprint ?? '' }, importLibraryEntries(library));
  if (duplicates.length && !item.duplicate) throw new Error(t('Choose how to handle this duplicate.'));
  const decision = item.duplicate;
  if (decision?.kind !== 'metadata' && decision?.kind !== 'replace') return { handled: false };
  const candidate = duplicates.find(({ entry }) => entry.id === decision.slug);
  if (!candidate) throw new Error(t('This comic is no longer available.'));
  if (decision.kind === 'replace' && !candidate.exact) {
    const existing = library.find((comic) => comic.series_slug === decision.slug);
    if (!existing) throw new Error(t('This comic is no longer available.'));
    const chapterNumber = importChapterNumber(details);
    return withDeviceImportLock(options.profileId, options.signal, async () => {
      const prior = await savedDeviceImport(options.profileId, item.uploadSlug);
      if (prior) {
        if (prior.series.identification?.editionPreference?.previousSlug !== existing.series_slug ||
            prior.series.identification.fingerprint !== details.fingerprint) {
          throw new Error(t('This comic is no longer available.'));
        }
        return { handled: true, replacement: { kind: 'edition', saved: prior } };
      }
      if (library.some((entry) => entry.series_slug === item.uploadSlug)) throw new Error(t('This comic is no longer available.'));

      return withPreparedComicImport(item, details.metadata.title!, options, async (prepared) => {
        const volume = validVolume(details.metadata.volume);
        const comic = renumberImportedComic(prepared, chapterNumber, volume);
        if (options.profileId !== GUEST_PROFILE_ID && existing.manifest_url.startsWith(DEVICE_PREFIX) &&
            comic.chapters.every((chapter) => chapter.panels.every((panel) => panel.dialogues.length === 0))) {
          try {
            const replacement = await replaceDeviceComic(options.profileId, decision.slug, comic, details, options.signal);
            return { handled: true, replacement: { kind: 'pages', ...replacement } };
          } catch (error) {
            if (!(error instanceof IncompatibleReplacementLayout)) throw error;
          }
        }

        const identification = forReplacementEdition(existing, details, Date.now());
        const meta: ComicMeta = {
          slug: item.uploadSlug,
          title: identification.metadata.title || existing.english_title,
          author: identification.metadata.author || '',
          chapterNumber,
          volume,
          identification,
          sourceUrl: comic.sourceUrl,
          editionUploadToken: item.operationToken,
        };
        const saved = await saveProcessedComic(options.profileId, meta, comic, options.signal, options.onProgress);
        return { handled: true, replacement: { kind: 'edition', saved } };
      });
    });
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

export function renumberImportedComic<C extends PreparedComic>(comic: C, chapterNumber: number, volume?: number): C {
  if (comic.chapters.length !== 1 || comic.slug) return comic;
  const chapter = comic.chapters[0];
  const chapterId = chapterIdFor(chapterNumber, volume);
  if (chapter.chapter_id === chapterId && chapter.chapter_number === chapterNumber) return comic;
  return { ...comic, chapters: [{
    ...placeUploadedChapter(chapter, chapterNumber, volume),
    panels: chapter.panels.map((panel) => ({ ...panel, panel_id: panel.panel_id.replace(/^[^/]+?_p/, chapterId + '_p') })),
  }] };
}

interface DeviceImportOptions {
  library: readonly SeriesEntry[];
  signal?: AbortSignal;
  onProgress?: (done: number, total: number) => void;
  convert?: (meta: ComicMeta, files: File[]) => Promise<SavedComic>;
  recognize?: (files: File[], chapterNumber: number, volume?: number) => Promise<Pick<PreparedComic, 'chapters' | 'images'>>;
  accountId?: string;
}

let deviceImports: Promise<unknown> = Promise.resolve();

/** The slug lookup and first write must stay together, including in other browser tabs. */
function withDeviceImportLock<T>(profileId: string, signal: AbortSignal | undefined, write: () => Promise<T>) {
  if (typeof navigator !== 'undefined' && navigator.locks) {
    return navigator.locks.request(`kanapanel-import-${profileId}`, { signal }, write);
  }
  const result = deviceImports.then(write);
  deviceImports = result.catch(() => {});
  return result;
}

export function saveDeviceImport(profileId: string, item: ImportItem, options: DeviceImportOptions): Promise<SavedComic> {
  return withDeviceImportLock(profileId, options.signal, () => saveUnclaimedDeviceImport(profileId, item, options));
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
  const volume = validVolume(details.metadata.volume);
  const occupied = new Set(options.library.map((entry) => entry.series_slug));
  const loosePages = item.kind === 'pages' && isUnprocessedImport(item);
  signal?.throwIfAborted();
  const edition = item.duplicate?.kind === 'edition' && !details.metadata.edition ? { edition: t('Another edition') } : {};
  function metadataFor(slug: string, comic?: PreparedComic): ComicMeta {
    return {
      slug,
      title,
      author,
      chapterNumber,
      volume,
      sourceUrl: comic?.sourceUrl,
      identification: { ...details, metadata: { ...details.metadata, ...edition } },
    };
  }
  const freeSlug = (comic?: PreparedComic) =>
    findFreeDeviceComicSlug(profileId, options.accountId ?? importBaseSlug(details, comic?.slug), occupied, signal);
  if (item.ai) {
    if (!options.convert) throw new Error(t('Sign in with Google to use AI.'));
    const slug = options.accountId ?? item.uploadSlug;
    const existing = await savedDeviceImport(profileId, slug, item.operationToken);
    if (existing) return existing;
    if (occupied.has(slug)) throw new Error(t('This comic is no longer available.'));
    return options.convert({ ...metadataFor(slug), editionUploadToken: item.operationToken }, conversionFiles(item));
  }
  if (loosePages && options.recognize) {
    const meta = metadataFor(await freeSlug());
    const recognized = await options.recognize(importPageFiles(item), chapterNumber, volume);
    signal?.throwIfAborted();
    const comic: PreparedComic = { ...recognized, slug: meta.slug, title, author, sourceUrl: '' };
    return saveProcessedComic(profileId, meta, comic, signal, onProgress);
  }
  if (loosePages && groupUploadPages(item.files, (file) => file.webkitRelativePath || file.name).groups.length <= 1) {
    return savePlainComic(profileId, metadataFor(await freeSlug()), importPageFiles(item), signal, onProgress);
  }
  return withPreparedComicImport(item, title, options, async (comic) => {
    signal?.throwIfAborted();
    const slug = await freeSlug(comic);
    return saveProcessedComic(profileId, metadataFor(slug, comic), renumberImportedComic(comic, chapterNumber, volume), signal, onProgress);
  });
}
