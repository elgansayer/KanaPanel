import { resizeComicCover } from './identificationCover';
import { asRecord } from './identificationEmbedded';

const COMMONS = 'https://commons.wikimedia.org';
const LICENSE = 'https://creativecommons.org/publicdomain/zero/1.0/';
const MAX_BYTES = 2 * 1024 * 1024;
const IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const CDN = new Set(['thumb.wikimedia.org', 'upload.wikimedia.org']);
const TIMEOUT = 10000;

export interface CatalogueArtwork {
  image: Blob;
  source: string;
  license: string;
}

export function validCommonsFile(value: unknown): value is string {
  return typeof value === 'string' && value.length < 240 && !/[\p{Cc}\p{Cf}|:#?[\]{}<>\\/]/u.test(value)
    && /\.(?:png|jpe?g|webp)$/i.test(value);
}

function finiteDimension(value: unknown): value is number {
  return Number.isSafeInteger(value) && Number(value) > 0 && Number(value) <= 1024;
}

export async function boundedResponse(response: Response, limit: number): Promise<Uint8Array<ArrayBuffer>> {
  if (!response.ok || !response.body || Number(response.headers.get('content-length')) > limit) {
    throw new Error('Unexpected response');
  }
  const reader = response.body.getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) throw new Error('Response is too large');
      parts.push(value);
    }
    const bytes = new Uint8Array(size);
    let position = 0;
    for (const part of parts) { bytes.set(part, position); position += part.byteLength; }
    return bytes;
  } finally { void reader.cancel().catch(() => {}); }
}

function commonsFilenameKey(value: string): string {
  return value.normalize('NFC').replace(/_/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
}

function verifiedCover(data: unknown, filename: string): { url: URL; source: string; mime: string } | undefined {
  const pages = asRecord(asRecord(data).query).pages;
  if (!Array.isArray(pages) || pages.length !== 1) return;
  const page = asRecord(pages[0]);
  if (page.ns !== 6 || page.imagerepository !== 'local' || typeof page.title !== 'string' || !page.title.startsWith('File:')) return;
  const filenameOnCommons = page.title.slice('File:'.length);
  if (!validCommonsFile(filenameOnCommons) || commonsFilenameKey(filenameOnCommons) !== commonsFilenameKey(filename)) return;
  const imageInfo = Array.isArray(page.imageinfo) ? asRecord(page.imageinfo[0]) : {};
  const details = asRecord(imageInfo.extmetadata);
  const field = (key: string) => asRecord(details[key]).value;
  const licenseUrl = field('LicenseUrl');
  if (field('LicenseShortName') !== 'CC0' || field('AttributionRequired') !== 'false'
    || field('Restrictions') !== '' || typeof licenseUrl !== 'string'
    || !/^https?:\/\/creativecommons\.org\/publicdomain\/zero\/1\.0\/(?:deed(?:\.[a-z-]{2,16})?)?$/i.test(licenseUrl)) return;
  let url: URL;
  try { url = new URL(typeof imageInfo.thumburl === 'string' ? imageInfo.thumburl : ''); }
  catch { return; }
  if (url.protocol !== 'https:' || !CDN.has(url.hostname) || url.username || url.password || url.port || url.hash) return;
  const commonPath = /^\/wikipedia\/commons\/(thumb\/)?[a-f0-9]\/[a-f0-9]{2}\/([^/]+)(?:\/[^/]+)?$/.exec(url.pathname);
  if (!commonPath) return;
  try { if (commonsFilenameKey(decodeURIComponent(commonPath[2])) !== commonsFilenameKey(filenameOnCommons)) return; }
  catch { return; }
  const mime = imageInfo.thumbmime ?? imageInfo.mime;
  if (typeof mime !== 'string' || !IMAGE_MIMES.has(mime)
    || !finiteDimension(imageInfo.thumbwidth) || !finiteDimension(imageInfo.thumbheight)) return;
  if (!commonPath[1] && (typeof imageInfo.size !== 'number' || imageInfo.size > MAX_BYTES)) return;
  url.search = '';
  return { url, source: COMMONS + '/wiki/File:' + encodeURIComponent(filenameOnCommons.replaceAll(' ', '_')), mime };
}

interface ArtworkOptions { signal: AbortSignal; fetcher?: typeof fetch }

/** This request runs after separately disclosed consent, using an exact Commons filename from a chosen match. */
export async function findCatalogueArtwork(filename: string, { signal, fetcher = fetch }: ArtworkOptions): Promise<CatalogueArtwork | undefined> {
  signal.throwIfAborted();
  if (!validCommonsFile(filename)) return;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), TIMEOUT);
  const abort = () => controller.abort(signal.reason);
  signal.addEventListener('abort', abort, { once: true });
  const fetchOptions: RequestInit = {
    credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store', redirect: 'error', signal: controller.signal,
  };
  try {
    const url = new URL('/w/api.php', COMMONS);
    url.search = new URLSearchParams({
      action: 'query', prop: 'imageinfo', titles: 'File:' + filename,
      iiprop: 'url|size|mime|thumbmime|extmetadata',
      iiextmetadatafilter: 'LicenseUrl|LicenseShortName|AttributionRequired|Restrictions',
      iiurlwidth: '480', maxlag: '5', format: 'json', formatversion: '2', origin: '*',
    }).toString();
    const result = await fetcher(url, {
      ...fetchOptions, headers: { 'Api-User-Agent': 'KanaPanel/1.6 (https://github.com/elgansayer/KanaPanel)' },
    });
    const details = await boundedResponse(result, 128 * 1024);
    const metadata = verifiedCover(JSON.parse(new TextDecoder().decode(details)), filename);
    if (!metadata) return;
    const response = await fetcher(metadata.url, fetchOptions);
    const mime = response.headers.get('content-type')?.split(';', 1)[0];
    if (mime !== metadata.mime) throw new Error('Unexpected image type');
    const bytes = await boundedResponse(response, MAX_BYTES);
    const image = await resizeComicCover(new Blob([bytes], { type: mime }));
    signal.throwIfAborted();
    return image ? { image, source: metadata.source, license: LICENSE } : undefined;
  } finally {
    clearTimeout(timeout);
    signal.removeEventListener('abort', abort);
  }
}
