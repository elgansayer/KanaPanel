import 'dotenv/config';
import { GoogleGenAI } from '@google/genai';
import crypto from 'crypto';
import express from 'express';
import fs from 'fs';
import http from 'http';
import multer from 'multer';
import path from 'path';
import sharp from 'sharp';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import {
  computeDescrambleTiles,
  parseEpisodeJsonFromHtml,
  toEpisodeJsonUrl,
  validateCdnImageUrl,
  validatePublisherUrl,
} from './src/utils/gigaviewer.ts';
import { extractTrailingNumber } from './src/utils/ordering.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

const SLUG_RE = /^[a-z0-9-]{2,60}$/;
const CHAPTER_ID_RE = /^[a-zA-Z0-9_-]{1,80}$/;
const ALLOWED_UPLOAD_EXTS = new Set(['.json', '.webp', '.jpg', '.jpeg', '.png']);
const USER_AGENT =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36';

const RESOLVED_GEMINI_KEY = (process.env.GEMINI_API_KEY || '').trim();
const HAS_VALID_GEMINI_KEY = Boolean(RESOLVED_GEMINI_KEY && RESOLVED_GEMINI_KEY !== 'MY_GEMINI_API_KEY');

const audioAi = HAS_VALID_GEMINI_KEY
  ? new GoogleGenAI({
      apiKey: RESOLVED_GEMINI_KEY,
      apiVersion: 'v1beta',
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    })
  : null;

const ALLOWED_TTS_VOICES = new Set(['Kore', 'Zephyr', 'Puck', 'Charon', 'Fenrir']);
const ttsWavCache = new Map<string, Buffer>();
const MAX_TTS_CACHE_ITEMS = 80;

function getGeminiClient(): GoogleGenAI | null {
  const key = (process.env.GEMINI_API_KEY || '').trim();
  if (!key || key === 'MY_GEMINI_API_KEY') return null;
  return new GoogleGenAI({
    apiKey: key,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

interface ScrapedChapterSummary {
  chapter_id: string;
  chapter_number: number;
  title: string;
  title_kana: string;
  panel_count: number;
  data_url: string;
  source_uri: string;
  has_spaced_kana: boolean;
  is_public?: boolean;
}

interface ScrapeJob {
  seriesSlug: string;
  status: 'running' | 'completed' | 'error';
  discoveredCount: number;
  totalPages: number;
  publicChapterCount: number;
  maxChapters: number;
  latestTitle?: string;
  japaneseTitle?: string;
  coverImageUrl?: string;
  lastEpisodeUrl?: string;
  manifestUrl?: string;
  error?: string;
  startedAt: string;
  finishedAt?: string;
  chapters: ScrapedChapterSummary[];
}

interface BatchConvertStatus {
  status: 'idle' | 'running' | 'completed' | 'error';
  totalSeries: number;
  completedSeries: number;
  totalChaptersDiscovered: number;
  totalPagesDiscovered: number;
  ocrConvertedChapters: number;
  currentSeries?: string;
  currentChapter?: string;
  startedAt?: string;
  finishedAt?: string;
  error?: string;
  seriesSummary: Array<{
    seriesSlug: string;
    englishTitle: string;
    chapterCount: number;
    publicChapterCount: number;
    totalPages: number;
    ocrConvertedCount: number;
    status: string;
  }>;
}

const activeScrapeJobs = new Map<string, ScrapeJob>();
let batchConvertState: BatchConvertStatus = {
  status: 'idle',
  totalSeries: 0,
  completedSeries: 0,
  totalChaptersDiscovered: 0,
  totalPagesDiscovered: 0,
  ocrConvertedChapters: 0,
  seriesSummary: [],
};

function getContentType(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.json') return 'application/json; charset=utf-8';
  if (ext === '.webp') return 'image/webp';
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
  if (ext === '.png') return 'image/png';
  return 'application/octet-stream';
}

function createSafeStaticMiddleware(baseDir: string): express.RequestHandler {
  const resolvedBase = path.resolve(baseDir);
  return (req, res, next) => {
    const cleanRel = decodeURIComponent(req.path || '').replace(/^\/+/, '');
    if (!cleanRel || cleanRel.includes('\0')) return next();
    const resolved = path.resolve(resolvedBase, cleanRel);
    if (!resolved.startsWith(resolvedBase + path.sep)) {
      res.status(403).json({ error: 'Forbidden path' });
      return;
    }
    if (fs.existsSync(resolved) && fs.statSync(resolved).isFile()) {
      res.setHeader('Content-Type', getContentType(resolved));
      fs.createReadStream(resolved).pipe(res);
      return;
    }
    next();
  };
}

function buildProxiedImageUrl(src: string, scramble: 'baku' | 'none'): string {
  return `/api/gigaviewer/page?src=${encodeURIComponent(src)}&scramble=${scramble}`;
}

async function fetchGigaViewerJson(url: URL): Promise<Record<string, unknown>> {
  const canonicalUrl = `${url.origin}${url.pathname}`.replace(/\/+$/, '');
  const targetJsonUrl = toEpisodeJsonUrl(url);

  // Strategy 1: Direct .json endpoint (fast on Tonari no Young Jump, etc.)
  const controller1 = new AbortController();
  const timeout1 = setTimeout(() => controller1.abort(), 12000);
  try {
    const upstream = await fetch(targetJsonUrl, {
      method: 'GET',
      redirect: 'manual',
      signal: controller1.signal,
      headers: {
        Accept: 'application/json',
        'Accept-Language': 'ja,en-US;q=0.9',
        Referer: `${url.origin}/`,
        'User-Agent': USER_AGENT,
      },
    });
    if (upstream.ok) {
      const parsed = (await upstream.json()) as Record<string, unknown>;
      if (parsed && (parsed.readableProduct || parsed.pageStructure)) {
        return parsed;
      }
    }
  } catch {
    // Fall through to HTML episode-json parser
  } finally {
    clearTimeout(timeout1);
  }

  // Strategy 2: HTML embedded <script id="episode-json" data-value="..."> (Shonen Jump+, etc.)
  const controller2 = new AbortController();
  const timeout2 = setTimeout(() => controller2.abort(), 15000);
  try {
    const htmlRes = await fetch(canonicalUrl, {
      method: 'GET',
      redirect: 'follow',
      signal: controller2.signal,
      headers: {
        Accept: 'text/html,application/xhtml+xml',
        'Accept-Language': 'ja,en-US;q=0.9',
        Referer: `${url.origin}/`,
        'User-Agent': USER_AGENT,
      },
    });
    if (!htmlRes.ok) {
      throw new Error(`Publisher returned HTTP ${htmlRes.status}`);
    }
    const html = await htmlRes.text();
    const embedded = parseEpisodeJsonFromHtml(html);
    if (!embedded) {
      throw new Error('Could not locate GigaViewer episode-json metadata on page.');
    }
    return embedded;
  } finally {
    clearTimeout(timeout2);
  }
}

const PAGE_CACHE_DIR = path.resolve(__dirname, 'data', 'cache', 'pages');
const descrambledPageCache = new Map<string, Buffer>();
const MAX_DESCRAMBLED_CACHE_ITEMS = 150;
const inFlightPageDecodes = new Map<string, Promise<Buffer>>();
const MAX_IMAGE_CONCURRENCY = 6;
let activeImageDecodes = 0;
const imageDecodeQueue: Array<() => void> = [];

function withImageConcurrencyLimit<T>(task: () => Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const run = () => {
      activeImageDecodes += 1;
      task()
        .then(resolve, reject)
        .finally(() => {
          activeImageDecodes -= 1;
          const next = imageDecodeQueue.shift();
          if (next) next();
        });
    };

    if (activeImageDecodes < MAX_IMAGE_CONCURRENCY) {
      run();
    } else {
      imageDecodeQueue.push(run);
    }
  });
}

function setDescrambledCache(cacheKey: string, buf: Buffer): void {
  if (descrambledPageCache.has(cacheKey)) {
    descrambledPageCache.delete(cacheKey);
  } else if (descrambledPageCache.size >= MAX_DESCRAMBLED_CACHE_ITEMS) {
    const oldest = descrambledPageCache.keys().next().value;
    if (oldest) descrambledPageCache.delete(oldest);
  }
  descrambledPageCache.set(cacheKey, buf);
}

function sortRawPanelsInReadingOrder(
  panels: Array<Record<string, unknown>>
): Array<Record<string, unknown>> {
  if (!Array.isArray(panels) || panels.length === 0) return [];
  const decorated = panels
    .filter((p): p is Record<string, unknown> => Boolean(p && typeof p === 'object'))
    .map((panel, originalIdx) => {
      const panelId = typeof panel.panel_id === 'string' ? panel.panel_id : '';
      const pageFromId = panelId.match(/page_(\d+)/i)?.[1];
      const pageNum =
        typeof panel.page_number === 'number' && Number.isFinite(panel.page_number)
          ? panel.page_number
          : pageFromId
          ? Number.parseInt(pageFromId, 10)
          : originalIdx + 1;
      const panelIdx =
        typeof panel.panel_index === 'number' && Number.isFinite(panel.panel_index)
          ? panel.panel_index
          : extractTrailingNumber(panelId);
      return { panel, pageNum, panelIdx, originalIdx };
    });

  decorated.sort((a, b) => {
    if (a.pageNum !== b.pageNum) return a.pageNum - b.pageNum;
    if (a.panelIdx !== b.panelIdx) return a.panelIdx - b.panelIdx;
    return a.originalIdx - b.originalIdx;
  });

  return decorated.map((entry) => entry.panel);
}

function sortRawChaptersInOrder<T extends Record<string, unknown>>(chapters: T[]): T[] {
  return [...chapters].sort((a, b) => {
    const idA = typeof a.chapter_id === 'string' ? a.chapter_id : '';
    const idB = typeof b.chapter_id === 'string' ? b.chapter_id : '';
    const numA =
      typeof a.chapter_number === 'number' && Number.isFinite(a.chapter_number)
        ? a.chapter_number
        : extractTrailingNumber(idA);
    const numB =
      typeof b.chapter_number === 'number' && Number.isFinite(b.chapter_number)
        ? b.chapter_number
        : extractTrailingNumber(idB);
    if (numA !== numB) return numA - numB;

    const idNumA = extractTrailingNumber(idA);
    const idNumB = extractTrailingNumber(idB);
    if (idNumA !== idNumB) return idNumA - idNumB;

    return idA.localeCompare(idB);
  });
}

function findCachedProcessedChapterPath(
  seriesSlug: string,
  chapterId: string,
  localProcessedBase: string,
  publicProcessedBase: string
): string | null {
  for (const base of [localProcessedBase, publicProcessedBase]) {
    const resolvedBase = path.resolve(base);
    const candidate = path.resolve(resolvedBase, seriesSlug, chapterId, 'data.json');
    if (candidate.startsWith(resolvedBase + path.sep) && fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

async function descramblePageToWebp(
  validCdnUrl: URL,
  scramble: 'baku' | 'none'
): Promise<Buffer> {
  const cacheKey = crypto
    .createHash('sha256')
    .update(`${scramble}|${validCdnUrl.toString()}`)
    .digest('hex');

  // 1. Fast LRU memory cache hit
  const memHit = descrambledPageCache.get(cacheKey);
  if (memHit) {
    setDescrambledCache(cacheKey, memHit);
    return memHit;
  }

  // 2. Disk cache hit
  const diskPath = path.resolve(PAGE_CACHE_DIR, `${cacheKey}.webp`);
  if (diskPath.startsWith(PAGE_CACHE_DIR + path.sep) && fs.existsSync(diskPath)) {
    try {
      const diskBuf = await fs.promises.readFile(diskPath);
      if (diskBuf.length > 0) {
        setDescrambledCache(cacheKey, diskBuf);
        return diskBuf;
      }
    } catch {
      // Fall through to upstream fetch
    }
  }

  // 3. Coalesce concurrent requests for the same page
  const inFlight = inFlightPageDecodes.get(cacheKey);
  if (inFlight) {
    return inFlight;
  }

  const decodePromise = withImageConcurrencyLimit(async () => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 18000);
    try {
      const upstream = await fetch(validCdnUrl.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent': USER_AGENT,
          Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
        },
      });
      if (!upstream.ok) {
        throw new Error(`Upstream CDN returned HTTP ${upstream.status}`);
      }

      const rawBuffer = Buffer.from(await upstream.arrayBuffer());
      if (rawBuffer.length > 15 * 1024 * 1024) {
        throw new Error('Upstream image exceeds size limit.');
      }

      let outBuffer: Buffer;
      if (scramble === 'none') {
        outBuffer = await sharp(rawBuffer).webp({ quality: 84 }).toBuffer();
      } else {
        const meta = await sharp(rawBuffer).metadata();
        const width = meta.width ?? 0;
        const height = meta.height ?? 0;
        const tiles = computeDescrambleTiles(width, height, 4, 8);

        if (tiles.length === 0) {
          outBuffer = await sharp(rawBuffer).webp({ quality: 84 }).toBuffer();
        } else {
          const composites = await Promise.all(
            tiles.map(async (tile) => ({
              input: await sharp(rawBuffer)
                .extract({
                  left: tile.srcLeft,
                  top: tile.srcTop,
                  width: tile.width,
                  height: tile.height,
                })
                .toBuffer(),
              left: tile.dstLeft,
              top: tile.dstTop,
            }))
          );
          outBuffer = await sharp(rawBuffer).composite(composites).webp({ quality: 84 }).toBuffer();
        }
      }

      setDescrambledCache(cacheKey, outBuffer);
      try {
        await fs.promises.mkdir(PAGE_CACHE_DIR, { recursive: true });
        await fs.promises.writeFile(diskPath, outBuffer);
      } catch {
        // Ignore read-only disk cache environments
      }
      return outBuffer;
    } finally {
      clearTimeout(timeout);
    }
  });

  inFlightPageDecodes.set(cacheKey, decodePromise);
  try {
    return await decodePromise;
  } finally {
    inFlightPageDecodes.delete(cacheKey);
  }
}

