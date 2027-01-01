import { Capacitor } from '@capacitor/core';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import type { ChapterData, SeriesEntry, SeriesManifest } from '../types/reader';
import { readProcessedComicImage, type PreparedComic } from '../utils/processedComic';
import { studyImageUrls } from '../utils/offlineStudy';
import { cleanIdentification, identifyExistingDuplicate, mergeImportedIdentification, validCoverDataUrl, type StoredComicIdentification } from '../utils/libraryIdentification';
import { assertFirebaseAccount, getFirebaseAuthHeaders } from '../firebase';
import { getLastActiveProfileId, GUEST_PROFILE_ID, resolveApiUrl } from '../utils/profileStorage';
import {
  buildPlainChapter,
  buildSeriesEntry,
  comicFolder,
  imagesBeside,
  mergeChapterIntoManifest,
  rewritePanelImages,
  safeSegment,
  sortPages,
  type ComicManifest,
  type ComicMeta,
} from './comicImport';
import { DEVICE_PREFIX, resolveAppFileUrl, setDeviceBase } from './devicePaths';
import { isBrowserComicFile, readBrowserComicFile } from './browserComicFiles';
import {
  findFreeComicSlug,
  findProfileComics,
  moveProfileComics,
  readManifest,
  recoverProfileImports,
  writeManifest,
  type ComicFiles,
  type FoundComics,
} from './profileComics';
import { t } from '../i18n/messages';
import { matchingLocalLineText } from '../utils/localComicSearch';
import { replacementImages, withReplacementImages } from './comicReplacement';
import { changeEditionPreference } from '../utils/comicEditions';
import { sendImportUpload } from '../utils/importUploadClient';
import { importStagePrefix, markImportCommitted, recoverImportStage, registerActiveImport, writeImportJournal } from './importJournal';

const ROOT = 'comics';

export interface SavedComic {
  series: SeriesEntry;
  manifest: SeriesManifest;
  chapter: ChapterData;
  addedChapterIds?: string[];
  replaceAccountChapters?: boolean;
}

export interface DeviceTextSearchMatch {
  seriesSlug: string;
  seriesTitle: string;
  chapterId: string;
  chapterTitle: string;
  panelId: string;
  panelNumber: number;
  language: string;
  text: string;
}

export async function initComicStore(): Promise<void> {
  const { uri } = await Filesystem.getUri({ directory: Directory.Data, path: ROOT });
  setDeviceBase(Capacitor.convertFileSrc(uri));
  const profile = getLastActiveProfileId(window.localStorage);
  await inTurn(async () => {
    await recoverProfileImports(disk, profile);
    if (profile !== GUEST_PROFILE_ID) await recoverProfileImports(disk, GUEST_PROFILE_ID);
  }).catch(() => {});
}

function toBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read the image.'));
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
    reader.readAsDataURL(blob);
  });
}

export async function saveImage(folder: string, name: string, blob: Blob): Promise<string> {
  const rel = `${folder}/${name}`;
  await Filesystem.writeFile({
    directory: Directory.Data,
    path: `${ROOT}/${rel}`,
    data: Capacitor.isNativePlatform() ? await toBase64(blob) : blob,
    recursive: true,
  });
  return `${DEVICE_PREFIX}${rel}`;
}

async function writeText(rel: string, data: string): Promise<void> {
  await Filesystem.writeFile({
    directory: Directory.Data,
    path: `${ROOT}/${rel}`,
    data,
    encoding: Encoding.UTF8,
    recursive: true,
  });
}

const isMissing = (err: unknown) =>
  (err as { code?: string })?.code === 'OS-PLUG-FILE-0008' || /not exist/i.test((err as Error)?.message ?? '');

const disk: ComicFiles = {
  async exists(path) {
    try {
      await Filesystem.stat({ directory: Directory.Data, path: `${ROOT}/${path}` });
      return true;
    } catch (err) {
      if (isMissing(err)) return false;
      throw err; // Not knowing is not the same as missing, which can lead to a delete
    }
  },
  async list(folder) {
    const found = await Filesystem.readdir({ directory: Directory.Data, path: `${ROOT}/${folder}` });
    return found.files.map((f) => ({ name: f.name, isFolder: f.type === 'directory', modified: f.mtime }));
  },
  async read(path) {
    const { data } = await Filesystem.readFile({
      directory: Directory.Data,
      path: `${ROOT}/${path}`,
      encoding: Encoding.UTF8,
    });
    return String(data);
  },
  write: writeText,
  async makeFolder(path) {
    if (await disk.exists(path)) return;
    await Filesystem.mkdir({ directory: Directory.Data, path: `${ROOT}/${path}`, recursive: true });
  },
  async move(from, to) {
    await Filesystem.rename({ directory: Directory.Data, from: `${ROOT}/${from}`, to: `${ROOT}/${to}` });
  },
  async removeFolder(path) {
    await Filesystem.rmdir({ directory: Directory.Data, path: `${ROOT}/${path}`, recursive: true });
  },
};

