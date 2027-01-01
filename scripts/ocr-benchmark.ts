import { spawnSync } from 'node:child_process';
import { performance } from 'node:perf_hooks';
import sharp from 'sharp';
import { GoogleGenAI } from '@google/genai';
import type { NormalizedBox2D } from '../src/types/reader';
import { readGalleryOcrPage } from '../src/utils/galleryOcrPilot';
import { PAGE_READING_INSTRUCTION, PAGE_READING_PROMPT, pageReadingSchema, parsePageReading } from '../src/utils/pageReading';
import { box2dToPixelRect, detectPanelBoxesFromGrayscale, sortPanelBoxes } from '../src/utils/panelSplitter';

const fixtures = ['free-cat-clock-en', 'free-cat-clock-ja', 'free-cat-clock-th', 'free-cat-clock-ar'];
const languages: Record<string, string> = { en: 'eng', ja: 'jpn+jpn_vert', th: 'tha', ar: 'ara' };
const letters = (text: string) => Array.from(text.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, ''));

function edits(expected: string, actual: string) {
  const a = letters(expected);
  const b = letters(actual);
  let row = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (const [i, char] of a.entries()) {
    const next = [i + 1];
    for (const [j, candidate] of b.entries()) {
      next[j + 1] = Math.min(row[j + 1] + 1, next[j] + 1, row[j] + Number(char !== candidate));
    }
    row = next;
  }
  return { edits: row[b.length], chars: a.length };
}

function overlap(a: NormalizedBox2D, b: NormalizedBox2D) {
  const area = (box: NormalizedBox2D) => (box[2] - box[0]) * (box[3] - box[1]);
  const intersection = Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) *
    Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));
  return intersection / (area(a) + area(b) - intersection);
}

function textRecognition(image: Buffer, model: string, segment: number): string {
  const args = ['stdin', 'stdout', '-l', model, '--psm', String(segment)];
  if (process.env.TESSDATA_PREFIX) args.push('--tessdata-dir', process.env.TESSDATA_PREFIX);
  const child = spawnSync('tesseract', args, { input: image, encoding: 'utf8', timeout: 30_000 });
  if (child.error || child.status !== 0) throw new Error(`Tesseract failed for ${model}. Check that tesseract and the .traineddata files are installed.`);
  return child.stdout;
}

function panelScore(detected: NormalizedBox2D[], reference: NormalizedBox2D[]) {
  const paired = new Set<number>();
  const order: number[] = [];
  for (const candidate of detected) {
    const match = reference.map((box, index) => ({ index, iou: overlap(candidate, box) }))
      .filter(({ index, iou }) => iou >= 0.5 && !paired.has(index)).sort((a, b) => b.iou - a.iou)[0];
    if (match) {
      paired.add(match.index);
      order.push(match.index);
    }
  }
  return {
    panelsExpected: reference.length, panelsDetected: detected.length, panelsMatched: paired.size,
    fullPanelOrder: detected.length === reference.length && order.length === reference.length && order.every((index, position) => index === position),
  };
}

const paddleRunner = String.raw`
import base64, json, sys, time
import cv2
import numpy as np
from paddleocr import PaddleOCR, TextRecognition

job = json.load(sys.stdin)
models = {'en': 'en_PP-OCRv5_mobile_rec', 'ja': 'PP-OCRv5_server_rec',
          'th': 'th_PP-OCRv5_mobile_rec', 'ar': 'arabic_PP-OCRv5_mobile_rec'}
model = models[job['language']]
options = dict(device='cpu', cpu_threads=4, enable_mkldnn=False)
engine = PaddleOCR(text_detection_model_name='PP-OCRv5_mobile_det', text_recognition_model_name=model,
                   use_doc_orientation_classify=False, use_doc_unwarping=False,
                   use_textline_orientation=False, **options)
recognizer = TextRecognition(model_name=model, **options)

def decode(image):
    return cv2.imdecode(np.frombuffer(base64.b64decode(image), dtype=np.uint8), cv2.IMREAD_COLOR)

started = time.perf_counter()
page = engine.predict(decode(job['page']))[0].json['res']['rec_texts']
page_ms = round((time.perf_counter() - started) * 1000)
started = time.perf_counter()
crops = [recognizer.predict(decode(img))[0].json['res']['rec_text'] for img in job['crops']]
crop_ms = round((time.perf_counter() - started) * 1000)
print(json.dumps({'page': ' '.join(page), 'crops': crops, 'paddleMs': {'page': page_ms, 'crops': crop_ms}}))
`;