interface CloudDialogueResult {
  speaker_id: string;
  spaced_kana: string;
  original_jp: string;
  romaji: string;
  translation_en: string;
}

const BATCH_OCR_SCHEMA = {
  type: 'object',
  properties: {
    pages: {
      type: 'array',
      description: 'OCR results for each manga page provided in the input.',
      items: {
        type: 'object',
        properties: {
          page_number: {
            type: 'integer',
            description: 'The exact 1-based page_number labeled before each image.',
          },
          dialogues: {
            type: 'array',
            description:
              'Ordered array of Japanese speech bubbles / narration boxes on this manga page in strict Japanese reading order (right-to-left, top-to-bottom). Empty array if the page has no dialogue.',
            items: {
              type: 'object',
              properties: {
                speaker_id: {
                  type: 'string',
                  description: 'Short speaker label such as "Speaker 1", "Speaker 2", or "Narration".',
                },
                original_jp: {
                  type: 'string',
                  description: 'Exact Japanese text transcribed from the speech bubble.',
                },
                spaced_kana: {
                  type: 'string',
                  description:
                    'Pure hiragana and katakana reading (ZERO kanji!) with single spaces between Japanese words/particles (wakachigaki). Convert all kanji to hiragana while preserving existing katakana words in katakana.',
                },
                romaji: {
                  type: 'string',
                  description: 'Natural Hepburn romaji matching the spaced_kana reading.',
                },
                translation_en: {
                  type: 'string',
                  description: 'Natural, concise English translation of the dialogue.',
                },
              },
              required: ['speaker_id', 'original_jp', 'spaced_kana', 'romaji', 'translation_en'],
            },
          },
        },
        required: ['page_number', 'dialogues'],
      },
    },
  },
  required: ['pages'],
};

