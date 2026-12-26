import { Capacitor } from '@capacitor/core';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import type { ChapterData, SeriesEntry, SeriesManifest } from '../types/reader';
import type { ProcessedComic } from '../utils/processedComic';
import { getFirebaseAuthHeaders } from '../firebase';
import { GUEST_PROFILE_ID, resolveApiUrl } from '../utils/profileStorage';
import {
  buildPlainChapter,
  buildSeriesEntry,
  chapterIdFor,
  comicFolder,
  mergeChapterIntoManifest,
  rewritePanelImages,
  safeSegment,
  sortPages,
  type ComicMeta,
} from './comicImport';
import { DEVICE_PREFIX, setDeviceBase } from './devicePaths';
import {
  findProfileComics,
  moveProfileComics,
  readManifest,
  writeManifest,
  type ComicFiles,
  type FoundComics,
} from './profileComics';

const ROOT = 'comics';

export interface SavedComic {
  series: SeriesEntry;
  manifest: SeriesManifest;
  chapter: ChapterData;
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

async function saveChapter(profileId: string, meta: ComicMeta, chapter: ChapterData): Promise<SavedComic> {
  const folder = comicFolder(profileId, meta.slug);
  const dataRel = `${folder}/${safeSegment(chapter.chapter_id)}/data.json`;
  await writeText(dataRel, JSON.stringify(chapter));
  const manifest = mergeChapterIntoManifest(
    await readManifest(disk, folder).catch(() => null), // Adding the comic again repairs a damaged one
    meta,
    chapter,
    `${DEVICE_PREFIX}${dataRel}`
  );
  await writeManifest(disk, folder, manifest);
  return { series: buildSeriesEntry(profileId, meta, manifest), manifest, chapter };
}

/** Saves a changed chapter over its old copy. */
export function replaceChapter(chapter: ChapterData, dataUrl: string): Promise<void> {
  return inTurn(async () => {
    const dataRel = dataUrl.slice(DEVICE_PREFIX.length);
    // Deleted, or moved into the account, since the work on this chapter started
    if (!(await disk.exists(dataRel))) throw new Error('This chapter is no longer here. Open it again.');
    await writeText(dataRel, JSON.stringify(chapter));
    const folder = dataRel.split('/').slice(0, 2).join('/');
    const manifest = await readManifest(disk, folder);
    if (!manifest) return;
    await writeManifest(disk, folder, {
      ...manifest,
      chapters: manifest.chapters.map((c) =>
        c.chapter_id === chapter.chapter_id ? { ...c, panel_count: chapter.panels.length } : c
      ),
    });
  });
}

function extensionOf(name: string): string {
  const match = /\.(png|jpe?g|webp)(?:\?.*)?$/i.exec(name);
  return match ? match[1].toLowerCase() : 'jpg';
}

/** Saves picked page images as they are. Nothing leaves the device. */
export function savePlainComic(profileId: string, meta: ComicMeta, files: File[]): Promise<SavedComic> {
  return inTurn(async () => {
    const folder = `${comicFolder(profileId, meta.slug)}/${chapterIdFor(meta.chapterNumber)}`;
    const urls: string[] = [];
    for (const [i, file] of sortPages(files).entries()) {
      urls.push(await saveImage(folder, `page_${String(i + 1).padStart(3, '0')}.${extensionOf(file.name)}`, file));
    }
    return saveChapter(profileId, meta, buildPlainChapter(meta, urls));
  });
}

/** The server no longer has the converted pages. */
export class PagesGoneError extends Error {}

/** Downloads the converted pages, because the app deletes them from the server afterwards. */
export function saveConvertedComic(
  profileId: string,
  meta: ComicMeta,
  converted: ChapterData
): Promise<SavedComic> {
  return inTurn(async () => {
    const folder = `${comicFolder(profileId, meta.slug)}/${safeSegment(converted.chapter_id)}`;
    const saved = new Map<string, string>();
    const remote = [...new Set(converted.panels.map((p) => p.image_url))];
    for (const [i, url] of remote.entries()) {
      const res = await fetch(resolveApiUrl(url), { headers: await getFirebaseAuthHeaders() });
      if (res.status === 404) throw new PagesGoneError();
      if (!res.ok) throw new Error(`Could not download page ${i + 1} (${res.status}).`);
      const name = `page_${String(i + 1).padStart(3, '0')}.${extensionOf(url)}`;
      saved.set(url, await saveImage(folder, name, await res.blob()));
    }
    return saveChapter(profileId, meta, rewritePanelImages(converted, saved));
  });
}

/** Saves an already processed comic. Nothing leaves the device. Opens at the first added chapter. */
export function saveProcessedComic(
  profileId: string,
  meta: ComicMeta,
  comic: ProcessedComic
): Promise<SavedComic> {
  return inTurn(async () => {
    const results: SavedComic[] = [];
    for (const chapter of comic.chapters) {
      const folder = `${comicFolder(profileId, meta.slug)}/${safeSegment(chapter.chapter_id)}`;
      const saved = new Map<string, string>();
      for (const path of new Set(chapter.panels.map((p) => p.image_url))) {
        const bytes = comic.images.get(path);
        if (!bytes) throw new Error('A page image is missing.');
        const name = `page_${String(saved.size + 1).padStart(3, '0')}.${extensionOf(path)}`;
        saved.set(path, await saveImage(folder, name, new Blob([bytes])));
      }
      results.push(await saveChapter(profileId, meta, rewritePanelImages(chapter, saved)));
    }
    return { ...results[results.length - 1], chapter: results[0].chapter };
  });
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
