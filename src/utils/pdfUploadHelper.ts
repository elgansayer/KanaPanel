import { t } from '../i18n/messages';

export const MAX_CLOUD_UPLOAD_PAGES = 40;
export const MAX_PDF_BYTES = 35 * 1024 * 1024; // 35 MB
export const MAX_RAW_IMAGE_BYTES = 12 * 1024 * 1024; // 12 MB per image
export const ALLOWED_RAW_IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp']);

export interface UploadFileDescriptor {
  originalname: string;
  size: number;
  mimetype?: string;
}

export type CloudUploadClassification =
  | { ok: true; mode: 'pdf'; pdfIndex: number }
  | { ok: true; mode: 'images'; imageIndices: number[] }
  | { ok: false; error: string };

/**
 * Checks whether a buffer starts with the standard PDF header (`%PDF-`)
 * within the first 1024 bytes (per PDF 1.7 specification).
 */
export function isValidPdfBuffer(buf: Uint8Array | Buffer): boolean {
  if (!buf || buf.length < 5) return false;
  const searchLen = Math.min(buf.length, 1024);
  const headerText = Buffer.from(buf.subarray(0, searchLen)).toString('latin1');
  return headerText.includes('%PDF-');
}

/**
 * Natural filename comparison so `page_2.png` sorts before `page_10.png`.
 */
export function naturalCompareFilenames(a: string, b: string): number {
  const tokensA = a.toLowerCase().match(/(\d+|\D+)/g) ?? [a.toLowerCase()];
  const tokensB = b.toLowerCase().match(/(\d+|\D+)/g) ?? [b.toLowerCase()];
  const len = Math.min(tokensA.length, tokensB.length);

  for (let i = 0; i < len; i += 1) {
    const ta = tokensA[i];
    const tb = tokensB[i];
    if (ta === tb) continue;
    const isNumA = /^\d+$/.test(ta);
    const isNumB = /^\d+$/.test(tb);
    if (isNumA && isNumB) {
      const diff = Number.parseInt(ta, 10) - Number.parseInt(tb, 10);
      if (diff !== 0) return diff;
      if (ta.length !== tb.length) return ta.length - tb.length;
    } else {
      return ta < tb ? -1 : 1;
    }
  }
  return tokensA.length - tokensB.length;
}

function getLowerExt(filename: string): string {
  const clean = filename.trim().toLowerCase();
  const dot = clean.lastIndexOf('.');
  return dot >= 0 ? clean.slice(dot) : '';
}

/**
 * Validates and classifies files submitted to the Cloud OCR upload endpoint
 * into either a single PDF document or a naturally sorted batch of raw manga page images.
 */
export function classifyCloudUploadFiles(files: UploadFileDescriptor[]): CloudUploadClassification {
  if (!Array.isArray(files) || files.length === 0) {
    return {
      ok: false,
      error: 'Please select a PDF of a comic or images of its pages (.png, .jpg, .webp).',
    };
  }

  const pdfIndices: number[] = [];
  const imageEntries: Array<{ idx: number; name: string }> = [];
  const unsupportedNames: string[] = [];

  for (let i = 0; i < files.length; i += 1) {
    const f = files[i];
    const name = String(f.originalname || '').trim();
    const ext = getLowerExt(name);

    if (ext === '.pdf' || f.mimetype === 'application/pdf') {
      if (f.size > MAX_PDF_BYTES) {
        return {
          ok: false,
          error: t('This PDF is too large: {name}. The limit is {size} MB.', { name, size: Math.round(MAX_PDF_BYTES / (1024 * 1024)) }),
        };
      }
      pdfIndices.push(i);
    } else if (ALLOWED_RAW_IMAGE_EXTS.has(ext)) {
      if (f.size > MAX_RAW_IMAGE_BYTES) {
        return {
          ok: false,
          error: t('This image is too large: {name}. The limit is {size} MB.', { name, size: Math.round(MAX_RAW_IMAGE_BYTES / (1024 * 1024)) }),
        };
      }
      imageEntries.push({ idx: i, name });
    } else {
      unsupportedNames.push(name || `file_${i + 1}`);
    }
  }

  if (unsupportedNames.length > 0) {
    return {
      ok: false,
      error: t('KanaPanel cannot read this kind of file: {names}. Choose a .pdf, or .png, .jpg or .webp pages.', { names: unsupportedNames.slice(0, 3).join(', ') }),
    };
  }

  if (pdfIndices.length > 0 && imageEntries.length > 0) {
    return {
      ok: false,
      error: 'Please upload either a single PDF file OR page images (not both together).',
    };
  }

  if (pdfIndices.length > 1) {
    return {
      ok: false,
      error: 'Please upload one PDF chapter at a time (max 40 pages per upload).',
    };
  }

  if (pdfIndices.length === 1) {
    return { ok: true, mode: 'pdf', pdfIndex: pdfIndices[0] };
  }

  if (imageEntries.length === 0) {
    return {
      ok: false,
      error: 'No valid PDF or manga image files were found.',
    };
  }

  if (imageEntries.length > MAX_CLOUD_UPLOAD_PAGES) {
    return {
      ok: false,
      error: t('Too many pages: {count}. A chapter can have up to {limit}.', { count: imageEntries.length, limit: MAX_CLOUD_UPLOAD_PAGES }),
    };
  }

  imageEntries.sort((a, b) => naturalCompareFilenames(a.name, b.name));
  return {
    ok: true,
    mode: 'images',
    imageIndices: imageEntries.map((e) => e.idx),
  };
}

/**
 * Validates optional attribution / official publisher URLs (strictly https:// only).
 */
export function sanitizeAttributionUrl(raw: string | undefined, maxLen = 500): string {
  const trimmed = (raw ?? '').trim().slice(0, maxLen);
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return '';
    return parsed.toString().slice(0, maxLen);
  } catch {
    return '';
  }
}

/**
 * Builds a deterministic Firestore-safe slug (`^[a-z0-9-]{2,80}$`) for a community-shared series,
 * namespaced with a short hash/tag of the uploader's UID so different users never overwrite each other.
 */
export function buildCommunitySeriesId(uid: string, seriesSlug: string): string {
  const cleanSlug = seriesSlug
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 68);
  const baseSlug = cleanSlug.length >= 2 ? cleanSlug : 'manga';
  const uidTag = uid
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .slice(0, 6) || 'member';
  return `${baseSlug}-${uidTag}`.slice(0, 80);
}
