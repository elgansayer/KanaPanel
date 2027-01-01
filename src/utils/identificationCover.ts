const MAX_COVER_BYTES = 20 * 1024 * 1024;
const MAX_PIXELS = 24 * 1024 * 1024;
const TARGET_EDGE = 480;
const SAVED_COVER_BYTES = 74_000;
export const COMIC_COVER_EXT = /\.(?:jpe?g|png|webp|gif)$/i;

interface CoverShape { width: number; height: number; type: string }

function jpegSize(view: DataView): CoverShape | undefined {
  let offset = 2;
  while (offset + 4 < view.byteLength) {
    if (view.getUint8(offset++) !== 0xff) return;
    const marker = view.getUint8(offset++);
    if (marker === 0xff) { offset--; continue; }
    if (marker === 0xda || marker === 0xd9) return;
    const length = view.getUint16(offset);
    if (length < 2 || offset + length > view.byteLength) return;
    if (length >= 7 && [0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(marker)) {
      return { type: 'image/jpeg', width: view.getUint16(offset + 5), height: view.getUint16(offset + 3) };
    }
    offset += length;
  }
}

function webpSize(view: DataView): CoverShape | undefined {
  const type = 'image/webp';
  const code = view.getUint32(12);
  if (code === 0x56503858) {
    const u24 = (at: number) => view.getUint8(at) + (view.getUint8(at + 1) << 8) + (view.getUint8(at + 2) << 16);
    return { type, width: u24(24) + 1, height: u24(27) + 1 };
  }
  if (code === 0x5650384c && view.getUint8(20) === 0x2f) {
    const fields = view.getUint32(21, true);
    return { type, width: (fields & 16383) + 1, height: ((fields >>> 14) & 16383) + 1 };
  }
  if (code === 0x56503820 && view.getUint16(23) === 0x9d01 && view.getUint8(25) === 0x2a) {
    return { type, width: view.getUint16(26, true) & 16383, height: view.getUint16(28, true) & 16383 };
  }
}

async function coverShape(blob: Blob): Promise<CoverShape | undefined> {
  if (blob.size < 24 || blob.size > MAX_COVER_BYTES) return;
  const view = new DataView(await blob.slice(0, 128 * 1024).arrayBuffer());
  if (view.getUint16(0) === 0xffd8) return jpegSize(view);
  const signature = view.getUint32(0);
  if (signature === 0x89504e47 && view.getUint32(4) === 0x0d0a1a0a && view.getUint32(12) === 0x49484452) {
    return { type: 'image/png', width: view.getUint32(16), height: view.getUint32(20) };
  }
  if (signature === 0x47494638 && (view.getUint16(4) === 0x3761 || view.getUint16(4) === 0x3961)) {
    return { type: 'image/gif', width: view.getUint16(6, true), height: view.getUint16(8, true) };
  }
  if (view.byteLength >= 30 && signature === 0x52494646 && view.getUint32(8) === 0x57454250) return webpSize(view);
}

/** Verify a local raster cover before decoding and save only a small, aspect-ratio-preserving image. */
export async function resizeComicCover(blob: Blob): Promise<Blob | undefined> {
  const shape = await coverShape(blob);
  if (!shape || !shape.width || !shape.height || shape.width * shape.height > MAX_PIXELS) return;
  const safeBlob = blob.slice(0, blob.size, shape.type);
  if (typeof createImageBitmap !== 'function' || typeof document === 'undefined') {
    return shape.type !== 'image/gif' && blob.size <= SAVED_COVER_BYTES && Math.max(shape.width, shape.height) <= TARGET_EDGE
      ? safeBlob : undefined;
  }
  try {
    const scale = Math.min(1, TARGET_EDGE / Math.max(shape.width, shape.height));
    const bitmap = await createImageBitmap(safeBlob);
    try {
      const canvas = document.createElement('canvas');
      const encode = (type: string, quality: number) => new Promise<Blob | undefined>((resolve) =>
        canvas.toBlob((image) => resolve(image ?? undefined), type, quality));
      try {
        for (const resize of [1, 0.8, 0.6]) {
          canvas.width = Math.max(1, Math.round(bitmap.width * scale * resize));
          canvas.height = Math.max(1, Math.round(bitmap.height * scale * resize));
          const context = canvas.getContext('2d');
          if (!context) return;
          context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
          for (const quality of [0.82, 0.64, 0.46]) {
            const image = await encode('image/webp', quality);
            if (image && image.size <= SAVED_COVER_BYTES) return image;
            if (image?.type !== 'image/webp') break;
          }
          // Older WebViews may encode the WebP request as a large lossless PNG.
          const jpeg = await encode('image/jpeg', 0.7);
          if (jpeg && jpeg.size <= SAVED_COVER_BYTES) return jpeg;
        }
      } finally { canvas.width = canvas.height = 0; }
    } finally { bitmap.close(); }
  } catch { return; }
}
