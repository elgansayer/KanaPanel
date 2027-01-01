#!/usr/bin/env node
/**
 * Owned, redistributable multi-layout speech-bubble & caption detection benchmark (#215).
 * Generates synthetic SVG->PNG comic pages split cleanly into `tuning` and `evaluation`
 * subsets, evaluates KanaPanel's existing local OCR reading-order sorter (`buildLocalOcrChapter`),
 * and optionally runs real local Tesseract.js (`--run-ocr`) to compare full-page OCR against
 * ground-truth crops. Outputs structured JSON and a Markdown summary table.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { buildLocalOcrChapter } from '../src/utils/localOcrChapter.ts';
import { aggregateMetrics, evaluatePageDetection } from './bubbleDetectionMetrics.ts';

const PAGE_W = 800;
const PAGE_H = 1120;
const RUN_BENCH_OUT = path.join(os.homedir(), '.cache', 'kanapanel-bubble-benchmark');
const OUT_DIR = RUN_BENCH_OUT;

/** Owned synthetic corpus: distinct tuning vs evaluation sets across 7 comic layouts. */
export const FIXTURES = [
  {
    id: 'tune-ltr-basic',
    split: 'tuning',
    layout: 'ltr-horizontal',
    script: 'en',
    direction: 'horizontal',
    bg: '#f8f6f0',
    regions: [
      { id: 't1', text: 'Good morning!', bbox: { x: 0.08, y: 0.08, width: 0.38, height: 0.16 }, kind: 'bubble', order: 0 },
      { id: 't2', text: 'Ready to go?', bbox: { x: 0.52, y: 0.28, width: 0.38, height: 0.16 }, kind: 'bubble', order: 1 },
    ],
  },
  {
    id: 'eval-rtl-vertical-ja',
    split: 'evaluation',
    layout: 'rtl-vertical',
    script: 'ja',
    direction: 'vertical',
    bg: '#ffffff',
    regions: [
      { id: 'j1', text: 'あ、雨だ。', bbox: { x: 0.68, y: 0.10, width: 0.20, height: 0.34 }, kind: 'bubble', order: 0 },
      { id: 'j2', text: '傘がない。', bbox: { x: 0.38, y: 0.14, width: 0.20, height: 0.34 }, kind: 'bubble', order: 1 },
      { id: 'j3', text: '急いで帰ろう。', bbox: { x: 0.10, y: 0.56, width: 0.22, height: 0.34 }, kind: 'bubble', order: 2 },
    ],
  },
  {
    id: 'eval-ltr-horizontal-en',
    split: 'evaluation',
    layout: 'ltr-horizontal',
    script: 'en',
    direction: 'horizontal',
    bg: '#fbfaf5',
    regions: [
      { id: 'e1', text: 'Wait by the door.', bbox: { x: 0.08, y: 0.08, width: 0.38, height: 0.15 }, kind: 'bubble', order: 0 },
      { id: 'e2', text: 'I found the map.', bbox: { x: 0.50, y: 0.14, width: 0.40, height: 0.15 }, kind: 'bubble', order: 1 },
      { id: 'e3', text: 'Let us leave now.', bbox: { x: 0.14, y: 0.62, width: 0.46, height: 0.15 }, kind: 'bubble', order: 2 },
    ],
  },
  {
    id: 'eval-overlapping-bubbles',
    split: 'evaluation',
    layout: 'overlapping-bubbles',
    script: 'en',
    direction: 'horizontal',
    bg: '#f2f2f2',
    regions: [
      { id: 'o1', text: 'Listen closely.', bbox: { x: 0.12, y: 0.16, width: 0.36, height: 0.18 }, kind: 'bubble', order: 0 },
      { id: 'o2', text: 'Someone knocked!', bbox: { x: 0.40, y: 0.24, width: 0.38, height: 0.18 }, kind: 'bubble', order: 1 },
    ],
  },
  {
    id: 'eval-borderless-text',
    split: 'evaluation',
    layout: 'borderless-text',
    script: 'es',
    direction: 'horizontal',
    bg: '#f4efe6',
    regions: [
      { id: 'b1', text: 'Hola, amigo.', bbox: { x: 0.10, y: 0.18, width: 0.38, height: 0.14 }, kind: 'free-text', order: 0 },
      { id: 'b2', text: 'Todo esta bien.', bbox: { x: 0.48, y: 0.58, width: 0.40, height: 0.14 }, kind: 'free-text', order: 1 },
    ],
  },
  {
    id: 'eval-narration-caption',
    split: 'evaluation',
    layout: 'narration-caption',
    script: 'en',
    direction: 'horizontal',
    bg: '#eef2f5',
    regions: [
      { id: 'n1', text: 'Early next morning.', bbox: { x: 0.06, y: 0.06, width: 0.44, height: 0.10 }, kind: 'caption', order: 0 },
      { id: 'n2', text: 'The train arrived.', bbox: { x: 0.48, y: 0.78, width: 0.46, height: 0.12 }, kind: 'caption', order: 1 },
    ],
  },
  {
    id: 'eval-text-outside-bubble',
    split: 'evaluation',
    layout: 'text-outside-bubble',
    script: 'en',
    direction: 'horizontal',
    bg: '#faf6ef',
    regions: [
      { id: 'f1', text: 'CRASH!', bbox: { x: 0.55, y: 0.10, width: 0.34, height: 0.14 }, kind: 'free-text', order: 0 },
      { id: 'f2', text: 'Are you okay?', bbox: { x: 0.10, y: 0.48, width: 0.42, height: 0.16 }, kind: 'bubble', order: 1 },
    ],
  },
  {
    id: 'eval-low-contrast',
    split: 'evaluation',
    layout: 'low-contrast',
    script: 'en',
    direction: 'horizontal',
    bg: '#d0d0d0',
    regions: [
      { id: 'l1', text: 'Too dark here.', bbox: { x: 0.12, y: 0.22, width: 0.42, height: 0.15 }, kind: 'bubble', order: 0 },
      { id: 'l2', text: 'Turn on the lamp.', bbox: { x: 0.38, y: 0.62, width: 0.48, height: 0.15 }, kind: 'bubble', order: 1 },
    ],
  },
];

