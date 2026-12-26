import fs from 'node:fs';
import path from 'node:path';
import { seriesSlugForEpisodeUrl, validatePublisherUrl } from './gigaviewer.ts';

/**
 * Chapters converted from a publisher link are shared by everyone who reads that link, so the folder
 * of a chapter must never depend only on what a reader says it is.
 */

const episodeAddress = (url: URL) => `${url.origin}${url.pathname}`.replace(/\/+$/, '').replace(/\.json$/, '');

function isEpisode(sourceUri: unknown, episodeUrl: URL): boolean {
  const url = typeof sourceUri === 'string' ? validatePublisherUrl(sourceUri) : null;
  return url !== null && episodeAddress(url) === episodeAddress(episodeUrl);
}

function readJson(file: string): Record<string, unknown> | null {
  try {
    const json: unknown = JSON.parse(fs.readFileSync(file, 'utf-8'));
    return json && typeof json === 'object' ? (json as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/**
 * The series folder for an episode. The requested one is used only if the list of chapters that this
 * server fetched for that series has this episode at that place. Otherwise the episode's own.
 */
export function slugForEpisode(
  scrapedBase: string,
  requestedSlug: string,
  chapterId: string,
  episodeUrl: URL
): string {
  const ownSlug = seriesSlugForEpisodeUrl(episodeUrl);
  if (requestedSlug === ownSlug) return ownSlug;
  const manifest = readJson(path.join(scrapedBase, requestedSlug, 'manifest.json'));
  const start = typeof manifest?.source_url === 'string' ? validatePublisherUrl(manifest.source_url) : null;
  // Until December 2026 a reader could start any list under any slug, so the start must fit too.
  if (!start || seriesSlugForEpisodeUrl(start) !== requestedSlug || !Array.isArray(manifest?.chapters)) return ownSlug;
  const listed = manifest.chapters.some((ch) => ch?.chapter_id === chapterId && isEpisode(ch.source_uri, episodeUrl));
  return listed ? requestedSlug : ownSlug;
}

/** The saved conversion of exactly this episode, or null. */
export function readConvertedChapter(
  bases: string[],
  slugs: string[],
  chapterId: string,
  episodeUrl: URL
): Record<string, unknown> | null {
  for (const slug of new Set(slugs)) {
    for (const base of bases) {
      const chapter = readJson(path.join(base, slug, chapterId, 'data.json'));
      if (chapter && isEpisode(chapter.source_uri, episodeUrl)) return chapter;
    }
  }
  return null;
}
