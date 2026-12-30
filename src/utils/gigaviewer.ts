export const ALLOWED_GIGAVIEWER_HOSTS = new Set<string>([
  'tonarinoyj.jp',
  'shonenjumpplus.com',
  'comic-days.com',
  'kuragebunch.com',
  'sunday-webry.com',
  'comic-action.com',
  'comic-gardo.com',
  'viewer.heros-web.com',
  'pocket.shonenmagazine.com',
  'comic-zenon.com',
  'magcomi.com',
]);

export const ALLOWED_GIGAVIEWER_CDN_HOSTS = new Set<string>([
  'cdn-img.tonarinoyj.jp',
  'cdn-ak-img.tonarinoyj.jp',
  'cdn-ak-img.shonenjumpplus.com',
  'cdn-img.shonenjumpplus.com',
  'cdn-img.comic-days.com',
  'cdn-img.kuragebunch.com',
  'cdn-img.sunday-webry.com',
  'cdn-img.comic-action.com',
  'cdn-img.comic-gardo.com',
  'cdn-img.magcomi.com',
  'cdn-img.comic-zenon.com',
  'cdn-img.heros-web.com',
  'cdn-img.pocket.shonenmagazine.com',
  'cdn-scissors.gigaviewer.com',
  'cdn-ak-img.comic-days.com',
  'cdn-ak-img.kuragebunch.com',
  'cdn-ak-img.sunday-webry.com',
]);

export interface DescrambleTile {
  srcLeft: number;
  srcTop: number;
  dstLeft: number;
  dstTop: number;
  width: number;
  height: number;
}

export function validatePublisherUrl(rawUrl: string): URL | null {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:') return null;
    if (!ALLOWED_GIGAVIEWER_HOSTS.has(parsed.hostname.toLowerCase())) return null;
    return parsed;
  } catch {
    return null;
  }
}

// Keep episode IDs as strings. Some are larger than Number.MAX_SAFE_INTEGER.
export function tonariEpisode(link: string): string | null {
  const url = validatePublisherUrl(link.trim().replace(/^v(?=https:\/\/)/i, ''));
  if (!url || url.origin !== 'https://tonarinoyj.jp' || url.username || url.password) return null;
  const id = /^\/episode\/(\d+)\/?$/.exec(url.pathname)?.[1];
  return id ? `${url.origin}/episode/${id}` : null;
}

/** True for a comic that was read from a publisher's site. */
export function isPublisherComic(comic: {
  start_url?: string;
  last_episode_url?: string;
  source_site?: string;
}): boolean {
  return Boolean(
    validatePublisherUrl(comic.start_url ?? '') ||
      validatePublisherUrl(comic.last_episode_url ?? '') ||
      ALLOWED_GIGAVIEWER_HOSTS.has((comic.source_site ?? '').trim().toLowerCase())
  );
}

/**
 * Returns the plain address of a publisher image. The rest of an address (such as `?1696000000`) does
 * not change the image, but would make the server fetch and keep the same image any number of times.
 */
export function validateCdnImageUrl(rawUrl: string): URL | null {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:' || parsed.port) return null;
    if (!ALLOWED_GIGAVIEWER_CDN_HOSTS.has(parsed.hostname.toLowerCase())) return null;
    return new URL(`${parsed.origin}${parsed.pathname}`);
  } catch {
    return null;
  }
}

export function toEpisodeJsonUrl(url: URL): string {
  const clean = `${url.origin}${url.pathname}`.replace(/\/+$/, '');
  return clean.endsWith('.json') ? clean : `${clean}.json`;
}

/**
 * Extracts GigaViewer embedded episode JSON from HTML `<script id="episode-json" data-value="...">`
 * (supports both single and double quotes, used by Shonen Jump+ and other GigaViewer sites).
 */
export function parseEpisodeJsonFromHtml(html: string): Record<string, unknown> | null {
  const match =
    html.match(/id=['"]episode-json['"][^>]*data-value=(['"])([\s\S]*?)\1/i) ||
    html.match(/data-value=(['"])([\s\S]*?)\1[^>]*id=['"]episode-json['"]/i);
  if (!match || !match[2]) return null;
  const unescaped = match[2]
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
  try {
    const parsed = JSON.parse(unescaped);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** Publisher names shown in credits, by host. */
export const PUBLISHER_NAMES: Record<string, string> = {
  'tonarinoyj.jp': 'Tonari no Young Jump (Shueisha)',
  'shonenjumpplus.com': 'Shonen Jump+ (Shueisha)',
  'comic-days.com': 'Comic Days (Kodansha)',
  'kuragebunch.com': 'Kurage Bunch (Shinchosha)',
  'sunday-webry.com': 'Sunday Webry (Shogakukan)',
  'comic-action.com': 'Web Action (Futabasha)',
  'comic-gardo.com': 'Comic Gardo (Overlap)',
  'viewer.heros-web.com': "Comiplex (Hero's)",
  'pocket.shonenmagazine.com': 'Magazine Pocket (Kodansha)',
  'comic-zenon.com': 'Comic Zenon (Coamix)',
  'magcomi.com': 'MAGCOMI (Mag Garden)',
};

/** Creator names printed on a GigaViewer episode page, or an empty string. */
export function parseEpisodeAuthorFromHtml(html: string): string {
  const match =
    html.match(/class=["'][^"']*\bauthor-name\b[^"']*["'][^>]*>([^<]+)</i) ||
    html.match(/class=["'][^"']*\bseries-header-author\b[^"']*["'][^>]*>([^<]+)</i);
  return (match?.[1] ?? '')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 160);
}

/** One stable series slug per episode link, so two different links can never share saved chapters. */
export function seriesSlugForEpisodeUrl(url: URL): string {
  const episode = url.pathname.split('/').filter(Boolean).pop()?.replace(/\.json$/, '') ?? '';
  return `${url.hostname}-${episode}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
}

/**
 * GigaViewer 'baku' tile scramble reverses a 4x4 grid transpose where each tile
 * has dimensions floor(dim / (divideNum * multiple)) * multiple.
 */
export function computeDescrambleTiles(
  width: number,
  height: number,
  divideNum = 4,
  multiple = 8
): DescrambleTile[] {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return [];
  }
  const cellWidth = Math.floor(width / (divideNum * multiple)) * multiple;
  const cellHeight = Math.floor(height / (divideNum * multiple)) * multiple;
  if (cellWidth <= 0 || cellHeight <= 0) {
    return [];
  }

  const tiles: DescrambleTile[] = [];
  for (let row = 0; row < divideNum; row += 1) {
    for (let col = 0; col < divideNum; col += 1) {
      tiles.push({
        srcLeft: col * cellWidth,
        srcTop: row * cellHeight,
        dstLeft: row * cellWidth,
        dstTop: col * cellHeight,
        width: cellWidth,
        height: cellHeight,
      });
    }
  }
  return tiles;
}

/**
 * Deterministic ASCII-safe Firestore document ID (matches ^[a-zA-Z0-9_\-]+$).
 */
export function makeFirestoreSafeId(prefix: string, rawKey: string): string {
  const cleanPrefix = prefix.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24) || 'item';
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  const input = rawKey.trim();
  for (let i = 0; i < input.length; i += 1) {
    const c = input.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= c + i;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  const hex1 = (h1 >>> 0).toString(16).padStart(8, '0');
  const hex2 = (h2 >>> 0).toString(16).padStart(8, '0');
  return `${cleanPrefix}_${hex1}${hex2}`;
}