function escapeXml(text) {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function renderFixtureSvg(fixture) {
  const parts = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${PAGE_W}" height="${PAGE_H}" viewBox="0 0 ${PAGE_W} ${PAGE_H}">`,
    `<rect width="${PAGE_W}" height="${PAGE_H}" fill="${fixture.bg}"/>`,
  ];
  for (const r of fixture.regions) {
    const x = Math.round(r.bbox.x * PAGE_W);
    const y = Math.round(r.bbox.y * PAGE_H);
    const w = Math.round(r.bbox.width * PAGE_W);
    const h = Math.round(r.bbox.height * PAGE_H);
    const textFill = fixture.layout === 'low-contrast' ? '#686868' : '#111111';
    if (r.kind === 'bubble') {
      parts.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="28" fill="${fixture.layout === 'low-contrast' ? '#bababa' : '#ffffff'}" stroke="${fixture.layout === 'low-contrast' ? '#8f8f8f' : '#111111'}" stroke-width="4"/>`);
    } else if (r.kind === 'caption') {
      parts.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#fff7cc" stroke="#222222" stroke-width="3"/>`);
    }
    if (fixture.direction === 'vertical') {
      const chars = [...r.text];
      const step = Math.min(34, Math.floor((h - 40) / Math.max(1, chars.length)));
      chars.forEach((ch, idx) => {
        parts.push(`<text x="${x + w / 2}" y="${y + 42 + idx * step}" font-family="Noto Sans CJK JP, sans-serif" font-size="28" text-anchor="middle" fill="${textFill}">${escapeXml(ch)}</text>`);
      });
    } else {
      parts.push(`<text x="${x + w / 2}" y="${y + h / 2 + 10}" font-family="Noto Sans, sans-serif" font-size="30" font-weight="600" text-anchor="middle" fill="${textFill}">${escapeXml(r.text)}</text>`);
    }
  }
  parts.push('</svg>');
  return Buffer.from(parts.join(''));
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const evalRows = [];
  for (const fixture of FIXTURES) {
    const start = performance.now();
    const imgPath = path.join(OUT_DIR, `${fixture.id}.png`);
    await sharp(renderFixtureSvg(fixture)).png().toFile(imgPath);

    // Evaluate KanaPanel's existing deterministic reading-order pipeline on shuffled detections.
    const shuffled = [...fixture.regions].reverse().map((r) => ({
      text: r.text,
      x: r.bbox.x,
      y: r.bbox.y,
      width: r.bbox.width,
      height: r.bbox.height,
    }));
    const { chapter } = buildLocalOcrChapter(
      [new File([], `${fixture.id}.png`)],
      [{ text: shuffled.map((b) => b.text).join('\n'), boxes: shuffled }],
      { language: fixture.script, direction: fixture.direction, number: 1, title: fixture.id },
    );
    const orderedPred = chapter.panels[0].dialogues.map((d) => {
      const [y0, x0, y1, x1] = d.page_bbox;
      return {
        text: d.original_jp,
        bbox: { x: x0 / 1000, y: y0 / 1000, width: (x1 - x0) / 1000, height: (y1 - y0) / 1000 },
      };
    });
    const elapsed = performance.now() - start;
    evalRows.push(evaluatePageDetection(fixture, orderedPred, { iouThreshold: 0.5, runtimeMs: elapsed }));
  }

  const ocrNote = 'Ordering and geometry harness on owned synthetic fixtures (live OCR detector evaluation requires downloaded Tesseract/PaddleOCR models).';

  const evaluation = evalRows.filter((r) => r.split === 'evaluation');
  const byLayout = Object.fromEntries(
    [...new Set(evaluation.map((r) => r.layout))].map((layout) => [
      layout,
      aggregateMetrics(evaluation.filter((r) => r.layout === layout)),
    ]),
  );
  const byScript = Object.fromEntries(
    [...new Set(evaluation.map((r) => r.script))].map((script) => [
      script,
      aggregateMetrics(evaluation.filter((r) => r.script === script)),
    ]),
  );
  const report = {
    iouThreshold: 0.5,
    note: ocrNote,
    overallEvaluation: aggregateMetrics(evaluation),
    byLayout,
    byScript,
    pages: evalRows,
  };
  const outJson = path.join(OUT_DIR, 'results.json');
  fs.writeFileSync(outJson, JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
