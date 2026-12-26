// "The Cat on a Rainy Day", KanaPanel's own sample comic. The store pictures, the video, the landing
// page and the phone test all use it, so none of them shows somebody else's work.
//   node mobile/store/sample-comic.mjs OUT.kanapanel.zip
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { zipSync } from 'fflate';
import sharp from 'sharp';

const SLUG = 'rainy-day-cat';
export const TITLE = 'The Cat on a Rainy Day';

/** One bubble per panel. `box` is `[top, left, bottom, right]` in thousandths of the panel. */
export const PANELS = [
  {
    speaker: 'Girl', box: [73, 80, 436, 340], original: 'あ、雨だ。', english: 'Oh, it’s raining.',
    alt: 'A girl with an umbrella looks up at the rain in a town street.',
    words: [['あ', 'あ', 'a', 'oh'], ['、'], ['雨', 'あめ', 'ame', 'rain'], ['だ', 'だ', 'da', 'it is'], ['。']],
  },
  {
    speaker: 'Cat', box: [73, 80, 418, 320], original: 'にゃあ……', english: 'Meow…',
    alt: 'A white cat with a black patch sits in a cardboard box in the rain.',
    words: [['にゃあ', 'にゃあ', 'nyaa', 'meow'], ['……']],
  },
  {
    speaker: 'Girl', box: [45, 40, 409, 320], original: '寒いでしょう？', english: 'You must be cold.',
    alt: 'The girl kneels and holds her umbrella over the cat.',
    words: [['寒い', 'さむい', 'samui', 'cold'], ['でしょう', 'でしょう', 'deshou', 'probably, right?'], ['？']],
  },
  {
    speaker: 'Girl', box: [55, 45, 491, 335], original: 'いっしょに帰ろう！', english: 'Let’s go home together!',
    alt: 'The girl smiles and carries the cat home under her umbrella.',
    words: [['いっしょに', 'いっしょに', 'issho ni', 'together'], ['帰ろう', 'かえろう', 'kaerou', 'let’s go home'], ['！']],
  },
  {
    speaker: 'Girl', box: [91, 60, 509, 350], original: 'おやすみ、ねこちゃん。', english: 'Good night, little cat.',
    alt: 'The cat sleeps on a cushion by the window while it rains outside.',
    words: [['おやすみ', 'おやすみ', 'oyasumi', 'good night'], ['、'], ['ねこちゃん', 'ねこちゃん', 'neko-chan', 'little cat'], ['。']],
  },
];

/** Ink art: 16 greys, stored losslessly, is sharper and four times smaller than lossy WebP. */
export async function drawPanels() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kanapanel-art-'));
  try {
    execFileSync('python3', [path.join(import.meta.dirname, '../art/make_sample.py'), dir]);
    const drawn = [];
    for (const i of PANELS.keys()) {
      const { data, info } = await sharp(path.join(dir, `panel_${i + 1}.svg`))
        .flatten({ background: '#fff' }).greyscale().raw().toBuffer({ resolveWithObject: true });
      drawn.push(await sharp(data.map((v) => Math.round(v / 17) * 17), { raw: info }).webp({ lossless: true, effort: 6 }).toBuffer());
    }
    return drawn;
  } finally {
    fs.rmSync(dir, { recursive: true });
  }
}

/** The comic as the file the KanaPanel pipeline makes. */
export async function sampleComicZip() {
  const files = {};
  const base = `/data/processed/${SLUG}/chapter_0001`;
  const json = (value) => Buffer.from(JSON.stringify(value));
  const drawn = await drawPanels();
  const chapter = { chapter_id: 'chapter_0001', chapter_number: 1, title: 'Chapter 1', title_kana: 'だい 1 わ' };
  drawn.forEach((image, i) => (files[`${SLUG}/chapter_0001/panel_00${i + 1}.webp`] = [image, { level: 0 }]));
  files[`${SLUG}/chapter_0001/data.json`] = json({
    format_version: 1, ...chapter, source_uri: '', masked_bubbles: false, panel_split_mode: 'python',
    panels: PANELS.map(({ speaker, box, original, english, alt, words }, i) => ({
      panel_id: `${SLUG}_chapter_0001_p00${i + 1}`, page_number: 1, panel_index: i + 1, alt, is_panel_cut: true,
      image_url: `${base}/panel_00${i + 1}.webp`,
      dialogues: [{
        speaker_id: speaker, bbox: box, original_jp: original, translation_en: english,
        spaced_kana: words.map(([surface, kana]) => (kana ? ` ${kana}` : surface)).join('').trim(),
        romaji: words.map(([, , romaji]) => romaji).filter(Boolean).join(' '),
        tokens: words.filter(([, kana]) => kana).map(([surface, kana, romaji, gloss]) => ({ surface, kana, romaji, gloss })),
      }],
    })),
  });
  files[`${SLUG}/manifest.json`] = json({
    format_version: 1, series_slug: SLUG, series_title: TITLE, series_title_kana: 'あめ の ひ の ねこ',
    original_author: 'KanaPanel', source_url: '', generated_at: '2026-12-26T00:00:00Z',
    chapters: [{ ...chapter, panel_count: PANELS.length, data_url: `${base}/data.json` }],
  });
  return Buffer.from(zipSync(files));
}

if (process.argv[1] === import.meta.filename) {
  const out = process.argv[2] ?? 'rainy-day-cat.kanapanel.zip';
  fs.writeFileSync(out, await sampleComicZip());
  console.log(out);
}
