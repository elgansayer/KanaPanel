// "The Cat on a Rainy Day", KanaPanel's own sample comic. The store pictures, the video, the landing
// page and the phone test all use it, so none of them shows somebody else's work.
//   node mobile/store/sample-comic.mjs OUT.kanapanel.zip             the comic, ready to read
//   node mobile/store/sample-comic.mjs examples/rainy-day-cat.pdf    its pages, to try the conversion with
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { deflateSync } from 'node:zlib';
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

/** Draws every picture whose name starts with `kind` in 16 greys and gives each one to `save`. */
async function drawInk(kind, save) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kanapanel-art-'));
  try {
    execFileSync('python3', [path.join(import.meta.dirname, '../art/make_sample.py'), dir]);
    const drawn = [];
    for (const name of fs.readdirSync(dir).filter((file) => file.startsWith(kind)).sort()) {
      const { data, info } = await sharp(path.join(dir, name))
        .flatten({ background: '#fff' }).greyscale().raw().toBuffer({ resolveWithObject: true });
      drawn.push(await save(sharp(data.map((v) => Math.round(v / 17) * 17), { raw: info })));
    }
    return drawn;
  } finally {
    fs.rmSync(dir, { recursive: true });
  }
}

/** Ink art: 16 greys, stored losslessly, is sharper and four times smaller than lossy WebP. */
export const drawPanels = () => drawInk('panel', (image) => image.webp({ lossless: true, effort: 6 }).toBuffer());

/** The printed pages. At 150 dots per inch the server reads them at exactly the size they were drawn. */
export async function samplePdf() {
  const pages = await drawInk('page', async (image) => {
    const { data, info } = await image.toColourspace('b-w').raw().toBuffer({ resolveWithObject: true });
    return { width: info.width, height: info.height, ink: deflateSync(data, { level: 9 }) };
  });
  const points = (pixels) => (pixels * 72) / 150;
  const stream = (entries, data) => [`<< ${entries} /Length ${data.length} >>\nstream\n`, data, '\nendstream'];
  const objects = [
    ['<< /Type /Catalog /Pages 2 0 R /ViewerPreferences << /Direction /R2L >> >>'],
    [`<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${4 + i * 3} 0 R`).join(' ')}] >>`],
    [`<< /Title (${TITLE}) /Author (KanaPanel) >>`],
    ...pages.flatMap(({ width, height, ink }, i) => [
      [`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${points(width)} ${points(height)}] ` +
        `/Contents ${5 + i * 3} 0 R /Resources << /XObject << /Page ${6 + i * 3} 0 R >> >> >>`],
      stream('', Buffer.from(`${points(width)} 0 0 ${points(height)} 0 0 cm /Page Do`)),
      stream(`/Type /XObject /Subtype /Image /Width ${width} /Height ${height} ` +
        '/ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /FlateDecode', ink),
    ]),
  ];
  const parts = [Buffer.from('%PDF-1.4\n')];
  const size = () => parts.reduce((sum, part) => sum + part.length, 0);
  const offsets = objects.map((object, i) => {
    const offset = size();
    parts.push(...[`${i + 1} 0 obj\n`, ...object, '\nendobj\n'].map((part) => Buffer.from(part)));
    return offset;
  });
  const table = offsets.map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`).join('');
  parts.push(Buffer.from(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${table}` +
    `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${size()}\n%%EOF\n`));
  return Buffer.concat(parts);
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
  fs.writeFileSync(out, await (out.endsWith('.pdf') ? samplePdf() : sampleComicZip()));
  console.log(out);
}
