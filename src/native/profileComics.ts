import type { SeriesEntry } from '../types/reader';
import { buildSeriesEntry, comicSlug, comicTitleKey, safeSegment, type ComicManifest } from './comicImport';
import { DEVICE_PREFIX } from './devicePaths';
import { recoverComicImports } from './importJournal';

/** The file actions that the comics need, with paths inside the app's `comics` folder. */
export interface ComicFiles {
  exists(path: string): Promise<boolean>;
  list(folder: string): Promise<{ name: string; isFolder: boolean; modified: number }[]>;
  read(path: string): Promise<string>;
  write(path: string, text: string): Promise<void>;
  makeFolder(path: string): Promise<void>;
  move(from: string, to: string): Promise<void>;
  removeFolder(path: string): Promise<void>;
}

const MANIFEST = 'manifest.json';
/** Written first and then renamed, because the app may be closed in the middle of writing. */
const NEW_MANIFEST = 'manifest.new.json';

/** Returns null when the folder has no finished manifest. Throws when it has one that cannot be read. */
export async function readManifest(files: ComicFiles, folder: string): Promise<ComicManifest | null> {
  if (!(await files.exists(folder))) return null;
  const entries = await files.list(folder);
  const listing = await recoverComicImports(files, folder, entries) ? await files.list(folder) : entries;
  const names = new Set(listing.map((f) => f.name));
  let problem: unknown = null;
  for (const name of [MANIFEST, NEW_MANIFEST]) {
    if (!names.has(name)) continue;
    try {
      const manifest = JSON.parse(await files.read(`${folder}/${name}`)) as ComicManifest;
      if (!Array.isArray(manifest?.chapters)) throw new Error('The list of chapters is damaged.');
      if (name === NEW_MANIFEST) await writeManifest(files, folder, manifest);
      return manifest;
    } catch (err) {
      // Damaged under its first name only: the app was closed before anything was finished
      if (name === MANIFEST) problem = err;
    }
  }
  if (problem) throw problem;
  return null;
}

export async function writeManifest(files: ComicFiles, folder: string, manifest: ComicManifest): Promise<void> {
  await files.write(`${folder}/${NEW_MANIFEST}`, JSON.stringify(manifest));
  await files.move(`${folder}/${NEW_MANIFEST}`, `${folder}/${MANIFEST}`);
}

async function comicFolders(files: ComicFiles, profile: string): Promise<string[]> {
  if (!(await files.exists(profile))) return [];
  return (await files.list(profile)).filter((f) => f.isFolder).map((f) => f.name);
}

/** Repairs pending imports before the native reader first opens a cached device URL. */
export async function recoverProfileImports(files: ComicFiles, profileId: string): Promise<void> {
  const profile = safeSegment(profileId);
  for (const slug of await comicFolders(files, profile)) {
    try {
      await recoverComicImports(files, profile + '/' + slug);
    } catch (error) {
      console.error('An interrupted comic import needs recovery:', error);
    }
  }
}

export interface FoundComics {
  series: SeriesEntry[];
  manifests: Map<string, ComicManifest>;
  /** Comics whose manifest cannot be read now. They are kept. */
  unreadable: string[];
}

/**
 * Finds the comics of a profile by their folders. A folder without a manifest was left by an import that
 * did not end, so it is removed. Never call this while an import runs.
 */
export async function findProfileComics(files: ComicFiles, profileId: string): Promise<FoundComics> {
  const profile = safeSegment(profileId);
  const found: FoundComics = { series: [], manifests: new Map(), unreadable: [] };
  for (const slug of await comicFolders(files, profile)) {
    try {
      const manifest = await readManifest(files, `${profile}/${slug}`);
      if (!manifest) {
        await files.removeFolder(`${profile}/${slug}`);
        continue;
      }
      const meta = { slug, title: manifest.english_title || manifest.series_title || slug, author: '', chapterNumber: 0 };
      found.series.push(buildSeriesEntry(profileId, meta, manifest));
      found.manifests.set(slug, manifest);
    } catch {
      found.unreadable.push(slug);
    }
  }
  return found;
}