function paddleRecognition(python: string, language: string, page: Buffer, crops: Buffer[]) {
  const child = spawnSync(python, ['-c', paddleRunner], {
    input: JSON.stringify({ language, page: page.toString('base64'), crops: crops.map((image) => image.toString('base64')) }),
    encoding: 'utf8', timeout: 300_000, maxBuffer: 8_000_000,
  });
  if (child.error || child.status !== 0) {
    throw new Error(`PaddleOCR did not finish for ${language}. Check the Python setup, model downloads and local CPU support.`);
  }
  return JSON.parse(child.stdout.trim().split('\n').at(-1) ?? '') as {
    page: string;
    crops: string[];
    paddleMs: { page: number; crops: number };
  };
}

const cloudModels = [
  { model: 'gemini-helium', inputRate: 1.50, cachedRate: 0.075, outputRate: 7.50 },
  { model: 'gemini-3.5-flash-lite', inputRate: 0.30, cachedRate: 0.03, outputRate: 2.50 },
  { model: 'gemini-3.1-flash-lite', inputRate: 0.25, cachedRate: 0.025, outputRate: 1.50 },
];
const allowedOutput = 3_072;
const allowedInput = 7_000;
const thinkingReserve = 1_000;
const budgetUsd = 0.25;

async function benchmarkGemini(selected: string[]) {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') throw new Error('The benchmark requires GEMINI_API_KEY.');
  const ai = new GoogleGenAI({ apiKey, httpOptions: { retryOptions: { attempts: 1 }, timeout: 45_000 } });
  const budgetReserve = selected.length * cloudModels.reduce((sum, cfg) => sum +
    (allowedInput * cfg.inputRate + (allowedOutput + thinkingReserve) * cfg.outputRate) / 1_000_000, 0);
  if (budgetReserve > budgetUsd) throw new Error('The selected run exceeds the cost budget.');
  function providerStatus(error: unknown) {
    const failure = error as { status?: unknown; statusCode?: unknown };
    return typeof failure?.status === 'number' ? failure.status : typeof failure?.statusCode === 'number' ? failure.statusCode : null;
  }
  let spendUsd = 0;
  let unmetered = 0;
  for (const slug of selected) {
    const { image, panels, language } = await readGalleryOcrPage(slug);
    const lines = panels.flatMap((panel) => panel.dialogues);
    const expected = lines.map((line) => line.original_jp).join(' ');
    const reference = panels.flatMap((panel) => panel.panel_bbox ? [panel.panel_bbox] : []);
    const img = (await sharp(image).resize({ width: 1000, withoutEnlargement: true }).jpeg({ quality: 88 }).toBuffer()).toString('base64');
    const schema = pageReadingSchema('en');
    for (const cfg of cloudModels) {
      const { model } = cfg;
      let predicted: number;
      try {
        const preflight = await ai.models.countTokens({ model, contents: [{ role: 'user', parts: [
          { text: `${PAGE_READING_INSTRUCTION}\n${PAGE_READING_PROMPT}\n${JSON.stringify(schema)}` },
          { inlineData: { mimeType: 'image/jpeg', data: img } },
        ] }] });
        predicted = preflight.totalTokens ?? Infinity;
      } catch (error) {
        console.log(JSON.stringify({ slug, language, model, error: 'token-count-rejected', status: providerStatus(error) }));
        continue;
      }
      if (predicted > allowedInput / 2) {
        console.log(JSON.stringify({ slug, language, model, error: 'input-token-limit' }));
        continue;
      }
      let stage = 'provider-rejected';
      let usageUsd = null;
      const started = performance.now();
      try {
        const reply = await ai.interactions.create({
          model,
          system_instruction: PAGE_READING_INSTRUCTION,
          input: [{ type: 'image', mime_type: 'image/jpeg', data: img }, { type: 'text', text: PAGE_READING_PROMPT }],
          generation_config: { thinking_level: 'minimal', max_output_tokens: allowedOutput },
          response_format: { type: 'text', mime_type: 'application/json', schema },
          store: false,
          automatic_continuation: false,
        }, { timeout_ms: 45_000, maxRetries: 0 });
        const latencyMs = Math.round(performance.now() - started);
        const usage = reply.usage;
        if (usage?.total_input_tokens != null && usage.total_output_tokens != null) {
          const cached = Math.min(usage.total_cached_tokens ?? 0, usage.total_input_tokens);
          usageUsd = ((usage.total_input_tokens - cached) * cfg.inputRate + cached * cfg.cachedRate +
            (usage.total_output_tokens + (usage.total_thought_tokens ?? 0)) * cfg.outputRate) / 1_000_000;
          spendUsd += usageUsd;
        }
        stage = 'invalid-page';
        const read = parsePageReading(reply.output_text ?? '', 'en');
        const cer = edits(expected, read.dialogues.map((line) => line.original_jp).join(' '));
        console.log(JSON.stringify({ slug, language, model, usageUsd, latencyMs, ...panelScore(read.panelBoxes, reference),
          linesExpected: lines.length, linesDetected: read.dialogues.length, pageCer: cer.chars ? cer.edits / cer.chars : null }));
      } catch (error) {
        console.log(JSON.stringify({ slug, language, model, error: stage, status: providerStatus(error), usageUsd, latencyMs: Math.round(performance.now() - started) }));
      }
      if (usageUsd === null) unmetered++;
    }
  }
  console.log(JSON.stringify({ spendUsd, unmetered, budgetReserve }));
}

