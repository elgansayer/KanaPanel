#!/usr/bin/env node
import { performance } from 'node:perf_hooks';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { createWorker } from 'tesseract.js';
import { drawPanels, PANELS } from '../mobile/store/sample-comic.mjs';

const cachePath = path.join(os.homedir(), '.cache/kanapanel-ocr-benchmark/tesseract');
const fixtureDir = path.join(os.homedir(), '.cache/kanapanel-ocr-benchmark/fixtures');
fs.mkdirSync(fixtureDir, { recursive: true });
const fixtures = [
  { language: 'ja', model: 'jpn', font: 'Noto Sans CJK JP', text: '雨の日に猫を見つけた。' },
  { language: 'zh', model: 'chi_sim', font: 'Noto Sans CJK SC', text: '下雨天我遇见了一只猫。' },
  { language: 'ko', model: 'kor', font: 'Noto Sans CJK KR', text: '비 오는 날 고양이를 만났어요.' },
  { language: 'th', model: 'tha', font: 'Noto Sans Thai', text: 'วันฝนตกฉันพบแมวตัวหนึ่ง' },
  { language: 'ar', model: 'ara', font: 'Noto Sans Arabic', text: 'وجدت قطة في يوم ممطر' },
  { language: 'en', model: 'eng', font: 'Noto Sans', text: 'I found a cat on a rainy day.' },
];
const normalize = (value) => value.normalize('NFKC').toLocaleLowerCase().replace(/[\s.,!?。！？،:;]+/g, '');
const renderFixture = async ({ text, font, language }) => {
  const direction = language === 'ar' ? 'rtl' : 'ltr';
  const xmlText = text.replace(/[&<>"']/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[character]);
  const svg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="400"><rect width="100%" height="100%" fill="#fff"/><rect x="45" y="40" width="1510" height="320" rx="80" fill="#fff" stroke="#111" stroke-width="8"/><text x="800" y="225" text-anchor="middle" direction="${direction}" unicode-bidi="plaintext" font-family="${font}" font-size="72" fill="#111">${xmlText}</text></svg>`);
  return sharp(svg).png().toBuffer();
};

const images = await drawPanels();
images.forEach((image, index) => fs.writeFileSync(path.join(fixtureDir, `comic-page-${index + 1}.webp`), image));
const startedAt = performance.now();
const pageResults = [];
const japaneseWorker = await createWorker('jpn', 1, { logger: () => {}, cachePath });
try {
  for (let index = 0; index < images.length; index += 1) {
    const result = await japaneseWorker.recognize(images[index]);
    pageResults.push({
      page: index + 1,
      exactMatch: normalize(result.data.text).includes(normalize(PANELS[index].original)),
      confidence: Math.round(result.data.confidence),
    });
  }
} finally {
  await japaneseWorker.terminate();
}
const scriptResults = [];
for (const fixture of fixtures) {
  const worker = await createWorker(fixture.model, 1, { logger: () => {}, cachePath });
  try {
    const image = await renderFixture(fixture);
    fs.writeFileSync(path.join(fixtureDir, `${fixture.language}.png`), image);
    const result = await worker.recognize(image);
    scriptResults.push({
      language: fixture.language,
      model: fixture.model,
      exactMatch: normalize(result.data.text).includes(normalize(fixture.text)),
      confidence: Math.round(result.data.confidence),
    });
  } finally {
    await worker.terminate();
  }
}
const exactMatches = pageResults.filter((page) => page.exactMatch).length;
console.log(JSON.stringify({
  engine: 'Tesseract.js 6 / Tesseract WASM, jpn traineddata',
  fixture: 'KanaPanel-owned sample comic, five single-panel Japanese images',
  pages: pageResults.length,
  exactMatches,
  exactMatchRate: pageResults.length ? exactMatches / pageResults.length : null,
  averageConfidence: pageResults.length
    ? Math.round(pageResults.reduce((sum, page) => sum + page.confidence, 0) / pageResults.length)
    : null,
  elapsedMs: Math.round(performance.now() - startedAt),
  pageResults,
  syntheticScriptFixtures: scriptResults,
  syntheticExactMatches: scriptResults.filter((result) => result.exactMatch).length,
  syntheticFixtureCount: scriptResults.length,
}, null, 2));
