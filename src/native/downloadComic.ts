const MAX_BYTES = 30 * 1024 * 1024;

// Signed download URLs often have no extension, and a file host may return a login page.
async function comicFile(blob: Blob): Promise<File> {
  const header = String.fromCharCode(...new Uint8Array(await blob.slice(0, 12).arrayBuffer()));
  if (header.startsWith('%PDF-')) return new File([blob], 'comic.pdf', { type: 'application/pdf' });
  if (header.startsWith('PK\x03\x04')) return new File([blob], 'comic.kanapanel.zip', { type: 'application/zip' });
  if (header.startsWith('\xff\xd8\xff')) return new File([blob], 'page.jpg', { type: 'image/jpeg' });
  if (header.startsWith('\x89PNG\r\n\x1a\n')) return new File([blob], 'page.png', { type: 'image/png' });
  if (header.startsWith('RIFF') && header.slice(8) === 'WEBP') {
    return new File([blob], 'page.webp', { type: 'image/webp' });
  }
  throw new TypeError();
}

/** Download directly on the device. Never pass the link to the account or publisher APIs. */
export async function downloadComic(link: string): Promise<File> {
  const url = new URL(link.trim());
  if (url.protocol !== 'https:' || url.username || url.password) throw new TypeError();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 60_000);
  try {
    const response = await fetch(url, {
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      redirect: 'error',
      cache: 'no-store',
      signal: controller.signal,
    });
    if (!response.ok || !response.body) throw new TypeError();
    if (Number(response.headers.get('content-length')) > MAX_BYTES) throw new RangeError();
    const reader = response.body.getReader();
    const chunks: BlobPart[] = [];
    let size = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BYTES) throw new RangeError();
      chunks.push(value);
    }
    return comicFile(new Blob(chunks));
  } finally {
    clearTimeout(timer);
    controller.abort();
  }
}
