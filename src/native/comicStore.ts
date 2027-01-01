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
import { matchingLocalLineText } from '../utils/localComicSearch';

const ROOT = 'comics';

export interface SavedComic {
  series: SeriesEntry;
  manifest: SeriesManifest;
  chapter: ChapterData;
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

async function saveChapter(profileId: string, meta: ComicMeta, chapter: ChapterData): Promise<SavedComic> {
  return saveChapterWith(disk, profileId, meta, chapter);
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
      if (!res.ok) throw new Error(t('Could not download page {pageNumber} ({status}).', { pageNumber: i + 1, status: res.status }));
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

/** Uploads the device copy through the same private upload endpoint as the website. */
export async function uploadDeviceComic(uid: string, comic: SavedComic) {
  const { series, manifest } = comic;
  const form = new FormData();
  const paths: string[] = [];
  form.set('seriesSlug', `device-${series.series_slug}`);
  form.set('englishTitle', series.english_title);
  form.set('originalAuthor', series.original_author ?? '');
  form.set('startUrl', series.start_url);

  const append = (path: string, blob: Blob) => {
    paths.push(path);
    form.append('files', blob, path.slice(path.lastIndexOf('/') + 1));
  };
  for (const summary of manifest.chapters) {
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