let lastWork: Promise<unknown> = Promise.resolve();

/** Imports, moves and clean-ups change the same folders, so they run one after another. */
function inTurn<T>(work: () => Promise<T>): Promise<T> {
  const mine = lastWork.then(work, work);
  lastWork = mine.catch(() => {});
  return mine;
}

/** The comics that are saved on this device for a profile. */
export function findDeviceComics(profileId: string): Promise<FoundComics> {
  return inTurn(() => findProfileComics(disk, profileId));
}

export function findFreeDeviceComicSlug(
  profileId: string, base: string, occupied: ReadonlySet<string>, signal?: AbortSignal,
): Promise<string> {
  return inTurn(() => findFreeComicSlug(disk, profileId, base, occupied, signal));
}

/** Searches only chapter files in this profile's app-private storage. No query or comic text leaves the device. */
export async function searchDeviceComicText(profileId: string, query: string): Promise<DeviceTextSearchMatch[]> {
  const needle = query.normalize('NFKC').trim().toLocaleLowerCase();
  if (!needle) return [];
  const found = await findDeviceComics(profileId);
  const matches: DeviceTextSearchMatch[] = [];
  for (const series of found.series) {
    const manifest = found.manifests.get(series.series_slug);
    if (!manifest) continue;
    for (const summary of manifest.chapters) {
      if (!summary.data_url.startsWith(DEVICE_PREFIX)) continue;
      let chapter: ChapterData;
      try {
        chapter = JSON.parse(await disk.read(summary.data_url.slice(DEVICE_PREFIX.length))) as ChapterData;
      } catch {
        continue;
      }
      for (const [index, panel] of chapter.panels.entries()) {
        for (const line of panel.dialogues) {
          const text = matchingLocalLineText(line, needle);
          if (!text) continue;
          matches.push({
            seriesSlug: series.series_slug,
            seriesTitle: series.english_title || series.series_title,
            chapterId: chapter.chapter_id,
            chapterTitle: chapter.title,
            panelId: panel.panel_id,
            panelNumber: panel.page_number ?? panel.panel_index ?? index + 1,
            language: line.lang || 'ja',
            text,
          });
          if (matches.length >= 100) return matches;
        }
      }
    }
  }
  return matches;
}

/** Moves the comics added without an account into the account's folder. Returns the slugs that changed. */
export function moveGuestComics(profileId: string): Promise<string[]> {
  return inTurn(() => moveProfileComics(disk, GUEST_PROFILE_ID, profileId));
}

/** Saves a chapter's data and manifest entry through any ComicFiles disk. */
export async function saveChapterWith(
  files: ComicFiles,
  profileId: string,
  meta: ComicMeta,
  chapter: ChapterData
): Promise<SavedComic> {
  const folder = comicFolder(profileId, meta.slug);
  const dataRel = `${folder}/${safeSegment(chapter.chapter_id)}/data.json`;
  await files.write(dataRel, JSON.stringify(chapter));
  const manifest = mergeChapterIntoManifest(
    await readManifest(files, folder).catch(() => null), // Adding the comic again repairs a damaged one
    meta,
    chapter,
    `${DEVICE_PREFIX}${dataRel}`
  );
  await writeManifest(files, folder, manifest);
  return { series: buildSeriesEntry(profileId, meta, manifest), manifest, chapter };
}

async function withSavedCover(profileId: string, meta: ComicMeta): Promise<ComicMeta> {
  const { coverDataUrl, ...details } = meta.identification ?? {};
  const coverImageUrl = await storeCover(profileId, meta.slug, coverDataUrl).catch(() => undefined);
  return { ...meta, identification: cleanIdentification(details), coverImageUrl: coverImageUrl ?? meta.coverImageUrl };
}

