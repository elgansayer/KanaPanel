import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, realpath, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { ThinkingLevel, type BatchJob, type CreateBatchJobParameters, type InlinedRequest } from '@google/genai';
import sharp from 'sharp';
import gallery from '../gallery.json';
import type { ChapterData } from '../types/reader';
import { PAGE_READING_INSTRUCTION, PAGE_READING_PROMPT, pageReadingSchema, parsePageReading } from './pageReading';

const BATCH_MODEL = 'gemini-helium';
const MAX_INLINE_BYTES = 16_000_000;
const MAX_PAGES = 8;

export async function readGalleryOcrPage(slug: string) {
  const edition = gallery.find((item) => item.slug === slug);
  if (!edition) throw new Error('Choose a bundled KanaPanel gallery edition.');
  const root = await realpath('public/gallery');
  const safeFile = async (file: string) => {
    const actual = await realpath(path.join(root, slug, file));
    if (!actual.startsWith(path.join(root, slug) + path.sep)) throw new Error('Gallery file points outside its edition.');
    return actual;
  };
  const [image, chapter] = await Promise.all([
    safeFile('page_1.webp').then((file) => readFile(file)),
    safeFile('chapter.json').then((file) => readFile(file, 'utf8')).then((json) => JSON.parse(json) as ChapterData),
  ]);
  return { slug, language: edition.language, image, panels: chapter.panels };
}

interface BatchPlan {
  id: string;
  reader: string;
  slugs: string[];
  bodyBytes: number;
  request: CreateBatchJobParameters;
}

export async function planGalleryOcrBatch(slugs: string[], reader: string): Promise<BatchPlan> {
  if (!slugs.length || slugs.length > MAX_PAGES || new Set(slugs).size !== slugs.length) {
    throw new Error(`Choose between 1 and ${MAX_PAGES} different gallery editions.`);
  }
  const selected = [...slugs].sort();
  const src: InlinedRequest[] = [];
  for (const slug of selected) {
    const { image } = await readGalleryOcrPage(slug);
    const jpeg = await sharp(image, { limitInputPixels: 40_000_000 })
      .resize({ width: 1000, withoutEnlargement: true }).jpeg({ quality: 88 }).toBuffer();
    src.push({
      contents: { role: 'user', parts: [
        { inlineData: { mimeType: 'image/jpeg', data: jpeg.toString('base64') } },
        { text: PAGE_READING_PROMPT },
      ] },
      metadata: { key: slug },
      config: {
        systemInstruction: PAGE_READING_INSTRUCTION,
        thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
        responseMimeType: 'application/json',
        responseJsonSchema: pageReadingSchema(reader),
      },
    });
  }
  const encoded = JSON.stringify({ model: BATCH_MODEL, src, reader });
  const bodyBytes = Buffer.byteLength(encoded);
  if (bodyBytes > MAX_INLINE_BYTES) throw new Error('Gallery batch exceeds the pilot inline limit. Choose fewer pages.');
  const id = createHash('sha256').update(encoded).digest('hex');
  return {
    id, reader, slugs: selected, bodyBytes,
    request: {
      model: BATCH_MODEL, src,
      config: {
        displayName: `kanapanel-gallery-${id}`,
        httpOptions: { retryOptions: { attempts: 1 } },
      },
    },
  };
}

interface BatchReceipt {
  reader: string;
  slugs: string[];
  remoteName?: string;
}

export function galleryBatchReceiptPath(directory: string, id: string): string {
  if (!/^[a-f0-9]{64}$/.test(id)) throw new Error('Invalid gallery batch ID.');
  return path.join(directory, `${id}.json`);
}

/** Reserve once locally before the non-idempotent remote call. Unclear submissions are never sent twice. */
export async function submitGalleryOcrBatch(
  plan: BatchPlan,
  directory: string,
  createBatch: (request: CreateBatchJobParameters) => Promise<BatchJob>,
): Promise<BatchReceipt> {
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const receiptFile = galleryBatchReceiptPath(directory, plan.id);
  const receipt: BatchReceipt = { reader: plan.reader, slugs: plan.slugs };
  try {
    await writeFile(receiptFile, JSON.stringify(receipt), { flag: 'wx', mode: 0o600, flush: true });
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err;
    const existing = await loadGalleryOcrReceipt(directory, plan.id);
    if (!existing.remoteName) throw new Error('A submission may already exist. Look up its display name before taking any action.');
    return existing;
  }
  const job = await createBatch(plan.request);
  if (!job.name || !/^batches\/[a-zA-Z0-9_-]+$/.test(job.name)) throw new Error('Provider returned no usable batch name.');
  receipt.remoteName = job.name;
  const pending = `${receiptFile}.${randomUUID()}`;
  await writeFile(pending, JSON.stringify(receipt), { flag: 'wx', mode: 0o600, flush: true });
  await rename(pending, receiptFile);
  return receipt;
}

export async function loadGalleryOcrReceipt(directory: string, id: string): Promise<BatchReceipt> {
  return JSON.parse(await readFile(galleryBatchReceiptPath(directory, id), 'utf8')) as BatchReceipt;
}

export function galleryOcrResult(job: BatchJob, receipt: BatchReceipt) {
  if (job.state !== 'JOB_STATE_SUCCEEDED') return { state: job.state };
  const responses = job.dest?.inlinedResponses ?? [];
  return {
    state: job.state,
    pages: receipt.slugs.map((slug, index) => {
      const row = responses.find((candidate) => candidate.metadata?.key === slug)
        ?? (responses.length === receipt.slugs.length && !responses[index]?.metadata?.key ? responses[index] : undefined);
      if (!row?.response?.text) return { slug, error: 'The provider returned no page reading.' };
      try {
        return { slug, reading: parsePageReading(row.response.text, receipt.reader), usage: row.response.usageMetadata };
      } catch {
        return { slug, error: 'The provider returned a page reading that could not be parsed.' };
      }
    }),
  };
}