async function ocrMangaPagesBatchWithGemini(
  batch: Array<{ pageNumber: number; webpBuffer: Buffer }>
): Promise<Map<number, CloudDialogueResult[]>> {
  const geminiClient = getGeminiClient();
  if (!geminiClient) {
    throw new Error('Server GEMINI_API_KEY is not configured for cloud OCR conversion.');
  }

  const inputParts: Array<
    | { type: 'text'; text: string }
    | { type: 'image'; mime_type: 'image/jpeg'; data: string }
  > = [];

  for (const item of batch) {
    const jpegBuf = await sharp(item.webpBuffer)
      .resize({ width: 820, withoutEnlargement: true })
      .jpeg({ quality: 76 })
      .toBuffer();
    inputParts.push({ type: 'text', text: `--- Page ${item.pageNumber} ---` });
    inputParts.push({
      type: 'image',
      mime_type: 'image/jpeg',
      data: jpegBuf.toString('base64'),
    });
  }

  inputParts.push({
    type: 'text',
    text:
      `Extract all speech bubble dialogues for each labeled page (${batch.map((b) => b.pageNumber).join(', ')}) ` +
      'in strict Japanese reading order (right-to-left, top-to-bottom). ' +
      'Convert every kanji to hiragana while preserving katakana words in katakana, and put single spaces between words (wakachigaki) in spaced_kana.',
  });

  const modelsToTry: Array<{ model: string; thinking: 'minimal' | 'low' }> = [
    { model: 'gemini-3.5-flash-lite', thinking: 'minimal' },
    { model: 'gemini-3.5-flash-lite', thinking: 'minimal' },
    { model: 'gemini-4-hydrogen', thinking: 'low' },
  ];

  let interaction: { output_text?: string } | null = null;
  let lastErr: unknown = null;

  for (let attempt = 0; attempt < modelsToTry.length; attempt += 1) {
    const cfg = modelsToTry[attempt];
    try {
      interaction = await geminiClient.interactions.create({
        model: cfg.model,
        system_instruction:
          'You are an expert Japanese manga OCR and accessibility converter for visually impaired readers. ' +
          'Transcribe all dialogue speech bubbles and narration boxes on each labeled manga page in strict Japanese manga reading order (right-to-left, top-to-bottom). ' +
          'Skip tiny background sound effects unless meaningful. ' +
          'In spaced_kana, convert EVERY kanji into hiragana while KEEPING existing katakana words in katakana (e.g. ステロイド stays ステロイド, ヒーロー stays ヒーロー), and separate words/particles with spaces (wakachigaki) — NEVER leave any kanji inside spaced_kana. ' +
          'If a page has no spoken dialogue (e.g., silent action spread or cover art), return an empty dialogues array for that page_number.',
        input: inputParts,
        generation_config: {
          thinking_level: cfg.thinking,
        },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: BATCH_OCR_SCHEMA,
        },
        store: false,
      });
      break;
    } catch (err) {
      lastErr = err;
      const status =
        err && typeof err === 'object' && 'statusCode' in err
          ? Number((err as { statusCode?: number }).statusCode)
          : 0;
      if (status === 429 || status === 503 || status === 500) {
        await new Promise((r) => setTimeout(r, 2500 * (attempt + 1)));
        continue;
      }
      throw err;
    }
  }

  if (!interaction) {
    throw lastErr instanceof Error ? lastErr : new Error('Cloud OCR failed after retries.');
  }

  const rawText = interaction.output_text?.trim() || '{"pages":[]}';
  const parsed = JSON.parse(rawText) as {
    pages?: Array<{ page_number?: number; dialogues?: CloudDialogueResult[] }>;
  };
  const resultMap = new Map<number, CloudDialogueResult[]>();
  if (!Array.isArray(parsed.pages)) return resultMap;

  for (const pageEntry of parsed.pages) {
    const pNum = Number(pageEntry?.page_number);
    if (!Number.isFinite(pNum)) continue;
    const cleaned = Array.isArray(pageEntry.dialogues)
      ? pageEntry.dialogues
          .filter((d) => d && typeof d.spaced_kana === 'string' && d.spaced_kana.trim().length > 0)
          .map((d, i) => ({
            speaker_id: String(d.speaker_id || `Speaker ${i + 1}`).slice(0, 40),
            spaced_kana: String(d.spaced_kana).trim(),
            original_jp: String(d.original_jp || d.spaced_kana).trim(),
            romaji: String(d.romaji || '').trim(),
            translation_en: String(d.translation_en || '').trim(),
          }))
      : [];
    resultMap.set(pNum, cleaned);
  }
  return resultMap;
}

async function convertSingleChapterCloud(params: {
  seriesSlug: string;
  chapterId: string;
  chapterNumber: number;
  episodeUrl: URL;
  localProcessedBase: string;
  force?: boolean;
}): Promise<Record<string, unknown>> {
  const { seriesSlug, chapterId, chapterNumber, episodeUrl, localProcessedBase, force } = params;
  const chapterDir = path.resolve(localProcessedBase, seriesSlug, chapterId);
  if (!chapterDir.startsWith(path.resolve(localProcessedBase) + path.sep)) {
    throw new Error('Invalid destination path.');
  }
  const cachePath = path.join(chapterDir, 'data.json');

  if (!force && fs.existsSync(cachePath)) {
    const cached = JSON.parse(fs.readFileSync(cachePath, 'utf-8')) as Record<string, unknown>;
    return cached;
  }

  const payload = await fetchGigaViewerJson(episodeUrl);
  const readable = (payload.readableProduct ?? payload) as Record<string, unknown>;
  const title =
    typeof readable.title === 'string' && readable.title.trim()
      ? readable.title.trim()
      : `Chapter ${chapterNumber}`;
  const isPublic = readable.isPublic !== false;
  const pageStructure = (readable.pageStructure ?? {}) as Record<string, unknown>;
  const scrambleMode = pageStructure.choJuGiga === 'baku' ? 'baku' : 'none';
  const rawPages = Array.isArray(pageStructure.pages) ? pageStructure.pages : [];

  const mainPages = rawPages.filter(
    (p): p is Record<string, unknown> =>
      Boolean(p) &&
      typeof p === 'object' &&
      typeof (p as Record<string, unknown>).src === 'string' &&
      ((p as Record<string, unknown>).type === 'main' ||
        (p as Record<string, unknown>).type === 'image')
  );

  if (!isPublic && mainPages.length === 0) {
    return {
      chapter_id: chapterId,
      chapter_number: chapterNumber,
      title,
      title_kana: title,
      source_uri: `${episodeUrl.origin}${episodeUrl.pathname}`,
      is_live_scraped: true,
      requires_purchase: true,
      panels: [],
    };
  }

  // Descramble pages and OCR in compact 6-page multimodal batches (concurrency 2)
  const panels: Array<Record<string, unknown>> = new Array(mainPages.length);
  const pageEntries = mainPages
    .map((p, idx) => {
      const validSrc = validateCdnImageUrl(String(p.src));
      return validSrc
        ? {
            idx,
            pageNumber: idx + 1,
            validSrc,
            imageUrl: buildProxiedImageUrl(validSrc.toString(), scrambleMode),
          }
        : null;
    })
    .filter((entry): entry is NonNullable<typeof entry> => entry !== null);

  const pagesPerBatch = 6;
  const batches: Array<typeof pageEntries> = [];
  for (let i = 0; i < pageEntries.length; i += pagesPerBatch) {
    batches.push(pageEntries.slice(i, i + pagesPerBatch));
  }

  let succeededBatches = 0;
  let lastOcrError: string | null = null;
  const batchConcurrency = 2;

  for (let start = 0; start < batches.length; start += batchConcurrency) {
    const group = batches.slice(start, start + batchConcurrency);
    await Promise.all(
      group.map(async (batch) => {
        const descrambled: Array<{ pageNumber: number; webpBuffer: Buffer }> = [];
        for (const entry of batch) {
          try {
            const webpBuffer = await descramblePageToWebp(entry.validSrc, scrambleMode);
            descrambled.push({ pageNumber: entry.pageNumber, webpBuffer });
          } catch (err) {
            console.warn(`Descramble warning ${seriesSlug}/${chapterId} page ${entry.pageNumber}:`, err);
          }
        }

        let dialogueMap = new Map<number, CloudDialogueResult[]>();
        if (descrambled.length > 0) {
          try {
            dialogueMap = await ocrMangaPagesBatchWithGemini(descrambled);
            succeededBatches += 1;
          } catch (err) {
            const errBody =
              err && typeof err === 'object' && 'body' in err ? String((err as { body?: unknown }).body || '') : '';
            lastOcrError = `${err instanceof Error ? err.message : String(err)}${errBody ? ` — ${errBody.slice(0, 300)}` : ''}`;
            console.warn(`OCR batch warning ${seriesSlug}/${chapterId}:`, lastOcrError);
          }
        }

        for (const entry of batch) {
          panels[entry.idx] = {
            panel_id: `${chapterId}_page_${String(entry.pageNumber).padStart(3, '0')}`,
            page_number: entry.pageNumber,
            panel_index: 1,
            image_url: entry.imageUrl,
            alt: `${title} — Page ${entry.pageNumber}`,
            dialogues: dialogueMap.get(entry.pageNumber) ?? [],
          };
        }
      })
    );
  }

  if (batches.length > 0 && succeededBatches === 0 && lastOcrError) {
    throw new Error(`Cloud Gemini OCR failed: ${lastOcrError}`);
  }

  const cleanPanels = sortRawPanelsInReadingOrder(panels.filter(Boolean));
  const chapterResult = {
    chapter_id: chapterId,
    chapter_number: chapterNumber,
    title,
    title_kana: title,
    source_uri: `${episodeUrl.origin}${episodeUrl.pathname}`,
    masked_bubbles: false,
    is_live_scraped: false,
    cloud_converted: true,
    panels: cleanPanels,
  };

  fs.mkdirSync(chapterDir, { recursive: true });
  fs.writeFileSync(cachePath, JSON.stringify(chapterResult, null, 2), 'utf-8');
  return chapterResult;
}

