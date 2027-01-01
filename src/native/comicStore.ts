import { Capacitor } from '@capacitor/core';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import type { ChapterData, SeriesEntry, SeriesManifest } from '../types/reader';
import type { ProcessedComic } from '../utils/processedComic';
import { auth, getFirebaseAuthHeaders } from '../firebase';
import { GUEST_PROFILE_ID, resolveApiUrl } from '../utils/profileStorage';
import {
  buildPlainChapter,
  buildSeriesEntry,
  chapterIdFor,
  comicFolder,
  imagesBeside,
  mergeChapterIntoManifest,
  rewritePanelImages,
  safeSegment,
  sortPages,
  type ComicMeta,
} from './comicImport';
import { DEVICE_PREFIX, resolveAppFileUrl, setDeviceBase } from './devicePaths';
import {
  findProfileComics,
  moveProfileComics,
  readManifest,
  writeManifest,
  type ComicFiles,
  type FoundComics,
} from './profileComics';
import { t } from '../i18n/messages';

const ROOT = 'comics';

export interface SavedComic {
  series: SeriesEntry;
  manifest: SeriesManifest;
  chapter: ChapterData;
  addedChapterIds?: string[];
  replaceAccountChapters?: boolean;
}

export async function initComicStore(): Promise<void> {
  const { uri } = await Filesystem.getUri({ directory: Directory.Data, path: ROOT });
  setDeviceBase(Capacitor.convertFileSrc(uri));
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
    data: await toBase64(blob),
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
): Promise<SavedComic> {
  if (!imports.length) throw new Error(t('Choose the comic file first.'));
  const folder = comicFolder(profileId, meta.slug);
  const stage = `${folder}/.import-${crypto.randomUUID()}`;
  const chapters: ChapterData[] = [];
  const published: Array<{ destination: string; backup: string; movedPrevious: boolean; incomingAttempted: boolean }> = [];
  let cleanup = true;
  let manifest = await readManifest(files, folder);
  const manifestPath = `${folder}/manifest.json`;
  const backupManifest = `${stage}/previous-manifest.json`;
  let manifestAttempted = false;
  let hadManifest = false;
  try {
    const destinations = new Set<string>();
    for (const [index, entry] of imports.entries()) {
      const destination = `${folder}/${safeSegment(entry.chapterId)}`;
      if (destinations.has(destination)) throw new Error(t('Fix the missing or duplicate pages before adding this comic.'));
      destinations.add(destination);
      const pending = `${stage}/incoming-${index}`;
      const chapter = await entry.prepare(async (name, image) => {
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
    hadManifest = await files.exists(manifestPath);
    if (hadManifest) await files.write(backupManifest, await files.read(manifestPath));

    for (const [index, destination] of [...destinations].entries()) {
      const backup = `${stage}/previous-${index}`;
      const swap = { destination, backup, movedPrevious: false, incomingAttempted: false };
      published.push(swap);
      if (await files.exists(destination)) {
        try {
          await files.move(destination, backup);
        } catch (error) {
          if (await files.exists(backup)) cleanup = false;
          throw error;
        }
        swap.movedPrevious = true;
      }
      swap.incomingAttempted = true;
      await files.move(`${stage}/incoming-${index}`, destination);
    }
    manifestAttempted = true;
    await files.move(stagedManifest, manifestPath);
    return {
      series: buildSeriesEntry(profileId, meta, manifest),
      manifest,
      chapter: chapters[0],
      addedChapterIds: chapters.map((chapter) => chapter.chapter_id),
    };
  } catch (error) {
    try {
      for (const { destination, backup, movedPrevious, incomingAttempted } of published.reverse()) {
        if (incomingAttempted && await files.exists(destination)) await files.removeFolder(destination);
        if (movedPrevious) await files.move(backup, destination);
      }
      if (manifestAttempted && hadManifest) await files.move(backupManifest, manifestPath);
      else if (manifestAttempted && await files.exists(manifestPath)) {
        await files.move(manifestPath, `${stage}/interrupted-manifest.json`);
      }
    } catch (restoreError) {
      cleanup = false; // Preserve the only remaining copy if the filesystem will not let us move it back.
      console.error('Could not restore an interrupted comic replacement:', restoreError);
    }
    throw error;
  } finally {
    if (cleanup) await files.removeFolder(stage).catch(() => {});
  }
}

/** Saves picked page images as they are. Nothing leaves the device. */
export function savePlainComic(profileId: string, meta: ComicMeta, files: File[]): Promise<SavedComic> {
  return inTurn(() => saveImportedChaptersWith(disk, saveImage, profileId, meta, [{
    chapterId: chapterIdFor(meta.chapterNumber, meta.volume),
    async prepare(writePage) {
      const urls: string[] = [];
      for (const [i, file] of sortPages(files).entries()) {
        urls.push(await writePage(`page_${String(i + 1).padStart(3, '0')}.${extensionOf(file.name)}`, file));
      }
      return buildPlainChapter(meta, urls);
    },
  }]));
}

/** The server no longer has the converted pages. */
export class PagesGoneError extends Error {}

/** Downloads the converted pages, because the app deletes them from the server afterwards. */
export function saveConvertedComic(
  profileId: string,
  meta: ComicMeta,
  converted: ChapterData
): Promise<SavedComic> {
  return inTurn(() => saveImportedChaptersWith(disk, saveImage, profileId, meta, [{
    chapterId: converted.chapter_id,
    async prepare(writePage) {
      const saved = new Map<string, string>();
      const remote = [...new Set(converted.panels.map((p) => p.image_url))];
      for (const [i, url] of remote.entries()) {
        const res = await fetch(resolveApiUrl(url), { headers: await getFirebaseAuthHeaders() });
        if (res.status === 404) throw new PagesGoneError();
        if (!res.ok) throw new Error(t('Could not download page {pageNumber} ({status}).', { pageNumber: i + 1, status: res.status }));
        const name = `page_${String(i + 1).padStart(3, '0')}.${extensionOf(url)}`;
        saved.set(url, await writePage(name, await res.blob()));
      }
      return rewritePanelImages(converted, saved);
    },
  }]));
}

/** Saves an already processed comic. Nothing leaves the device. Opens at the first added chapter. */
export function saveProcessedComic(
  profileId: string,
  meta: ComicMeta,
  comic: ProcessedComic
): Promise<SavedComic> {
  return inTurn(() => saveImportedChaptersWith(disk, saveImage, profileId, meta, comic.chapters.map((chapter) => ({
    chapterId: chapter.chapter_id,
    async prepare(writePage) {
      const saved = new Map<string, string>();
      for (const path of new Set(chapter.panels.map((p) => p.image_url))) {
        const bytes = comic.images.get(path);
        if (!bytes) throw new Error('A page image is missing.');
        const name = `page_${String(saved.size + 1).padStart(3, '0')}.${extensionOf(path)}`;
        saved.set(path, await writePage(name, new Blob([bytes])));
      }
      return rewritePanelImages(chapter, saved);
    },
  }))));
}

function removeFolder(rel: string): Promise<void> {
  return inTurn(async () => {
    if (await disk.exists(rel)) await disk.removeFolder(rel);
  });
}

export function deleteComic(profileId: string, slug: string): Promise<void> {
  return removeFolder(comicFolder(profileId, slug));
}

export function deleteProfileComics(profileId: string): Promise<void> {
  return removeFolder(safeSegment(profileId));
}

/** Uploads the device copy through the same private upload endpoint as the website. */
export async function uploadDeviceComic(uid: string, comic: SavedComic) {
  const { series, manifest } = comic;
  const form = new FormData();
  const paths: string[] = [];
  form.set('seriesSlug', `device-${series.series_slug}`);
  form.set('englishTitle', series.english_title);
  form.set('originalAuthor', series.original_author ?? '');
  form.set('startUrl', series.start_url);
  form.set('replaceChapters', String(Boolean(comic.replaceAccountChapters)));

  const append = (path: string, blob: Blob) => {
    paths.push(path);
    form.append('files', blob, path.slice(path.lastIndexOf('/') + 1));
  };
  const addedChapterIds = new Set(comic.addedChapterIds ?? [comic.chapter.chapter_id]);
  for (const summary of manifest.chapters.filter((item) => addedChapterIds.has(item.chapter_id))) {
    const url = summary.data_url;
    if (!url?.startsWith(DEVICE_PREFIX)) throw new Error(t('Upload failed.'));
    const chapter = imagesBeside(url, JSON.parse(await disk.read(url.slice(DEVICE_PREFIX.length))) as ChapterData);
    const pictures = new Map<string, string>();
    for (const { image_url } of chapter.panels) {
      if (pictures.has(image_url)) continue;
      const local = resolveAppFileUrl(image_url);
      if (!local) throw new Error(t('Upload failed.'));
      const response = await fetch(local);
      if (!response.ok) throw new Error(t('Upload failed.'));
      const name = `page_${paths.length + 1}.${extensionOf(image_url)}`;
      append(`${chapter.chapter_id}/${name}`, await response.blob());
      pictures.set(image_url, name);
    }
    const data = rewritePanelImages(chapter, pictures);
    append(`${chapter.chapter_id}/data.json`, new Blob([JSON.stringify(data)], { type: 'application/json' }));
  }
  form.set('relativePaths', JSON.stringify(paths));

  const current = auth.currentUser;
  if (current?.uid !== uid) throw new Error(t('Upload failed.'));
  const token = await current.getIdToken();
  const response = await fetch(resolveApiUrl('/api/upload/processed'), {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: form,
  });
  if (!response.ok) throw new Error(`Comic upload failed (${response.status}).`);
  return response.json() as Promise<{
    manifestUrl: string;
    coverImageUrl: string;
    chapters: (ChapterData & { data_url: string })[];
  }>;
}