async function benchmarkLocal(slug: string, paddlePython?: string) {
  const { image, panels, language } = await readGalleryOcrPage(slug);
  if (!languages[language]) throw new Error(`The benchmark has no OCR model mapping for ${language}.`);
  const expected = panels.flatMap((panel) => panel.dialogues.map((line) => line.original_jp)).join(' ');
  const started = performance.now();
  const { data, info } = await sharp(image).resize({ width: 1000, withoutEnlargement: true })
    .removeAlpha().greyscale().raw().toBuffer({ resolveWithObject: true });
  const detected = sortPanelBoxes(detectPanelBoxesFromGrayscale(data, info.width, info.height), language === 'ja' || language === 'ar' ? 'rtl' : 'ltr');
  const reference = panels.flatMap((panel) => panel.panel_bbox ? [panel.panel_bbox] : []);
  const panelMs = Math.round(performance.now() - started);

  const ocrStart = performance.now();
  const page = await sharp(image).resize({ width: 1000, withoutEnlargement: true }).jpeg({ quality: 88 }).toBuffer();
  const { width, height } = await sharp(image).metadata();
  const crops = [];
  for (const line of panels.flatMap((panel) => panel.dialogues)) {
    const box = width && height && line.page_bbox && box2dToPixelRect(line.page_bbox, width, height);
    if (box) crops.push({ expected: line.original_jp, image: await sharp(image).extract(box).png().toBuffer() });
  }
  const recognized = paddlePython ? paddleRecognition(paddlePython, language, page, crops.map((crop) => crop.image)) : {
    page: textRecognition(page, languages[language], 11),
    crops: crops.map((crop) => textRecognition(crop.image, languages[language], 6)),
  };
  const pageCer = edits(expected, recognized.page);
  let cropEdits = 0;
  let chars = 0;
  for (const [index, crop] of crops.entries()) {
    const score = edits(crop.expected, recognized.crops[index] ?? '');
    cropEdits += score.edits;
    chars += score.chars;
  }
  console.log(JSON.stringify({
    slug, language, engine: paddlePython ? 'PaddleOCR' : 'Tesseract', panelMs,
    ocrMs: Math.round(performance.now() - ocrStart), ...panelScore(detected, reference),
    ...('paddleMs' in recognized && { paddleMs: recognized.paddleMs }),
    pageCer: pageCer.chars ? pageCer.edits / pageCer.chars : null,
    galleryBubbleCropCer: chars ? cropEdits / chars : null,
  }));
}

const args = process.argv.slice(2);
if (args[0] === '--gemini') {
  const selected = args.slice(1);
  if (selected.some((slug) => !fixtures.includes(slug)) || selected.length !== new Set(selected).size) {
    throw new Error('Choose distinct bundled clock editions for the paid benchmark.');
  }
  await benchmarkGemini(selected.length ? selected : fixtures);
} else {
  const usePaddle = args[0] === '--paddle';
  const paddlePython = usePaddle ? args[1] : undefined;
  if (usePaddle && !paddlePython) throw new Error('Provide the PaddleOCR Python executable after --paddle.');
  const selected = usePaddle ? args.slice(2) : args;
  for (const slug of selected.length ? selected : fixtures) await benchmarkLocal(slug, paddlePython);
}