function persistScrapedManifest(
  baseScrapedDir: string,
  publicScrapedDir: string,
  slug: string,
  englishTitle: string,
  startUrl: string,
  job: ScrapeJob
): void {
  const manifest = {
    series_slug: slug,
    english_title: englishTitle,
    series_title: job.japaneseTitle || englishTitle,
    series_title_kana: job.japaneseTitle || englishTitle,
    cover_image_url: job.coverImageUrl || '',
    source_url: startUrl,
    last_episode_url: job.lastEpisodeUrl || startUrl,
    total_pages: job.totalPages,
    public_chapter_count: job.publicChapterCount,
    generated_at: new Date().toISOString(),
    chapters: job.chapters,
  };
  const serialized = JSON.stringify(manifest, null, 2);

  for (const dir of [baseScrapedDir, publicScrapedDir]) {
    const resolvedBase = path.resolve(dir);
    const seriesDir = path.resolve(resolvedBase, slug);
    if (!seriesDir.startsWith(resolvedBase + path.sep)) continue;
    try {
      fs.mkdirSync(seriesDir, { recursive: true });
      fs.writeFileSync(path.join(seriesDir, 'manifest.json'), serialized, 'utf-8');
    } catch {
      // Ignore read-only public dir in production container
    }
  }
}

async function runAutoScrapeJob(params: {
  slug: string;
  englishTitle: string;
  startUrl: URL;
  maxChapters: number;
  baseScrapedDir: string;
  publicScrapedDir: string;
  localProcessedBase: string;
  publicProcessedBase: string;
}): Promise<ScrapeJob> {
  const {
    slug,
    englishTitle,
    startUrl,
    maxChapters,
    baseScrapedDir,
    publicScrapedDir,
    localProcessedBase,
    publicProcessedBase,
  } = params;
  const job: ScrapeJob = {
    seriesSlug: slug,
    status: 'running',
    discoveredCount: 0,
    totalPages: 0,
    publicChapterCount: 0,
    maxChapters,
    manifestUrl: `/data/scraped/${slug}/manifest.json`,
    startedAt: new Date().toISOString(),
    chapters: [],
  };
  activeScrapeJobs.set(slug, job);

  let currentUrl: URL | null = startUrl;
  const visited = new Set<string>();
  let index = 1;

  try {
    while (currentUrl && index <= maxChapters) {
      const canonical = `${currentUrl.origin}${currentUrl.pathname}`.replace(/\/+$/, '');
      if (visited.has(canonical)) break;
      visited.add(canonical);

      const payload = await fetchGigaViewerJson(currentUrl);
      const readable = (payload.readableProduct ?? payload) as Record<string, unknown>;
      const seriesMeta = (readable.series ?? {}) as Record<string, unknown>;

      if (!job.japaneseTitle && typeof seriesMeta.title === 'string' && seriesMeta.title.trim()) {
        job.japaneseTitle = seriesMeta.title.trim();
      }
      if (!job.coverImageUrl && typeof seriesMeta.thumbnailUri === 'string') {
        const validThumb = validateCdnImageUrl(seriesMeta.thumbnailUri);
        if (validThumb) {
          job.coverImageUrl = buildProxiedImageUrl(validThumb.toString(), 'none');
        }
      }

      const title =
        typeof readable.title === 'string' && readable.title.trim()
          ? readable.title.trim()
          : `Episode ${index}`;
      const isPublic = readable.isPublic !== false;
      const pageStructure = (readable.pageStructure ?? {}) as Record<string, unknown>;
      const rawPages = Array.isArray(pageStructure.pages) ? pageStructure.pages : [];
      const mainPages = rawPages.filter(
        (p) =>
          p &&
          typeof p === 'object' &&
          typeof (p as Record<string, unknown>).src === 'string' &&
          ((p as Record<string, unknown>).type === 'main' ||
            (p as Record<string, unknown>).type === 'image')
      );

      const chapterId = `chapter_${String(index).padStart(4, '0')}`;
      const hasCachedOcr = Boolean(
        findCachedProcessedChapterPath(slug, chapterId, localProcessedBase, publicProcessedBase)
      );

      job.chapters.push({
        chapter_id: chapterId,
        chapter_number: index,
        title,
        title_kana: title,
        panel_count: mainPages.length,
        data_url: hasCachedOcr
          ? `/data/processed/${slug}/${chapterId}/data.json`
          : `/api/gigaviewer/episode?seriesSlug=${encodeURIComponent(slug)}&url=${encodeURIComponent(canonical)}&chapterId=${encodeURIComponent(chapterId)}&chapterNumber=${index}`,
        source_uri: canonical,
        has_spaced_kana: hasCachedOcr,
        is_public: isPublic || mainPages.length > 0,
      });

      job.discoveredCount = job.chapters.length;
      job.totalPages += mainPages.length;
      if (isPublic || mainPages.length > 0) {
        job.publicChapterCount += 1;
      }
      job.latestTitle = title;
      job.lastEpisodeUrl = canonical;

      if (job.discoveredCount === 1 || job.discoveredCount % 15 === 0) {
        persistScrapedManifest(baseScrapedDir, publicScrapedDir, slug, englishTitle, startUrl.toString(), job);
      }

      const nextRaw =
        typeof readable.nextReadableProductUri === 'string'
          ? readable.nextReadableProductUri.trim()
          : '';
      if (!nextRaw) break;

      let resolvedNext: URL | null = null;
      try {
        const candidate = new URL(nextRaw, currentUrl.origin);
        resolvedNext = validatePublisherUrl(candidate.toString());
      } catch {
        resolvedNext = null;
      }
      currentUrl = resolvedNext;
      index += 1;

      // Polite short delay between episode metadata fetches
      await new Promise((r) => setTimeout(r, 45));
    }

    persistScrapedManifest(baseScrapedDir, publicScrapedDir, slug, englishTitle, startUrl.toString(), job);
    job.status = 'completed';
    job.finishedAt = new Date().toISOString();
    return job;
  } catch (err) {
    if (job.chapters.length > 0) {
      persistScrapedManifest(baseScrapedDir, publicScrapedDir, slug, englishTitle, startUrl.toString(), job);
    }
    job.status = job.chapters.length > 0 ? 'completed' : 'error';
    job.error = err instanceof Error ? err.message : 'Auto-scrape interrupted';
    job.finishedAt = new Date().toISOString();
    return job;
  }
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '512kb' }));

  const localProcessedBase = path.resolve(__dirname, 'data', 'processed');
  const publicProcessedBase = path.resolve(__dirname, 'public', 'data', 'processed');
  const localScrapedBase = path.resolve(__dirname, 'data', 'scraped');
  const publicScrapedBase = path.resolve(__dirname, 'public', 'data', 'scraped');
  const localUploadsBase = path.resolve(__dirname, 'data', 'uploads');

  app.use('/data/processed', createSafeStaticMiddleware(localProcessedBase));
  app.use('/data/processed', createSafeStaticMiddleware(publicProcessedBase));
  app.use('/data/scraped', createSafeStaticMiddleware(localScrapedBase));
  app.use('/data/scraped', createSafeStaticMiddleware(publicScrapedBase));
  app.use('/data/uploads', createSafeStaticMiddleware(localUploadsBase));

  // 1. Live GigaViewer image proxy & 4x4 tile descrambler (strict CDN host allowlist)
  app.get('/api/gigaviewer/page', async (req, res) => {
    const rawSrc = typeof req.query.src === 'string' ? req.query.src : '';
    const scramble = req.query.scramble === 'none' ? 'none' : 'baku';
    const validCdnUrl = validateCdnImageUrl(rawSrc);
    if (!validCdnUrl) {
      res.status(400).json({ error: 'Invalid or disallowed GigaViewer image CDN URL.' });
      return;
    }

    try {
      const webpOut = await descramblePageToWebp(validCdnUrl, scramble);
      res.setHeader('Content-Type', 'image/webp');
      res.setHeader('Cache-Control', 'public, max-age=604800, immutable');
      res.send(webpOut);
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Failed to fetch or descramble manga page.',
      });
    }
  });

  // 2. Live On-Demand GigaViewer Episode Loader (returns cached spaced-kana if converted, else live descrambled pages)
  app.get('/api/gigaviewer/episode', async (req, res) => {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url : '';
    const seriesSlug =
      typeof req.query.seriesSlug === 'string' && SLUG_RE.test(req.query.seriesSlug)
        ? req.query.seriesSlug
        : '';
    const chapterId =
      typeof req.query.chapterId === 'string' && CHAPTER_ID_RE.test(req.query.chapterId)
        ? req.query.chapterId
        : 'chapter_0001';
    const chapterNumber = Math.max(1, Math.min(10000, Number(req.query.chapterNumber) || 1));

    // Serve cached cloud-converted spaced-kana chapter if already processed (local or bundled public)
    if (seriesSlug) {
      const cachedPath = findCachedProcessedChapterPath(
        seriesSlug,
        chapterId,
        localProcessedBase,
        publicProcessedBase
      );
      if (cachedPath) {
        try {
          const cached = JSON.parse(fs.readFileSync(cachedPath, 'utf-8')) as Record<string, unknown>;
          if (Array.isArray(cached.panels)) {
            cached.panels = sortRawPanelsInReadingOrder(
              cached.panels as Array<Record<string, unknown>>
            );
          }
          res.json(cached);
          return;
        } catch {
          // Fall through to live fetch
        }
      }
    }

    const validUrl = validatePublisherUrl(rawUrl);
    if (!validUrl) {
      res.status(400).json({ error: 'Invalid or unsupported GigaViewer episode URL.' });
      return;
    }

    try {
      const payload = await fetchGigaViewerJson(validUrl);
      const readable = (payload.readableProduct ?? payload) as Record<string, unknown>;
      const title =
        typeof readable.title === 'string' && readable.title.trim()
          ? readable.title.trim()
          : `Chapter ${chapterNumber}`;
      const isPublic = readable.isPublic !== false;
      const pageStructure = (readable.pageStructure ?? {}) as Record<string, unknown>;
      const scrambleMode = pageStructure.choJuGiga === 'baku' ? 'baku' : 'none';
      const rawPages = Array.isArray(pageStructure.pages) ? pageStructure.pages : [];

      const mainPages = rawPages.filter(
        (p): p is Record<string, unknown> =>
          Boolean(p) &&
          typeof p === 'object' &&
          typeof (p as Record<string, unknown>).src === 'string' &&
          ((p as Record<string, unknown>).type === 'main' ||
            (p as Record<string, unknown>).type === 'image')
      );

      const panels = sortRawPanelsInReadingOrder(
        mainPages
          .map((p, idx) => {
            const validSrc = validateCdnImageUrl(String(p.src));
            if (!validSrc) return null;
            return {
              panel_id: `${chapterId}_page_${String(idx + 1).padStart(3, '0')}`,
              page_number: idx + 1,
              panel_index: 1,
              image_url: buildProxiedImageUrl(validSrc.toString(), scrambleMode),
              alt: `${title} — Page ${idx + 1}`,
              dialogues: [],
            };
          })
          .filter((p): p is NonNullable<typeof p> => p !== null)
      );

      res.json({
        chapter_id: chapterId,
        chapter_number: chapterNumber,
        title,
        title_kana: title,
        source_uri: `${validUrl.origin}${validUrl.pathname}`,
        masked_bubbles: false,
        is_live_scraped: true,
        requires_purchase: !isPublic && panels.length === 0,
        panels,
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Unable to fetch episode pages from publisher.',
      });
    }
  });

  // 3. Cloud Backend Chapter Spaced-Kana OCR Converter (Gemini Vision server-side)
  app.post('/api/series/convert-chapter', async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const seriesSlug = typeof body.seriesSlug === 'string' ? body.seriesSlug.trim().toLowerCase() : '';
    const chapterId = typeof body.chapterId === 'string' ? body.chapterId.trim() : '';
    const chapterNumber = Math.max(1, Math.min(10000, Number(body.chapterNumber) || 1));
    const rawEpisodeUrl = typeof body.episodeUrl === 'string' ? body.episodeUrl.trim() : '';
    const force = Boolean(body.force);

    if (!SLUG_RE.test(seriesSlug) || !CHAPTER_ID_RE.test(chapterId)) {
      res.status(400).json({ error: 'Invalid seriesSlug or chapterId.' });
      return;
    }

    const validEpisodeUrl = validatePublisherUrl(rawEpisodeUrl);
    if (!validEpisodeUrl) {
      res.status(400).json({ error: 'Valid allowlisted GigaViewer episodeUrl is required.' });
      return;
    }

    if (!getGeminiClient()) {
      res.status(503).json({
        error: 'Cloud OCR service is temporarily unavailable. Please try again shortly.',
      });
      return;
    }

    try {
      const converted = await convertSingleChapterCloud({
        seriesSlug,
        chapterId,
        chapterNumber,
        episodeUrl: validEpisodeUrl,
        localProcessedBase,
        force,
      });
      res.json(converted);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Cloud chapter conversion failed.';
      res.status(502).json({ error: message });
    }
  });

  // 4. Backend Auto-Scrape Crawler (Episode 1 -> Latest chain across ALL 100s of episodes)
  app.post('/api/series/auto-scrape', (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const seriesSlug = typeof body.seriesSlug === 'string' ? body.seriesSlug.trim().toLowerCase() : '';
    const englishTitle =
      typeof body.englishTitle === 'string' && body.englishTitle.trim()
        ? body.englishTitle.trim().slice(0, 160)
        : seriesSlug;
    const rawStartUrl = typeof body.startUrl === 'string' ? body.startUrl.trim() : '';
    const requestedMax = Number(body.maxChapters);
    const maxChapters =
      Number.isFinite(requestedMax) && requestedMax >= 1
        ? Math.min(1000, Math.round(requestedMax))
        : 1000;

    if (!SLUG_RE.test(seriesSlug)) {
      res.status(400).json({ error: 'Invalid seriesSlug format.' });
      return;
    }

    const parsedStartUrl = validatePublisherUrl(rawStartUrl);
    if (!parsedStartUrl) {
      res.status(400).json({
        error: 'Start URL must be an https:// link on a supported GigaViewer manga publisher.',
      });
      return;
    }

    const existing = activeScrapeJobs.get(seriesSlug);
    if (existing && existing.status === 'running') {
      res.json(existing);
      return;
    }

    void runAutoScrapeJob({
      slug: seriesSlug,
      englishTitle,
      startUrl: parsedStartUrl,
      maxChapters,
      baseScrapedDir: localScrapedBase,
      publicScrapedDir: publicScrapedBase,
      localProcessedBase,
      publicProcessedBase,
    });

    const started = activeScrapeJobs.get(seriesSlug);
    res.status(202).json(
      started ?? {
        seriesSlug,
        status: 'running',
        discoveredCount: 0,
        totalPages: 0,
        publicChapterCount: 0,
        maxChapters,
        chapters: [],
      }
    );
  });

  // 5. Cloud Batch Convert All Manga (All Series, All Chapters)
  app.post('/api/series/convert-all', (req, res) => {
    if (batchConvertState.status === 'running') {
      res.json(batchConvertState);
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const runCloudOcr = Boolean(body.runCloudOcr);
    const ocrChaptersPerSeries = Math.max(
      0,
      Math.min(1000, Number(body.ocrChaptersPerSeries) || (runCloudOcr ? 1000 : 0))
    );

    let targets: Array<{ seriesSlug: string; englishTitle: string; startUrl: string }> = [];
    if (Array.isArray(body.series) && body.series.length > 0) {
      targets = body.series
        .map((s) => {
          const obj = s as Record<string, unknown>;
          return {
            seriesSlug: String(obj.seriesSlug || obj.series_slug || '').trim().toLowerCase(),
            englishTitle: String(obj.englishTitle || obj.english_title || obj.series_title || '').trim(),
            startUrl: String(obj.startUrl || obj.start_url || '').trim(),
          };
        })
        .filter((s) => SLUG_RE.test(s.seriesSlug) && Boolean(validatePublisherUrl(s.startUrl)));
    } else {
      try {
        const libPath = path.resolve(__dirname, 'public', 'data', 'processed', 'library.json');
        const lib = JSON.parse(fs.readFileSync(libPath, 'utf-8')) as {
          series?: Array<Record<string, unknown>>;
        };
        targets = (lib.series || [])
          .map((s) => ({
            seriesSlug: String(s.series_slug || '').trim().toLowerCase(),
            englishTitle: String(s.english_title || s.series_title || '').trim(),
            startUrl: String(s.start_url || '').trim(),
          }))
          .filter((s) => SLUG_RE.test(s.seriesSlug) && Boolean(validatePublisherUrl(s.startUrl)));
      } catch {
        targets = [];
      }
    }

    if (targets.length === 0) {
      res.status(400).json({ error: 'No valid manga series with supported GigaViewer URLs provided.' });
      return;
    }

    batchConvertState = {
      status: 'running',
      totalSeries: targets.length,
      completedSeries: 0,
      totalChaptersDiscovered: 0,
      totalPagesDiscovered: 0,
      ocrConvertedChapters: 0,
      startedAt: new Date().toISOString(),
      seriesSummary: targets.map((t) => ({
        seriesSlug: t.seriesSlug,
        englishTitle: t.englishTitle,
        chapterCount: 0,
        publicChapterCount: 0,
        totalPages: 0,
        ocrConvertedCount: 0,
        status: 'pending',
      })),
    };

    void (async () => {
      try {
        for (let i = 0; i < targets.length; i += 1) {
          const target = targets[i];
          const parsedUrl = validatePublisherUrl(target.startUrl);
          if (!parsedUrl) continue;

          batchConvertState.currentSeries = target.englishTitle;
          batchConvertState.seriesSummary[i].status = 'crawling';

          const job = await runAutoScrapeJob({
            slug: target.seriesSlug,
            englishTitle: target.englishTitle,
            startUrl: parsedUrl,
            maxChapters: 1000,
            baseScrapedDir: localScrapedBase,
            publicScrapedDir: publicScrapedBase,
            localProcessedBase,
            publicProcessedBase,
          });

          batchConvertState.seriesSummary[i].chapterCount = job.discoveredCount;
          batchConvertState.seriesSummary[i].publicChapterCount = job.publicChapterCount;
          batchConvertState.seriesSummary[i].totalPages = job.totalPages;
          batchConvertState.totalChaptersDiscovered += job.discoveredCount;
          batchConvertState.totalPagesDiscovered += job.totalPages;

          // Optionally run cloud Gemini OCR spaced-kana conversion over public chapters
          if (runCloudOcr && getGeminiClient() && ocrChaptersPerSeries > 0) {
            batchConvertState.seriesSummary[i].status = 'converting_ocr';
            let convertedHere = 0;
            for (const ch of job.chapters) {
              if (convertedHere >= ocrChaptersPerSeries) break;
              if (!ch.is_public || ch.panel_count === 0) continue;
              const chUrl = validatePublisherUrl(ch.source_uri);
              if (!chUrl) continue;
              batchConvertState.currentChapter = ch.title;
              try {
                await convertSingleChapterCloud({
                  seriesSlug: target.seriesSlug,
                  chapterId: ch.chapter_id,
                  chapterNumber: ch.chapter_number,
                  episodeUrl: chUrl,
                  localProcessedBase,
                });
                ch.has_spaced_kana = true;
                ch.data_url = `/data/processed/${target.seriesSlug}/${ch.chapter_id}/data.json`;
                convertedHere += 1;
                batchConvertState.ocrConvertedChapters += 1;
                batchConvertState.seriesSummary[i].ocrConvertedCount = convertedHere;
              } catch {
                // Continue converting remaining chapters if one fails
              }
            }
            persistScrapedManifest(
              localScrapedBase,
              publicScrapedBase,
              target.seriesSlug,
              target.englishTitle,
              target.startUrl,
              job
            );
          }

          batchConvertState.seriesSummary[i].status = 'completed';
          batchConvertState.completedSeries += 1;
        }
        batchConvertState.status = 'completed';
        batchConvertState.currentSeries = undefined;
        batchConvertState.currentChapter = undefined;
        batchConvertState.finishedAt = new Date().toISOString();
      } catch (err) {
        batchConvertState.status = 'error';
        batchConvertState.error = err instanceof Error ? err.message : 'Batch cloud conversion failed.';
        batchConvertState.finishedAt = new Date().toISOString();
      }
    })();

    res.status(202).json(batchConvertState);
  });

  app.get('/api/series/convert-all-status', (_req, res) => {
    if (batchConvertState.status !== 'running') {
      res.json(batchConvertState);
      return;
    }
    let liveChapters = 0;
    let livePages = 0;
    const liveSummary = batchConvertState.seriesSummary.map((item) => {
      const liveJob = activeScrapeJobs.get(item.seriesSlug);
      if (item.status === 'crawling' && liveJob) {
        liveChapters += liveJob.discoveredCount;
        livePages += liveJob.totalPages;
        return {
          ...item,
          chapterCount: liveJob.discoveredCount,
          publicChapterCount: liveJob.publicChapterCount,
          totalPages: liveJob.totalPages,
        };
      }
      liveChapters += item.chapterCount;
      livePages += item.totalPages;
      return item;
    });
    res.json({
      ...batchConvertState,
      totalChaptersDiscovered: liveChapters,
      totalPagesDiscovered: livePages,
      seriesSummary: liveSummary,
    });
  });

  // 6. Poll Live Auto-Scrape Status (checks in-memory, data/scraped, and public/data/scraped)
  app.get('/api/series/scrape-status/:slug', (req, res) => {
    const slug = String(req.params.slug || '').trim().toLowerCase();
    if (!SLUG_RE.test(slug)) {
      res.status(400).json({ error: 'Invalid series slug.' });
      return;
    }

    const liveJob = activeScrapeJobs.get(slug);
    if (liveJob) {
      res.json(liveJob);
      return;
    }

    const candidateManifests = [
      path.resolve(localScrapedBase, slug, 'manifest.json'),
      path.resolve(publicScrapedBase, slug, 'manifest.json'),
    ];

    for (const manifestPath of candidateManifests) {
      const base = manifestPath.includes(`${path.sep}public${path.sep}`)
        ? publicScrapedBase
        : localScrapedBase;
      if (manifestPath.startsWith(base + path.sep) && fs.existsSync(manifestPath)) {
        try {
          const parsed = JSON.parse(fs.readFileSync(manifestPath, 'utf-8')) as Record<string, unknown>;
          const rawChapters = Array.isArray(parsed.chapters)
            ? (parsed.chapters as Array<Record<string, unknown>>)
            : [];
          const chapters = sortRawChaptersInOrder(rawChapters).map((ch) => {
            const chapterId = typeof ch.chapter_id === 'string' ? ch.chapter_id : '';
            const hasCached =
              chapterId &&
              CHAPTER_ID_RE.test(chapterId) &&
              Boolean(
                findCachedProcessedChapterPath(
                  slug,
                  chapterId,
                  localProcessedBase,
                  publicProcessedBase
                )
              );
            if (!hasCached) return ch;
            return {
              ...ch,
              has_spaced_kana: true,
              data_url: `/data/processed/${slug}/${chapterId}/data.json`,
            };
          });
          res.json({
            seriesSlug: slug,
            status: 'completed',
            discoveredCount: chapters.length,
            totalPages: typeof parsed.total_pages === 'number' ? parsed.total_pages : 0,
            publicChapterCount:
              typeof parsed.public_chapter_count === 'number'
                ? parsed.public_chapter_count
                : chapters.length,
            maxChapters: chapters.length,
            japaneseTitle: typeof parsed.series_title === 'string' ? parsed.series_title : undefined,
            coverImageUrl: typeof parsed.cover_image_url === 'string' ? parsed.cover_image_url : undefined,
            lastEpisodeUrl: typeof parsed.last_episode_url === 'string' ? parsed.last_episode_url : undefined,
            manifestUrl: `/data/scraped/${slug}/manifest.json`,
            chapters,
          });
          return;
        } catch {
          // Try next candidate
        }
      }
    }

    res.json({
      seriesSlug: slug,
      status: 'idle',
      discoveredCount: 0,
      totalPages: 0,
      publicChapterCount: 0,
      maxChapters: 1000,
      chapters: [],
    });
  });

  // 7. Upload Local Python Pipeline Output Folder (manifest.json + chapter data.json + WebP panels)
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: {
      fileSize: 12 * 1024 * 1024,
      files: 250,
    },
  });

  app.post('/api/upload/processed', upload.array('files', 250), (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const seriesSlug = typeof body.seriesSlug === 'string' ? body.seriesSlug.trim().toLowerCase() : '';
    const englishTitle =
      typeof body.englishTitle === 'string' && body.englishTitle.trim()
        ? body.englishTitle.trim().slice(0, 160)
        : seriesSlug;
    const japaneseTitle =
      typeof body.japaneseTitle === 'string' && body.japaneseTitle.trim()
        ? body.japaneseTitle.trim().slice(0, 160)
        : englishTitle;
    const titleKana =
      typeof body.titleKana === 'string' && body.titleKana.trim()
        ? body.titleKana.trim().slice(0, 200)
        : japaneseTitle;
    const startUrl =
      typeof body.startUrl === 'string' && body.startUrl.trim()
        ? body.startUrl.trim().slice(0, 500)
        : 'https://tonarinoyj.jp/';

    if (!SLUG_RE.test(seriesSlug)) {
      res.status(400).json({ error: 'Invalid series slug (use lowercase letters, numbers, and hyphens).' });
      return;
    }

    const uploadedFiles = (req.files as Express.Multer.File[] | undefined) ?? [];
    if (uploadedFiles.length === 0) {
      res.status(400).json({ error: 'No files were uploaded.' });
      return;
    }

    let relativePaths: string[] = [];
    if (typeof body.relativePaths === 'string') {
      try {
        const parsed = JSON.parse(body.relativePaths);
        if (Array.isArray(parsed)) {
          relativePaths = parsed.map((p) => String(p));
        }
      } catch {
        relativePaths = [];
      }
    }

    const seriesUploadDir = path.resolve(localUploadsBase, seriesSlug);
    if (!seriesUploadDir.startsWith(localUploadsBase + path.sep)) {
      res.status(403).json({ error: 'Forbidden destination path.' });
      return;
    }
    fs.mkdirSync(seriesUploadDir, { recursive: true });

    const savedImageMap = new Map<string, string>();
    const parsedChapters: Array<Record<string, unknown>> = [];
    let firstImageUrl = '';
    let coverUploadUrl = '';

    for (let i = 0; i < uploadedFiles.length; i += 1) {
      const file = uploadedFiles[i];
      const relRaw = (relativePaths[i] || file.originalname || '').replace(/\\/g, '/');
      const ext = path.extname(relRaw).toLowerCase();
      if (!ALLOWED_UPLOAD_EXTS.has(ext)) continue;

      const segments = relRaw
        .split('/')
        .map((seg) => seg.replace(/[^a-zA-Z0-9._-]/g, '_'))
        .filter((seg) => seg && seg !== '.' && seg !== '..');

      if (segments.length === 0) continue;

      const chapterSegIdx = segments.findIndex((s) => /^chapter_\d+/i.test(s));
      const cleanRel =
        chapterSegIdx >= 0
          ? segments.slice(chapterSegIdx).join('/')
          : segments[segments.length - 1];

      const destPath = path.resolve(seriesUploadDir, cleanRel);
      if (!destPath.startsWith(seriesUploadDir + path.sep)) continue;

      fs.mkdirSync(path.dirname(destPath), { recursive: true });

      if (ext === '.json') {
        try {
          const parsed = JSON.parse(file.buffer.toString('utf-8')) as Record<string, unknown>;
          if (typeof parsed.chapter_id === 'string' && Array.isArray(parsed.panels)) {
            parsedChapters.push({ ...parsed, __relPath: cleanRel });
          }
        } catch {
          // Skip invalid JSON
        }
      } else {
        fs.writeFileSync(destPath, file.buffer);
        const publicUrl = `/data/uploads/${seriesSlug}/${cleanRel}`;
        savedImageMap.set(cleanRel, publicUrl);
        savedImageMap.set(path.basename(cleanRel), publicUrl);
        if (!firstImageUrl) firstImageUrl = publicUrl;
        if (/cover/i.test(path.basename(cleanRel))) {
          coverUploadUrl = publicUrl;
        }
      }
    }

    if (parsedChapters.length === 0) {
      res.status(400).json({
        error:
          'No valid chapter data.json files found in the uploaded folder. Run process.py first, then upload the data/processed/<series_slug> folder.',
      });
      return;
    }

    const chapterSummaries: Array<Record<string, unknown>> = [];
    const fullChapters: Array<Record<string, unknown>> = [];

    for (let idx = 0; idx < parsedChapters.length; idx += 1) {
      const ch = parsedChapters[idx];
      const chapterId = String(ch.chapter_id || `chapter_${String(idx + 1).padStart(4, '0')}`)
        .replace(/[^a-zA-Z0-9_-]/g, '_')
        .slice(0, 80);
      const chapterNumber =
        typeof ch.chapter_number === 'number' && Number.isFinite(ch.chapter_number)
          ? ch.chapter_number
          : idx + 1;
      const rawPanels = Array.isArray(ch.panels) ? (ch.panels as Array<Record<string, unknown>>) : [];

      const rewrittenPanels = sortRawPanelsInReadingOrder(
        rawPanels.map((panel, pIdx) => {
          const origUrl = String(panel.image_url || '');
          const baseName = path.basename(origUrl.split('?')[0]);
          const chapterKey = `${chapterId}/${baseName}`;
          const resolvedImg =
            savedImageMap.get(chapterKey) ||
            savedImageMap.get(baseName) ||
            (origUrl.startsWith('/data/') || origUrl.startsWith('/src/assets/') || origUrl.startsWith('https://')
              ? origUrl
              : firstImageUrl);
          return {
            ...panel,
            panel_id: String(panel.panel_id || `${chapterId}_panel_${String(pIdx + 1).padStart(3, '0')}`),
            image_url: resolvedImg,
            dialogues: Array.isArray(panel.dialogues) ? panel.dialogues : [],
          };
        })
      );

      const chapterDir = path.resolve(seriesUploadDir, chapterId);
      if (!chapterDir.startsWith(seriesUploadDir + path.sep)) continue;
      fs.mkdirSync(chapterDir, { recursive: true });

      const cleanChapterData = {
        chapter_id: chapterId,
        chapter_number: chapterNumber,
        title: String(ch.title || `Chapter ${chapterNumber}`).slice(0, 200),
        title_kana: String(ch.title_kana || ch.title || `Chapter ${chapterNumber}`).slice(0, 250),
        source_uri: typeof ch.source_uri === 'string' ? ch.source_uri.slice(0, 500) : '',
        masked_bubbles: Boolean(ch.masked_bubbles),
        panels: rewrittenPanels,
      };

      fs.writeFileSync(
        path.join(chapterDir, 'data.json'),
        JSON.stringify(cleanChapterData, null, 2),
        'utf-8'
      );

      const dataUrl = `/data/uploads/${seriesSlug}/${chapterId}/data.json`;
      chapterSummaries.push({
        chapter_id: chapterId,
        chapter_number: chapterNumber,
        title: cleanChapterData.title,
        title_kana: cleanChapterData.title_kana,
        panel_count: rewrittenPanels.length,
        data_url: dataUrl,
        source_uri: cleanChapterData.source_uri,
        has_spaced_kana: true,
      });
      fullChapters.push({ ...cleanChapterData, data_url: dataUrl, has_spaced_kana: true });
    }

    const sortedSummaries = sortRawChaptersInOrder(chapterSummaries);
    const sortedFullChapters = sortRawChaptersInOrder(fullChapters);

    const coverImageUrl = coverUploadUrl || firstImageUrl;
    const manifest = {
      series_slug: seriesSlug,
      english_title: englishTitle,
      series_title: japaneseTitle,
      series_title_kana: titleKana,
      cover_image_url: coverImageUrl,
      source_url: startUrl,
      generated_at: new Date().toISOString(),
      chapters: sortedSummaries,
    };

    fs.writeFileSync(
      path.join(seriesUploadDir, 'manifest.json'),
      JSON.stringify(manifest, null, 2),
      'utf-8'
    );

    res.json({
      seriesSlug,
      manifestUrl: `/data/uploads/${seriesSlug}/manifest.json`,
      coverImageUrl,
      uploadedImageCount: savedImageMap.size / 2,
      chapterCount: sortedSummaries.length,
      manifest,
      chapters: sortedFullChapters,
    });
  });

  // 8. Live GigaViewer update checker endpoint
  app.post('/api/series/check-updates', async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const seriesSlug = typeof body.seriesSlug === 'string' ? body.seriesSlug.trim().toLowerCase() : '';
    const rawUrl =
      typeof body.lastEpisodeUrl === 'string' && body.lastEpisodeUrl.trim()
        ? body.lastEpisodeUrl
        : typeof body.startUrl === 'string'
        ? body.startUrl
        : '';

    if (!SLUG_RE.test(seriesSlug)) {
      res.status(400).json({ error: 'Invalid seriesSlug format.' });
      return;
    }

    const parsedUrl = validatePublisherUrl(rawUrl);
    if (!parsedUrl) {
      res.status(400).json({
        error: 'Episode URL must be an https:// link on a supported GigaViewer manga publisher.',
      });
      return;
    }

    const checkedAt = new Date().toISOString();
    const cliCommand = `python pipeline/scrape.py --series-slug ${seriesSlug} --start-url "${parsedUrl.toString()}" --update && python pipeline/process.py --series-slug ${seriesSlug} --mask-bubbles`;

    try {
      const payload = await fetchGigaViewerJson(parsedUrl);
      const readable = (payload.readableProduct ?? {}) as Record<string, unknown>;
      const latestTitle = typeof readable.title === 'string' ? readable.title : undefined;
      const hasNext = Boolean(readable.nextReadableProductUri);

      res.json({
        series_slug: seriesSlug,
        checked_at: checkedAt,
        status: hasNext ? 'updates_available' : 'up_to_date',
        latest_remote_title: latestTitle,
        discovered_new_episodes: hasNext ? 1 : 0,
        message: hasNext
          ? `Newer chapters are available after "${latestTitle ?? 'last checked episode'}"! Click Auto-Scrape All Episodes or Cloud Convert All to crawl every chapter live.`
          : `Checked "${latestTitle ?? seriesSlug}" — currently at the latest available episode.`,
        cli_command: cliCommand,
      });
    } catch {
      res.json({
        series_slug: seriesSlug,
        checked_at: checkedAt,
        status: 'offline_or_unreachable',
        message:
          'Could not reach the remote publisher directly right now. Use the resumable Linux command below and upload the processed folder directly to KanaPanel.',
        cli_command: cliCommand,
      });
    }
  });

  // 9. Japanese Pronunciation TTS via Gemini 3.8 Flash Lite TTS (v1beta audioAi)
  app.post('/api/tts/speak', async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const rawText = typeof body.text === 'string' ? body.text.trim() : '';
    const requestedVoice = typeof body.voice === 'string' ? body.voice.trim() : 'Kore';
    const voice = ALLOWED_TTS_VOICES.has(requestedVoice) ? requestedVoice : 'Kore';
    const kind = body.kind === 'word' ? 'word' : 'sentence';

    if (!rawText || rawText.length > 600) {
      res.status(400).json({ error: 'Please provide Japanese text between 1 and 600 characters.' });
      return;
    }

    const cacheKey = `${voice}|${kind}|${rawText}`;
    const cachedWav = ttsWavCache.get(cacheKey);
    if (cachedWav) {
      res.setHeader('Content-Type', 'audio/wav');
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.send(cachedWav);
      return;
    }

    if (!audioAi) {
      res.json({ fallback: 'browser' });
      return;
    }

    try {
      const style =
        kind === 'word'
          ? 'Clear, articulate native Japanese dictionary pronunciation at a steady pace'
          : 'Natural, expressive native Japanese manga dialogue reading with clear diction';

      const interaction = await audioAi.interactions.create({
        model: 'gemini-3.8-flash-lite-tts',
        input: [
          {
            type: 'text',
            text: rawText,
            annotations: [
              {
                type: 'speech_metadata',
                style,
              },
            ],
          },
        ],
        response_format: { type: 'audio' },
        generation_config: {
          speech_config: [
            {
              language: 'ja-JP',
              voice,
            },
          ],
        },
        store: false,
      });

      const audioData = interaction.output_audio?.data;
      if (!audioData) {
        res.status(502).json({ error: 'No audio returned by Japanese voice generator.' });
        return;
      }

      const wavBuffer = Buffer.from(audioData, 'base64');
      if (ttsWavCache.size >= MAX_TTS_CACHE_ITEMS) {
        const oldestKey = ttsWavCache.keys().next().value;
        if (oldestKey) ttsWavCache.delete(oldestKey);
      }
      ttsWavCache.set(cacheKey, wavBuffer);

      res.setHeader('Content-Type', 'audio/wav');
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.send(wavBuffer);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Could not synthesize Japanese pronunciation audio.';
      res.status(502).json({ error: message });
    }
  });

  // 10. Contextual Japanese Word Translation via Gemini Interactions API (server-side, cached)
  const wordTranslationCache = new Map<string, { translation: string; kanji: string }>();
  const MAX_WORD_TRANSLATION_CACHE = 500;
  const WORD_TRANSLATION_SCHEMA = {
    type: 'object',
    properties: {
      translation: {
        type: 'string',
        description:
          'Concise, natural English translation of the specific Japanese word as used in the sentence (e.g. "suddenly; all of a sudden"). Max 10 words, no extra commentary.',
      },
      kanji: {
        type: 'string',
        description:
          'Standard Japanese kanji/surface form matching the word in context (e.g. "突如"), or empty string if normally written only in kana.',
      },
    },
    required: ['translation', 'kanji'],
  };

  app.post('/api/translate/word', async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const word = typeof body.word === 'string' ? body.word.trim() : '';
    const sentenceKana =
      typeof body.sentenceKana === 'string' ? body.sentenceKana.trim().slice(0, 400) : '';
    const sentenceJp =
      typeof body.sentenceJp === 'string' ? body.sentenceJp.trim().slice(0, 400) : '';
    const sentenceTranslation =
      typeof body.sentenceTranslation === 'string'
        ? body.sentenceTranslation.trim().slice(0, 400)
        : '';

    if (!word || word.length > 80) {
      res.status(400).json({ error: 'Please provide a Japanese word between 1 and 80 characters.' });
      return;
    }

    const cacheKey = `${word}|${sentenceJp || sentenceKana}`;
    const cached = wordTranslationCache.get(cacheKey);
    if (cached) {
      wordTranslationCache.delete(cacheKey);
      wordTranslationCache.set(cacheKey, cached);
      res.json(cached);
      return;
    }

    const geminiClient = getGeminiClient();
    if (!geminiClient) {
      res.status(503).json({ error: 'Translation service unavailable.' });
      return;
    }

    const contextLines = [
      `Target word (kana): ${word}`,
      sentenceJp ? `Original sentence (Japanese): ${sentenceJp}` : '',
      sentenceKana ? `Sentence (spaced kana): ${sentenceKana}` : '',
      sentenceTranslation ? `Sentence English meaning: ${sentenceTranslation}` : '',
    ]
      .filter(Boolean)
      .join('\n');

    const attempts: Array<{ model: string; thinking: 'minimal' | 'low' }> = [
      { model: 'gemini-3.5-flash-lite', thinking: 'minimal' },
      { model: 'gemini-4-hydrogen', thinking: 'low' },
    ];

    let lastErr: unknown = null;
    for (const cfg of attempts) {
      try {
        const interaction = await geminiClient.interactions.create({
          model: cfg.model,
          system_instruction:
            'You are a concise Japanese-to-English manga dictionary. Given a single Japanese word in kana and its surrounding sentence, return ONLY its accurate contextual English meaning (short dictionary gloss, e.g. "suddenly; all of a sudden" or "older brother") and its standard kanji form in that sentence (or empty string if usually kana-only). Never add instructions or explanations.',
          input: contextLines,
          generation_config: { thinking_level: cfg.thinking },
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: WORD_TRANSLATION_SCHEMA,
          },
          store: false,
        });

        const rawText = interaction.output_text?.trim() || '{}';
        const parsed = JSON.parse(rawText) as { translation?: string; kanji?: string };
        const translation =
          typeof parsed.translation === 'string' ? parsed.translation.trim().slice(0, 160) : '';
        const kanji = typeof parsed.kanji === 'string' ? parsed.kanji.trim().slice(0, 80) : '';

        if (!translation) {
          throw new Error('Empty translation returned.');
        }

        const result = { translation, kanji };
        if (wordTranslationCache.size >= MAX_WORD_TRANSLATION_CACHE) {
          const oldest = wordTranslationCache.keys().next().value;
          if (oldest) wordTranslationCache.delete(oldest);
        }
        wordTranslationCache.set(cacheKey, result);
        res.json(result);
        return;
      } catch (err) {
        lastErr = err;
      }
    }

    res.status(502).json({
      error: lastErr instanceof Error ? lastErr.message : 'Could not translate word right now.',
    });
  });

  const httpServer = http.createServer(app);

  if (!IS_PROD) {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ws: { server: httpServer },
        hmr: process.env.DISABLE_HMR === 'true' ? false : { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`KanaPanel server running at http://0.0.0.0:${PORT}`);
  });
}

void startServer();