async function storeCover(profileId: string, slug: string, dataUrl: string | undefined): Promise<string | undefined> {
  if (!validCoverDataUrl(dataUrl)) return;
  const media = /^data:image\/(jpeg|png|webp);base64,/.exec(dataUrl);
  if (!media) return;
  const bytes = Uint8Array.from(atob(dataUrl.slice(media[0].length)), (ch) => ch.charCodeAt(0));
  const revision = crypto.randomUUID().slice(0, 8);
  return saveImage(comicFolder(profileId, slug), `cover-${revision}.${media[1]}`, new Blob([bytes], { type: `image/${media[1]}` }));
}

/** Writes approved identification independently of page data, progress and conversion results. */
export function editDeviceIdentification(profileId: string, slug: string, update: StoredComicIdentification | undefined, previousCover?: string) {
  return inTurn(async () => {
    const identification = cleanIdentification(update);
    const folder = comicFolder(profileId, slug);
    const previous = await readManifest(disk, folder);
    if (!previous) throw new Error('Missing submission');
    const cover = await storeCover(profileId, slug, identification?.coverDataUrl);
    const { coverDataUrl: _cover, ...details } = identification ?? {};
    const root = `${DEVICE_PREFIX}${folder}/`;
    const restore = previousCover?.startsWith(root) && await disk.exists(previousCover.slice(DEVICE_PREFIX.length));
    const coverImageUrl = cover || (restore ? previousCover : '') || previous.cover_image_url || '';
    const clean = cleanIdentification(details);
    await writeManifest(disk, folder, { ...previous, cover_image_url: coverImageUrl, identification: clean });
    return { identification: clean, coverImageUrl };
  });
}

export function setDeviceEditionPreference(profileId: string, slug: string, preferred: boolean) {
  return inTurn(async () => {
    const folder = comicFolder(profileId, slug);
    const manifest = await readManifest(disk, folder);
    const current = cleanIdentification(manifest?.identification);
    if (!manifest || !current?.editionPreference) throw new Error(t('This comic is no longer available.'));
    const identification = changeEditionPreference(current, preferred)!;
    if (identification.editionPreference?.updatedAt !== current.editionPreference.updatedAt) {
      await writeManifest(disk, folder, { ...manifest, identification });
    }
    return identification;
  });
}

/** Saves a changed chapter over its old copy through any ComicFiles disk. */
export async function replaceChapterWith(files: ComicFiles, chapter: ChapterData, dataUrl: string): Promise<void> {
  const dataRel = dataUrl.slice(DEVICE_PREFIX.length);
  await files.write(dataRel, JSON.stringify(chapter));
  const folder = dataRel.split('/').slice(0, 2).join('/');
  const manifest = await readManifest(files, folder);
  if (!manifest) return;
  await writeManifest(files, folder, {
    ...manifest,
    chapters: manifest.chapters.map((c) =>
      c.chapter_id === chapter.chapter_id ? { ...c, panel_count: chapter.panels.length } : c
    ),
  });
}

/** Saves a changed chapter over its old copy. */
export function replaceChapter(chapter: ChapterData, dataUrl: string): Promise<void> {
  return inTurn(() => replaceChapterWith(disk, chapter, dataUrl));
}

function extensionOf(name: string): string {
  const match = /\.(png|jpe?g|webp)(?:\?.*)?$/i.exec(name);
  return match ? match[1].toLowerCase() : 'jpg';
}

function extensionForImage(path: string, image: Blob): string {
  return image.type === 'image/png' ? 'png' : image.type === 'image/webp' ? 'webp'
    : image.type === 'image/jpeg' ? 'jpg' : extensionOf(path);
}

interface ChapterImport {
  chapterId: string;
  prepare: (writePage: (name: string, image: Blob) => Promise<string>) => Promise<ChapterData>;
}