/** The saved list of comics, corrected to what is really on this device. */
export function withFoundComics(saved: SeriesEntry[], found: FoundComics): SeriesEntry[] {
  const bySlug = new Map(found.series.map((s) => [s.series_slug, s]));
  const kept = saved.flatMap((s) => {
    if (!s.manifest_url.startsWith(DEVICE_PREFIX)) return [s];
    const here = bySlug.get(s.series_slug);
    if (!here) return found.unreadable.includes(s.series_slug) ? [s] : [];
    bySlug.delete(s.series_slug);
    // Comics added by older versions have the author and the link only in the saved list
    return [{ ...here, original_author: here.original_author ?? s.original_author, start_url: here.start_url || s.start_url }];
  });
  return [...kept, ...bySlug.values()];
}

/**
 * Moves the comics of one profile into another and returns the slugs that changed there. It may be stopped
 * at any moment: the new manifest is written first and the old one is removed last, so the next call goes
 * on where this one stopped. A chapter that both have is kept in its newest version.
 */
export async function moveProfileComics(files: ComicFiles, fromId: string, toId: string): Promise<string[]> {
  const from = safeSegment(fromId);
  const to = safeSegment(toId);
  const changed: string[] = [];
  for (const slug of from === to ? [] : await comicFolders(files, from)) {
    try {
      const target = await moveComic(files, from, to, slug);
      if (target) changed.push(target);
    } catch (err) {
      console.error('A comic could not be moved into the account:', err); // Tried again at the next start
    }
  }
  return changed;
}

async function moveComic(files: ComicFiles, from: string, to: string, slug: string): Promise<string | null> {
  const source = `${from}/${slug}`;
  const moving = await readManifest(files, source);
  if (!moving) {
    await files.removeFolder(source);
    return null;
  }

  let targetSlug = slug;
  let there = await readManifest(files, `${to}/${slug}`);
  if (there && comicTitleKey(there.series_title) !== comicTitleKey(moving.series_title)) {
    // Older versions gave some different Japanese titles the same folder name
    targetSlug = comicSlug(moving.series_title);
    if (targetSlug !== slug) there = await readManifest(files, `${to}/${targetSlug}`);
  }
  const target = `${to}/${targetSlug}`;

  const savedAt = async (folder: string): Promise<number | null> =>
    (await files.exists(`${folder}/data.json`))
      ? ((await files.list(folder)).find((f) => f.name === 'data.json')?.modified ?? 0)
      : null;
  const wins: ComicManifest['chapters'] = [];
  for (const chapter of moving.chapters) {
    const id = safeSegment(chapter.chapter_id);
    const mine = await savedAt(`${source}/${id}`);
    const theirs = await savedAt(`${target}/${id}`);
    if (mine !== null && (theirs === null || mine > theirs)) wins.push(chapter);
  }

  const won = new Set(wins.map((c) => safeSegment(c.chapter_id)));
  const newUrl = (url: string) => url.replace(`${DEVICE_PREFIX}${source}/`, `${DEVICE_PREFIX}${target}/`);
  const chapterOfUrl = (url: string) => url.slice(DEVICE_PREFIX.length).split('/')[2];
  const oldCover = there?.cover_image_url;
  const newCover = moving.cover_image_url;
  const cover =
    oldCover && !won.has(chapterOfUrl(oldCover))
      ? oldCover
      : newCover && won.has(chapterOfUrl(newCover))
      ? newUrl(newCover)
      : '';
  await files.makeFolder(target);
  await writeManifest(files, target, {
    ...moving,
    ...there,
    series_slug: targetSlug,
    cover_image_url: cover,
    chapters: [
      ...(there?.chapters ?? []).filter((c) => !won.has(safeSegment(c.chapter_id))),
      ...wins.map((c) => ({ ...c, data_url: newUrl(c.data_url) })),
    ].sort((a, b) => a.chapter_number - b.chapter_number),
  });
  for (const id of won) {
    if (await files.exists(`${target}/${id}`)) await files.removeFolder(`${target}/${id}`);
    await files.move(`${source}/${id}`, `${target}/${id}`);
  }
  await files.removeFolder(source);
  return targetSlug;
}
