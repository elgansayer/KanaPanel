import sharp from 'sharp';

// Re-encode even browser-generated samples to discard metadata and trailing bytes.
export async function cleanCoverSample(body: unknown): Promise<string | null> {
  if (!body || typeof body !== 'object' || Object.keys(body).length !== 2) return null;
  const { consent, image } = body as Record<string, unknown>;
  if (consent !== true || typeof image !== 'string' || image.length > 256 * 1024 ||
      !image.startsWith('/9j/') || !/^[A-Za-z0-9+/]+={0,2}$/.test(image)) return null;
  const bytes = Buffer.from(image, 'base64');
  if (bytes.toString('base64') !== image) return null;
  try {
    const input = sharp(bytes, { limitInputPixels: 768 * 768 });
    const { format, width, height } = await input.metadata();
    if (format !== 'jpeg' || width > 768 || height > 768) return null;
    return (await input.jpeg({ quality: 80 }).toBuffer()).toString('base64');
  } catch {
    return null;
  }
}

export function coverTitle(output?: string): string {
  if (!output || output.length > 2048) return '';
  try {
    const title = JSON.parse(output)?.title;
    if (typeof title === 'string' && title.length <= 200 && !/[\p{Cc}\p{Bidi_Control}]/u.test(title)) {
      return title.trim();
    }
  } catch {
    // An unreadable response is not a suggestion.
  }
  return '';
}