/** Prepare every chapter before touching existing pages, then publish the manifest last. */
export async function saveImportedChaptersWith(
  files: ComicFiles,
  writeImage: (folder: string, name: string, image: Blob) => Promise<unknown>,
  profileId: string,
  meta: ComicMeta,
  imports: readonly ChapterImport[],
  signal?: AbortSignal,
): Promise<SavedComic> {
  if (!imports.length) throw new Error(t('No comic chapters were found.'));
  const folder = comicFolder(profileId, meta.slug);
  const stage = folder + '/' + importStagePrefix + crypto.randomUUID();
  const chapters: ChapterData[] = [];
  let manifest = await readManifest(files, folder);
  const manifestPath = folder + '/manifest.json';
  const backupManifest = stage + '/previous-manifest.json';
  const release = registerActiveImport(files, stage);
  let swapping = false;
  try {
    const destinations = new Set<string>();
    for (const [index, entry] of imports.entries()) {
      signal?.throwIfAborted();
      const destination = `${folder}/${safeSegment(entry.chapterId)}`;
      if (destinations.has(destination)) throw new Error(t('The comic could not be added.'));
      destinations.add(destination);
      const pending = `${stage}/incoming-${index}`;
      const chapter = await entry.prepare(async (name, image) => {
        signal?.throwIfAborted();
        await writeImage(pending, name, image);
        return `${DEVICE_PREFIX}${destination}/${name}`;
      });
      await files.write(`${pending}/data.json`, JSON.stringify(chapter));
      if (manifest?.cover_image_url?.startsWith(`${DEVICE_PREFIX}${destination}/`)) {
        manifest = { ...manifest, cover_image_url: chapter.panels[0]?.image_url };
      }
      manifest = mergeChapterIntoManifest(manifest, meta, chapter, `${DEVICE_PREFIX}${destination}/data.json`);
      chapters.push(chapter);
    }
    if (!manifest) throw new Error(t('The comic could not be added.'));
    const stagedManifest = `${stage}/manifest.json`;
    await files.write(stagedManifest, JSON.stringify(manifest));
    const hadManifest = await files.exists(manifestPath);
    if (hadManifest) await files.write(backupManifest, await files.read(manifestPath));
    const swaps = await Promise.all([...destinations].map(async (destination) => ({
      id: destination.slice(folder.length + 1),
      hadOriginal: await files.exists(destination),
    })));
    signal?.throwIfAborted();
    await writeImportJournal(files, stage, { hadManifest, chapters: swaps });
    swapping = true;
    for (const [index, { id, hadOriginal }] of swaps.entries()) {
      const destination = folder + '/' + id;
      if (hadOriginal) await files.move(destination, stage + '/previous-' + index);
      await files.move(stage + '/incoming-' + index, destination);
    }
    await files.move(stagedManifest, manifestPath);
    await markImportCommitted(files, stage);
    await recoverImportStage(files, folder, stage).catch(() => {});
    return {
      series: buildSeriesEntry(profileId, meta, manifest),
      manifest,
      chapter: chapters[0],
      addedChapterIds: chapters.map((chapter) => chapter.chapter_id),
    };
  } catch (error) {
    try {
      if (swapping) await recoverImportStage(files, folder, stage);
      // Before swapping the temporary pages are the only files that can exist here.
      else if (await files.exists(stage)) await files.removeFolder(stage);
    } catch (restoreError) {
      // A restart will retry recovery. Keep the journal and any original files until then.
      console.error('Could not restore an interrupted comic replacement:', restoreError);
    }
    throw error;
  } finally {
    release();
  }
}

/** Saves picked page images as they are under staged paths. Nothing leaves the device. */
export function savePlainComic(
  profileId: string,
  meta: ComicMeta,
  files: File[],
  signal?: AbortSignal,
  progress?: (done: number, total: number) => void,
): Promise<SavedComic> {
  const images: PreparedComic['images'] = new Map();
  const paths = sortPages(files).map((file, index) => {
    const path = 'page_' + String(index + 1).padStart(4, '0') + '.' + extensionOf(file.name);
    images.set(path, async () => file);
    return path;
  });
  return saveProcessedComic(profileId, meta, {
    slug: meta.slug, title: meta.title, author: meta.author, sourceUrl: meta.sourceUrl ?? '',
    chapters: [buildPlainChapter(meta, paths)], images,
  }, signal, progress);
}

/** The server no longer has the converted pages. */
export class PagesGoneError extends Error {}

