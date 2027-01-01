import { spawnSync } from 'node:child_process';
import { performance } from 'node:perf_hooks';
import sharp from 'sharp';
import type { NormalizedBox2D } from '../src/types/reader';
import { readGalleryOcrPage } from '../src/utils/galleryOcrPilot';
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

const selected = process.argv.slice(2);
for (const slug of selected.length ? selected : fixtures) {
  const { image, panels, language } = await readGalleryOcrPage(slug);
  const model = languages[language];
  if (!model) throw new Error(`The benchmark has no Tesseract model mapping for ${language}.`);
  const expected = panels.flatMap((panel) => panel.dialogues.map((line) => line.original_jp)).join(' ');
  const started = performance.now();
  const { data, info } = await sharp(image).resize({ width: 1000, withoutEnlargement: true })
    .removeAlpha().greyscale().raw().toBuffer({ resolveWithObject: true });
  const detected = sortPanelBoxes(detectPanelBoxesFromGrayscale(data, info.width, info.height), language === 'ja' || language === 'ar' ? 'rtl' : 'ltr');
  const reference = panels.flatMap((panel) => panel.panel_bbox ? [panel.panel_bbox] : []);
  const paired = new Set<number>();
  const order: number[] = [];
  for (const candidate of detected) {
    const match = reference.map((box, index) => ({ index, iou: overlap(candidate, box) }))
      .filter(({ index, iou }) => iou >= 0.5 && !paired.has(index))
      .sort((a, b) => b.iou - a.iou)[0];
    if (match) {
      paired.add(match.index);
      order.push(match.index);
    }
  }
  const panelMs = Math.round(performance.now() - started);

  const ocrStart = performance.now();
  const page = await sharp(image).resize({ width: 1000, withoutEnlargement: true }).jpeg({ quality: 88 }).toBuffer();
  const pageCer = edits(expected, textRecognition(page, model, 11));
  let cropEdits = 0;
  let chars = 0;
  const { width, height } = await sharp(image).metadata();
  for (const line of panels.flatMap((panel) => panel.dialogues)) {
    const box = width && height && line.page_bbox && box2dToPixelRect(line.page_bbox, width, height);
    if (!box) continue;
    const crop = await sharp(image).extract(box).png().toBuffer();
    const score = edits(line.original_jp, textRecognition(crop, model, 6));
    cropEdits += score.edits;
    chars += score.chars;
  }
  console.log(JSON.stringify({
    slug, language, panelMs, ocrMs: Math.round(performance.now() - ocrStart),
    panelsExpected: reference.length, panelsDetected: detected.length, panelsMatched: paired.size,
    fullPanelOrder: detected.length === reference.length && order.length === reference.length &&
      order.every((index, position) => index === position),
    pageCer: pageCer.edits / pageCer.chars, galleryBubbleCropCer: chars ? cropEdits / chars : null,
  }));
}
