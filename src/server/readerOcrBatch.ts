import { readFile } from 'node:fs/promises';
import { ThinkingLevel, type BatchJob, type CreateBatchJobParameters, type GoogleGenAI, type InlinedRequest } from '@google/genai';
import sharp from 'sharp';
import type { BackgroundJob, BatchCost, ReaderBatchProvider } from './backgroundOcr';
import { PAGE_READING_INSTRUCTION, PAGE_READING_PROMPT, PAGE_TRANSCRIPTION_PROMPT, pageReadingSchema, parsePageReading, type PageReading } from '../utils/pageReading';

const MAX_REQUEST_BYTES = 16_000_000;
const MODEL = 'gemini-helium';
const remoteName = /^batches\/[a-zA-Z0-9_-]+$/;
const displayName = (id: string) => `kanapanel-reader-ocr-${id}`;
const requestKey = (page: number) => String(page);
const statusOf = (error: unknown) => (error as { status?: unknown } | null)?.status;
const httpOptions = { retryOptions: { attempts: 1 }, timeout: 45_000 };

export async function prepareReaderBatch(job: BackgroundJob, pageFile: (page: number) => string): Promise<CreateBatchJobParameters> {
  const src: InlinedRequest[] = [];
  let bytes = 0;
  for (let page = 1; page <= job.pages; page++) {
    const jpeg = await sharp(await readFile(pageFile(page)), { limitInputPixels: 40_000_000 })
      .resize({ width: 1000, withoutEnlargement: true }).jpeg({ quality: 88 }).toBuffer();
    const row: InlinedRequest = {
      contents: { role: 'user', parts: [
        { inlineData: { mimeType: 'image/jpeg', data: jpeg.toString('base64') } },
        { text: job.comic.language === null ? PAGE_TRANSCRIPTION_PROMPT : PAGE_READING_PROMPT },
      ] },
      metadata: { key: requestKey(page) },
      config: {
        systemInstruction: PAGE_READING_INSTRUCTION,
        responseMimeType: 'application/json',
        responseJsonSchema: pageReadingSchema(job.comic.language),
        thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
      },
    };
    bytes += Buffer.byteLength(JSON.stringify(row));
    if (bytes > MAX_REQUEST_BYTES) throw new Error('Background OCR request exceeds the inline size limit.');
    src.push(row);
  }
  return { model: MODEL, src, config: { displayName: displayName(job.id), httpOptions } };
}

export function readReaderBatch(job: BackgroundJob, batch: BatchJob) {
  const rows = batch.dest?.inlinedResponses ?? [];
  const orderedFallback = rows.length === job.pages && rows.every((row) => !row.metadata?.key);
  const readings = new Map<number, PageReading>();
  let inputTokens = 0;
  let cachedTokens = 0;
  let outputTokens = 0;
  let pricedAttempts = 0;
  for (let page = 1; page <= job.pages; page++) {
    const row = orderedFallback ? rows[page - 1] : rows.find((candidate) => candidate.metadata?.key === requestKey(page));
    if (!row?.response) continue;
    const usage = row.response.usageMetadata;
    if (usage?.promptTokenCount != null && usage.candidatesTokenCount != null) {
      pricedAttempts++;
      inputTokens += usage.promptTokenCount;
      cachedTokens += Math.min(usage.cachedContentTokenCount ?? 0, usage.promptTokenCount);
      outputTokens += usage.candidatesTokenCount + (usage.thoughtsTokenCount ?? 0);
    }
    try {
      const text = row.response.candidates?.[0]?.content?.parts
        ?.filter((part) => !part.thought && part.text).map((part) => part.text).join('') || row.response.text;
      if (text) readings.set(page, parsePageReading(text, job.comic.language));
    } catch {
      // An unread page can be retried through the existing page retry flow.
    }
  }
  // Gemini Helium batch USD per million tokens, including output reasoning and cached input.
  // https://aistudio.google.com/docs/pricing#gemini-helium
  const spendUsd = ((inputTokens - cachedTokens) * 0.75 + cachedTokens * 0.0375 + outputTokens * 3.75) / 1_000_000;
  const cost: BatchCost = { pricedAttempts, unpricedAttempts: job.pages - pricedAttempts, spendUsd, savingUsd: spendUsd };
  return { readings, cost };
}

export function createReaderBatchProvider(
  client: () => GoogleGenAI | null,
  onCost?: (id: string, cost: BatchCost) => void,
): ReaderBatchProvider {
  function batches() {
    const ai = client();
    if (!ai) throw new Error('GEMINI_API_KEY is unavailable.');
    return ai.batches;
  }
  return {
    prepare: prepareReaderBatch,
    async submit(_job, prepared) {
      const job = await batches().create(prepared as CreateBatchJobParameters);
      if (!job.name || !remoteName.test(job.name)) throw new Error('Provider returned no usable batch name.');
      return job.name;
    },
    async find(id) {
      const jobs = await batches().list({ config: { pageSize: 100, httpOptions } });
      let scanned = 0;
      for await (const job of jobs) {
        if (job.displayName === displayName(id) && job.name && remoteName.test(job.name)) return job.name;
        if (++scanned >= 500) return undefined;
      }
      return undefined;
    },
    async check(job, remote) {
      let batch: BatchJob;
      try {
        batch = await batches().get({ name: remote, config: { httpOptions } });
      } catch (error) {
        if (statusOf(error) === 404) return { state: 'failed' };
        throw error;
      }
      if (batch.state === 'JOB_STATE_SUCCEEDED' || batch.state === 'JOB_STATE_PARTIALLY_SUCCEEDED') {
        const result = readReaderBatch(job, batch);
        onCost?.(job.id, result.cost);
        return { state: 'ready', ...result };
      }
      if (batch.state === 'JOB_STATE_FAILED' || batch.state === 'JOB_STATE_CANCELLED' || batch.state === 'JOB_STATE_EXPIRED') {
        return { state: 'failed' };
      }
      return { state: 'pending' };
    },
    async remove(remote) {
      try {
        await batches().delete({ name: remote, config: { httpOptions } });
      } catch (error) {
        if (statusOf(error) !== 404) throw error;
      }
    },
  };
}