/** Downloads the converted pages, because the app deletes them from the server afterwards. */
export function saveConvertedComic(
  profileId: string,
  meta: ComicMeta,
  converted: ChapterData,
  account?: { uid: string; signal?: AbortSignal },
): Promise<SavedComic> {
  return inTurn(async () => {
    const savedMeta = await withSavedCover(profileId, meta);
    const signal = account?.signal;
    return saveImportedChaptersWith(disk, localImportImageWriter(signal), profileId, savedMeta, [{
      chapterId: converted.chapter_id,
      async prepare(writePage) {
        const saved = new Map<string, string>();
        const required = new Set(converted.panels.map((panel) => panel.image_url));
        const remote = studyImageUrls(converted).filter((url) => required.has(url) || /^\/data\//.test(url));
        for (const [i, url] of remote.entries()) {
          const headers = await getFirebaseAuthHeaders(account?.uid, signal);
          if (account) assertFirebaseAccount(account.uid, signal);
          const response = await fetch(resolveApiUrl(url), { headers, signal });
          if (account) assertFirebaseAccount(account.uid, signal);
          if (response.status === 404 && !required.has(url)) continue;
          if (response.status === 404) throw new PagesGoneError();
          if (!response.ok) throw new Error(t('Could not download page {pageNumber} ({status}).', { pageNumber: i + 1, status: response.status }));
          const name = `page_${String(i + 1).padStart(3, '0')}.${extensionOf(url)}`;
          saved.set(url, await writePage(name, await response.blob()));
        }
        if (account) assertFirebaseAccount(account.uid, signal);
        return rewritePanelImages(converted, saved);
      },
    }], signal);
  });
}

// Native filesystem calls carry Base64 across the bridge. Keep each bridge message under 1 MiB.
const IMAGE_WRITE_CHUNK = 768 * 1024;
function localImportImageWriter(signal?: AbortSignal): typeof saveImage {
  return async (folder, name, image) => {
    signal?.throwIfAborted();
    if (!Capacitor.isNativePlatform() || image.size <= IMAGE_WRITE_CHUNK) return saveImage(folder, name, image);
    const rel = `${folder}/${name}`;
    const options = { directory: Directory.Data, path: `${ROOT}/${rel}`, recursive: true };
    for (let start = 0; start < image.size; start += IMAGE_WRITE_CHUNK) {
      signal?.throwIfAborted();
      const data = await toBase64(image.slice(start, start + IMAGE_WRITE_CHUNK));
      signal?.throwIfAborted();
      if (start === 0) await Filesystem.writeFile({ ...options, data });
      else await Filesystem.appendFile({ ...options, data });
    }
    return DEVICE_PREFIX + rel;
  };
}

/** Saves an already processed comic. Nothing leaves the device. Opens at the first added chapter. */
export function saveProcessedComic(
  profileId: string,
  meta: ComicMeta,
  comic: PreparedComic,
  signal?: AbortSignal,
  progress?: (done: number, total: number) => void,
): Promise<SavedComic> {
  return inTurn(async () => {
    const savedMeta = await withSavedCover(profileId, meta);
    return saveProcessedComicWith(disk, localImportImageWriter(signal), profileId, savedMeta, comic, signal, progress);
  });
}

/** Reads and writes one page at a time, and publishes the comic after the whole import succeeds. */
export async function saveProcessedComicWith(
  files: ComicFiles,
  writeImage: typeof saveImage,
  profileId: string,
  meta: ComicMeta,
  comic: Pick<PreparedComic, 'chapters' | 'images'>,
  signal?: AbortSignal,
  progress?: (done: number, total: number) => void,
): Promise<SavedComic> {
  const total = comic.chapters.reduce((count, chapter) => count + studyImageUrls(chapter).length, 0);
  let completed = 0;
  return saveImportedChaptersWith(files, writeImage, profileId, meta, comic.chapters.map((chapter) => ({
    chapterId: chapter.chapter_id,
    async prepare(writePage) {
      const saved = new Map<string, string>();
      for (const path of studyImageUrls(chapter)) {
        const image = await readProcessedComicImage(comic, path, signal);
        if (!image) throw new Error('A page image is missing.');
        const name = `page_${String(saved.size + 1).padStart(3, '0')}.${extensionForImage(path, image)}`;
        saved.set(path, await writePage(name, image));
        completed++;
        if (completed === total || completed % 8 === 0) progress?.(completed, total);
      }
      return rewritePanelImages(chapter, saved);
    },
  })), signal);
}

/** A backed-up comic carries a small copy of a locally chosen cover. */
export async function deviceCoverForAccount(series: SeriesEntry): Promise<string | undefined> {
  const url = series.cover_image_url;
  const extension = /\/cover(?:-[\da-f]{8})?\.(jpeg|png|webp)$/.exec(url)?.[1];
  if (!url.startsWith(DEVICE_PREFIX) || !extension) return;
  const picture = isBrowserComicFile(url) ? await readBrowserComicFile(url) : await fetch(resolveAppFileUrl(url)!).then((res) => {
    if (!res.ok) throw new Error('Cover unavailable');
    return res.blob();
  });
  const data = `data:image/${extension};base64,${await toBase64(picture)}`;
  return validCoverDataUrl(data) ? data : undefined;
}

function replacementRef(url: string, comicPath: string) {
  if (!url.startsWith(`${DEVICE_PREFIX}${comicPath}/`)) throw new Error(t('This comic is no longer available.'));
  const rel = url.slice(DEVICE_PREFIX.length);
  if (!/^[\w.-]+(?:\/[\w.-]+)+$/.test(rel) || rel.split('/').some((part) => part === '.' || part === '..')) {
    throw new Error(t('This comic is no longer available.'));
  }
  return rel;
}

async function localChapter(url: string, comicPath: string): Promise<ChapterData> {
  return JSON.parse(await disk.read(replacementRef(url, comicPath))) as ChapterData;
}

async function localPicture(url: string, comicPath: string) {
  const path = replacementRef(url, comicPath);
  const { data } = await Filesystem.readFile({ directory: Directory.Data, path: `${ROOT}/${path}` });
  if (data instanceof Blob) return data;
  const encoded = data.includes(',') ? data.slice(data.indexOf(',') + 1) : data;
  return new Blob([Uint8Array.from(atob(encoded), (letter) => letter.charCodeAt(0))]);
}

async function replacementThumbnail(image: Blob) {
  const bitmap = await createImageBitmap(image);
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 24;
    canvas.height = 32;
    const context = canvas.getContext('2d');
    if (!context) return;
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return {
      ratio: bitmap.width / bitmap.height,
      pixels: context.getImageData(0, 0, canvas.width, canvas.height).data,
    };
  } finally {
    bitmap.close();
  }
}

