import { Capacitor } from '@capacitor/core';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import type { ChapterData, SeriesEntry, SeriesManifest } from '../types/reader';
import type { ProcessedComic } from '../utils/processedComic';
import { getFirebaseAuthHeaders } from '../firebase';
import { resolveApiUrl } from '../utils/profileStorage';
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

async function writeJson(rel: string, value: unknown): Promise<void> {
  await Filesystem.writeFile({
    directory: Directory.Data,
    path: `${ROOT}/${rel}`,
    data: JSON.stringify(value),
    encoding: Encoding.UTF8,
    recursive: true,
  });
}

async function readManifest(folder: string): Promise<SeriesManifest | null> {
  try {
    const { data } = await Filesystem.readFile({
      directory: Directory.Data,
      path: `${ROOT}/${folder}/manifest.json`,
      encoding: Encoding.UTF8,
    });
    return JSON.parse(String(data)) as SeriesManifest;
  } catch {
    return null; // First chapter of this comic.
  }
}

async function saveChapter(profileId: string, meta: ComicMeta, chapter: ChapterData): Promise<SavedComic> {
  const folder = comicFolder(profileId, meta.slug);
  const dataRel = `${folder}/${safeSegment(chapter.chapter_id)}/data.json`;
  await writeJson(dataRel, chapter);
  const manifest = mergeChapterIntoManifest(
    await readManifest(folder),
    meta,
    chapter,
    `${DEVICE_PREFIX}${dataRel}`
  );
  await writeJson(`${folder}/manifest.json`, manifest);
  return { series: buildSeriesEntry(profileId, meta, manifest), manifest, chapter };
}

/** Saves a changed chapter over its old copy. */
export async function replaceChapter(chapter: ChapterData, dataUrl: string): Promise<void> {
  const dataRel = dataUrl.slice(DEVICE_PREFIX.length);
  await writeJson(dataRel, chapter);
  const folder = dataRel.split('/').slice(0, 2).join('/');
  const manifest = await readManifest(folder);
  if (!manifest) return;
  await writeJson(`${folder}/manifest.json`, {
    ...manifest,
    chapters: manifest.chapters.map((c) =>
      c.chapter_id === chapter.chapter_id ? { ...c, panel_count: chapter.panels.length } : c
    ),
  });
}

function extensionOf(name: string): string {
  const match = /\.(png|jpe?g|webp)(?:\?.*)?$/i.exec(name);
  return match ? match[1].toLowerCase() : 'jpg';
}

/** Saves picked page images as they are. Nothing leaves the device. */
export async function savePlainComic(profileId: string, meta: ComicMeta, files: File[]): Promise<SavedComic> {
  const folder = `${comicFolder(profileId, meta.slug)}/${chapterIdFor(meta.chapterNumber)}`;
  const urls: string[] = [];
  for (const [i, file] of sortPages(files).entries()) {
    urls.push(await saveImage(folder, `page_${String(i + 1).padStart(3, '0')}.${extensionOf(file.name)}`, file));
  }
  return saveChapter(profileId, meta, buildPlainChapter(meta, urls));
}

/** Downloads the converted pages, because the app deletes them from the server afterwards. */
export async function saveConvertedComic(
  profileId: string,
  meta: ComicMeta,
  converted: ChapterData
): Promise<SavedComic> {
  const folder = `${comicFolder(profileId, meta.slug)}/${safeSegment(converted.chapter_id)}`;
  const saved = new Map<string, string>();
  const remote = [...new Set(converted.panels.map((p) => p.image_url))];
  for (const [i, url] of remote.entries()) {
    const res = await fetch(resolveApiUrl(url), { headers: await getFirebaseAuthHeaders() });
    if (!res.ok) throw new Error(`Could not download page ${i + 1} (${res.status}).`);
    const name = `page_${String(i + 1).padStart(3, '0')}.${extensionOf(url)}`;
    saved.set(url, await saveImage(folder, name, await res.blob()));
  }
  return saveChapter(profileId, meta, rewritePanelImages(converted, saved));
}

/** Saves an already processed comic. Nothing leaves the device. Opens at the first added chapter. */
export async function saveProcessedComic(
  profileId: string,
  meta: ComicMeta,
  comic: ProcessedComic
): Promise<SavedComic> {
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
}

async function removeFolder(rel: string): Promise<void> {
  const path = `${ROOT}/${rel}`;
  try {
    await Filesystem.stat({ directory: Directory.Data, path });
  } catch {
    return; // Nothing saved.
  }
  await Filesystem.rmdir({ directory: Directory.Data, path, recursive: true });
}

export function deleteComic(profileId: string, slug: string): Promise<void> {
  return removeFolder(comicFolder(profileId, slug));
}

export function deleteProfileComics(profileId: string): Promise<void> {
  return removeFolder(safeSegment(profileId));
}