/** Similar dimensions alone cannot establish that an old note still points to the same page. */
async function replacementPageMatches(previous: Blob, next: Blob) {
  const original = await replacementThumbnail(previous);
  const added = await replacementThumbnail(next);
  if (!original || !added || Math.abs(added.ratio / original.ratio - 1) > 0.03) return false;
  let difference = 0;
  let altered = 0;
  for (let i = 0; i < original.pixels.length; i += 4) {
    const delta = Math.max(
      Math.abs(original.pixels[i] - added.pixels[i]),
      Math.abs(original.pixels[i + 1] - added.pixels[i + 1]),
      Math.abs(original.pixels[i + 2] - added.pixels[i + 2]),
    );
    difference += delta;
    if (delta > 40) altered += 1;
  }
  const area = original.pixels.length / 4;
  return difference / area <= 18 && altered / area <= 0.08;
}

function fromReplacement(profileId: string, slug: string, manifest: ComicManifest, chapter: ChapterData): SavedComic {
  const title = manifest.english_title || manifest.series_title;
  const meta: ComicMeta = { slug, title, author: manifest.original_author || '', chapterNumber: chapter.chapter_number };
  return { series: buildSeriesEntry(profileId, meta, manifest), manifest, chapter };
}

export async function savedDeviceImport(profileId: string, slug: string, operationToken?: string): Promise<SavedComic | undefined> {
  const folder = comicFolder(profileId, slug);
  const manifest = await readManifest(disk, folder);
  if (!manifest) return;
  if (operationToken && manifest.editionUploadToken !== operationToken) throw new Error(t('This comic is no longer available.'));
  const first = manifest.chapters[0];
  if (!first) throw new Error(t('No comic chapters were found.'));
  return fromReplacement(profileId, slug, manifest, await localChapter(first.data_url, folder));
}

export function replacementIdentification(previous: ComicManifest, details: StoredComicIdentification) {
  const original = buildSeriesEntry('', { slug: '', title: previous.english_title || previous.series_title, author: '', chapterNumber: 0 }, previous);
  const approved = identifyExistingDuplicate(original, details).identification;
  return mergeImportedIdentification(approved, { metadata: {}, fingerprint: details.fingerprint, fingerprints: details.fingerprints });
}

export class IncompatibleReplacementLayout extends Error {}

/** Stages alternate pages under new file names and swaps the manifest only after every page is safe. */
export function replaceDeviceComic(
  profileId: string,
  slug: string,
  incoming: PreparedComic,
  details: StoredComicIdentification,
  signal?: AbortSignal,
): Promise<{ saved: SavedComic; undo: () => Promise<SavedComic> }> {
  return inTurn(async () => {
    const folder = comicFolder(profileId, slug);
    const previous = await readManifest(disk, folder);
    if (!previous) throw new Error(t('This comic is no longer available.'));
    const incompatible = () => new IncompatibleReplacementLayout();
    if (previous.chapters.length !== incoming.chapters.length) throw incompatible();
    const version = crypto.randomUUID();
    const replacements = new Map<string, { chapter: ChapterData; newData: string }>();
    const staged = `${folder}/replacement-${version}`;
    try {
      for (const summary of previous.chapters) {
        signal?.throwIfAborted();
        const old = await localChapter(summary.data_url, folder);
        const match = incoming.chapters.filter((chapter) => chapter.chapter_number === old.chapter_number);
        const images = match.length === 1 ? replacementImages(old, match[0]) : undefined;
        if (!images) throw incompatible();
        const destination = `${staged}/${safeSegment(old.chapter_id)}`;
        const rewrites = new Map<string, string>();
        for (const [oldUrl, newPath] of images) {
          signal?.throwIfAborted();
          const bitmap = await readProcessedComicImage(incoming, newPath, signal);
          if (!bitmap) throw incompatible();
          if (!await replacementPageMatches(await localPicture(oldUrl, folder), bitmap)) throw incompatible();
          const name = `page_${rewrites.size + 1}.${extensionOf(newPath)}`;
          rewrites.set(oldUrl, await saveImage(destination, name, bitmap));
        }
        const stored = withReplacementImages(old, rewrites);
        const data = `${destination}/data.json`;
        await disk.write(data, JSON.stringify(stored));
        replacements.set(summary.chapter_id, { chapter: stored, newData: DEVICE_PREFIX + data });
      }
      signal?.throwIfAborted();
      const identification = replacementIdentification(previous, details);
      const manifest: ComicManifest = {
        ...previous,
        identification,
        generated_at: new Date().toISOString(),
        pageReplacementId: version,
        chapters: previous.chapters.map((summary) => ({ ...summary, data_url: replacements.get(summary.chapter_id)!.newData })),
      };
      await disk.write(`${staged}/original-manifest.json`, JSON.stringify(previous));
      await writeManifest(disk, folder, manifest);
      const saved = fromReplacement(profileId, slug, manifest, replacements.values().next().value!.chapter);
      return {
        saved,
        undo: () => restoreDeviceComicPages(profileId, slug, version),
      };
    } catch (error) {
      // Staged files that are never linked by the manifest are safe to remove.
      const current = await readManifest(disk, folder).catch(() => undefined);
      if (current && !current.chapters.some((chapter) => chapter.data_url.startsWith(DEVICE_PREFIX + staged + '/'))) {
        if (await disk.exists(staged)) await disk.removeFolder(staged).catch(() => {});
      }
      throw error;
    }
  });
}

function removeFolder(rel: string): Promise<void> {
  return inTurn(async () => {
    if (await disk.exists(rel)) await disk.removeFolder(rel);
  });
}

/** Restores pages without losing compatible OCR edits made after the replacement, even after closing the app. */
export function restoreDeviceComicPages(profileId: string, slug: string, expectedVersion?: string): Promise<SavedComic> {
  return inTurn(async () => {
    const folder = comicFolder(profileId, slug);
    const current = await readManifest(disk, folder);
    const version = current?.pageReplacementId;
    const changed = () => new Error(t('This comic changed after replacement. Its earlier pages are still saved.'));
    if (!current || !version || !/^[a-f0-9-]{36}$/.test(version) || (expectedVersion && version !== expectedVersion)) throw changed();
    const staged = `${folder}/replacement-${version}`;
    const previous = JSON.parse(await disk.read(`${staged}/original-manifest.json`)) as ComicManifest;
    const originalSummaries = new Map(previous.chapters.map((summary) => [summary.chapter_id, summary]));
    const restored = new Map<string, ChapterData>();
    for (const summary of current.chapters) {
      const original = originalSummaries.get(summary.chapter_id);
      if (!original) continue;
      if (!summary.data_url.startsWith(DEVICE_PREFIX + staged + '/')) throw changed();
      const old = await localChapter(original.data_url, folder);
      const latest = await localChapter(summary.data_url, folder);
      const urls = new Map(old.panels.map((panel) => [panel.panel_id, panel.image_url]));
      if (latest.panels.length !== old.panels.length || latest.panels.some((panel) => !urls.has(panel.panel_id))) throw changed();
      const images = new Map(latest.panels.map((panel) => [panel.image_url, urls.get(panel.panel_id)!]));
      restored.set(summary.chapter_id, withReplacementImages(latest, images));
    }
    if (restored.size !== originalSummaries.size || !restored.size) throw changed();
    for (const [chapterId, chapter] of restored) {
      await disk.write(replacementRef(originalSummaries.get(chapterId)!.data_url, folder), JSON.stringify(chapter));
    }

    const identification = cleanIdentification(current.identification);
    const fingerprints = cleanIdentification(previous.identification);
    if (identification) {
      identification.fingerprint = fingerprints?.fingerprint;
      identification.fingerprints = fingerprints?.fingerprints;
    }
    const manifest: ComicManifest = {
      ...current,
      identification,
      pageReplacementId: previous.pageReplacementId,
      chapters: current.chapters.map((summary) => {
        const original = originalSummaries.get(summary.chapter_id);
        return original ? { ...summary, data_url: original.data_url } : summary;
      }),
    };
    await writeManifest(disk, folder, manifest);
    const first = restored.values().next().value!;
    return fromReplacement(profileId, slug, manifest, first);
  });
}

export function deleteComic(profileId: string, slug: string): Promise<void> {
  return removeFolder(comicFolder(profileId, slug));
}

export function deleteProfileComics(profileId: string): Promise<void> {
  return removeFolder(safeSegment(profileId));
}

/** Uploads the device copy through the same private upload endpoint as the website. */
export async function uploadDeviceComic(uid: string, comic: SavedComic, signal?: AbortSignal) {
  assertFirebaseAccount(uid, signal);
  const { series, manifest } = comic;
  const seriesSlug = `device-${series.series_slug}`;
  const operationToken = (manifest as ComicManifest).editionUploadToken;
  const send = async () => {
    const form = new FormData();
    const paths: string[] = [];
    form.set('seriesSlug', seriesSlug);
    if (operationToken) {
      form.set('createOnly', '1');
      form.set('operationToken', operationToken);
    }
    form.set('englishTitle', series.english_title);
    form.set('originalAuthor', series.original_author ?? '');
    form.set('startUrl', series.start_url);
    form.set('replaceChapters', String(Boolean(comic.replaceAccountChapters)));

    const append = (path: string, blob: Blob) => {
      paths.push(path);
      form.append('files', blob, path.slice(path.lastIndexOf('/') + 1));
    };
    const chapterIds = comic.addedChapterIds && new Set(comic.addedChapterIds);
    for (const summary of manifest.chapters) {
      if (chapterIds && !chapterIds.has(summary.chapter_id)) continue;
      assertFirebaseAccount(uid, signal);
      const url = summary.data_url;
      if (!url?.startsWith(DEVICE_PREFIX)) throw new Error(t('Upload failed.'));
      const chapter = imagesBeside(url, JSON.parse(await disk.read(url.slice(DEVICE_PREFIX.length))) as ChapterData);
      const pictures = new Map<string, string>();
      const required = new Set(chapter.panels.map((panel) => panel.image_url));
      for (const imageUrl of studyImageUrls(chapter)) {
        const local = resolveAppFileUrl(imageUrl);
        if (!local && !required.has(imageUrl)) continue;
        if (!local) throw new Error(t('Upload failed.'));
        const name = `page_${paths.length + 1}.${extensionOf(imageUrl)}`;
        const image = isBrowserComicFile(imageUrl) ? await readBrowserComicFile(imageUrl) : await fetch(local).then((response) => {
          if (!response.ok) throw new Error(t('Upload failed.'));
          return response.blob();
        });
        append(`${chapter.chapter_id}/${name}`, image);
        pictures.set(imageUrl, name);
      }
      const data = rewritePanelImages(chapter, pictures);
      append(`${chapter.chapter_id}/data.json`, new Blob([JSON.stringify(data)], { type: 'application/json' }));
    }
    form.set('relativePaths', JSON.stringify(paths));

    const headers = await getFirebaseAuthHeaders(uid, signal);
    assertFirebaseAccount(uid, signal);
    return fetch(resolveApiUrl('/api/upload/processed'), {
      method: 'POST',
      headers,
      body: form,
      signal,
    });
  };
  const response = operationToken
    ? await sendImportUpload({ seriesSlug, operationToken, kind: 'processed' }, uid,
      signal ?? new AbortController().signal, true, send)
    : await send();
  assertFirebaseAccount(uid, signal);
  if (!response.ok) throw new Error(`Comic upload failed (${response.status}).`);
  return response.json() as Promise<{
    manifestUrl: string;
    coverImageUrl: string;
    chapters: (ChapterData & { data_url: string })[];
  }>;
}
