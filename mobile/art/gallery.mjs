// Draws KanaPanel's own free comics for the website and the phone apps: `npm run gallery`.
// Needs Python 3 with Pillow (with Raqm) and the Noto fonts. It writes public/gallery/ and src/gallery.json, which are kept in git.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { LANGUAGES, STORIES } from './gallery-stories.mjs';

const root = path.resolve(import.meta.dirname, '../..');
const out = path.join(root, 'public/gallery');
/** Increase it when words change, so that a copy saved on a phone is replaced. */
const UPDATED_AT = Date.UTC(2027, 0, 1, 12);
const plain = (text) => text.replaceAll('|', '');

/** One bubble as the reader reads it, with its translations into the other languages of the gallery. */
function lineOf(panel, language, box, pageBox) {
  const { text, words, reading, types } = panel[language];
  const translations = Object.fromEntries(
    LANGUAGES.filter((to) => to !== language && to !== 'en').map((to) => [to, plain(panel[to].text)]),
  );
  const line = { speaker_id: panel.speaker, bbox: box, page_bbox: pageBox, original_jp: plain(text), translation_en: plain(panel.en.text), translations };
  if (language !== 'ja') return {
    ...line, lang: language, spaced_kana: words ?? plain(text), romaji: reading ?? '',
    ...(types && { tokens: types.map(([surface, wordType]) => ({ surface, kana: surface, wordType })) }),
  };
  return {
    ...line,
    spaced_kana: words.map(([surface, kana]) => (kana ? ` ${kana}` : surface)).join('').trim(),
    romaji: words.map(([, , romaji]) => romaji).filter(Boolean).join(' '),
    tokens: words.map(([surface, kana = surface, romaji = '', gloss = '', wordType]) => ({ surface, kana, romaji, gloss, wordType })),
  };
}

/** A panel-relative box `[ymin, xmin, ymax, xmax]` in the 0..1000 page space of its panel on the whole page. */
function pageBoxOf(box, panelBox) {
  const clamp = (value) => Math.max(0, Math.min(1000, Math.round(value)));
  const height = panelBox[2] - panelBox[0];
  const width = panelBox[3] - panelBox[1];
  return [
    clamp(panelBox[0] + (box[0] * height) / 1000),
    clamp(panelBox[1] + (box[1] * width) / 1000),
    clamp(panelBox[0] + (box[2] * height) / 1000),
    clamp(panelBox[1] + (box[3] * width) / 1000),
  ];
}

const drawings = fs.mkdtempSync(path.join(os.tmpdir(), 'kanapanel-gallery-'));
try {
  const words = Object.fromEntries(
    STORIES.map(({ id, panels }) => [
      id,
      Object.fromEntries(LANGUAGES.map((l) => [l, panels.map((p) => p[l].text.split('|').map((part) => part.trim()))])),
    ]),
  );
  const boxes = JSON.parse(
    execFileSync('python3', ['-B', path.join(import.meta.dirname, 'make_gallery.py'), drawings], { input: JSON.stringify(words), encoding: 'utf8' }),
  );
  fs.rmSync(out, { recursive: true, force: true });
  const json = (file, value) => fs.writeFileSync(file, `${JSON.stringify(value)}\n`);
  const list = [];
  for (const { id, title, reading, panels } of STORIES) {
    for (const language of LANGUAGES) {
      const tagged = panels.some((panel) => {
        const { types, words } = panel[language];
        return types || (Array.isArray(words) && words.some((word) => word[4]));
      });
      const slug = `free-${id}-${language.toLowerCase()}`;
      const folder = path.join(out, slug);
      fs.mkdirSync(folder, { recursive: true });
      const panelPngs = await Promise.all(
        panels.map(async (_, i) => {
          // Few colours, stored without loss, are sharper than lossy WebP and not larger
          return sharp(path.join(drawings, `${id}-${language}_${i + 1}.svg`)).flatten({ background: '#fff' }).png({ palette: true, colours: 48, dither: 0 }).toBuffer();
        }),
      );
      await Promise.all(
        panelPngs.map(async (png, i) => {
          await sharp(png).webp({ lossless: true, effort: 6 }).toFile(path.join(folder, `panel_${i + 1}.webp`));
        }),
      );
      const page = JSON.parse(fs.readFileSync(path.join(drawings, `${id}-${language}_page.json`), 'utf8'));
      await sharp({ create: { width: page.width, height: page.height, channels: 3, background: '#fff' } })
        .composite(panelPngs.map((png, i) => ({ input: png, left: 40, top: 40 + i * 1140 })))
        .webp({ lossless: true, effort: 6 })
        .toFile(path.join(folder, 'page_1.webp'));
      const chapter = { chapter_id: 'chapter_0001', chapter_number: 1, title: title[language], ...(language === 'ja' && { title_kana: reading }) };
      const base = `/gallery/${slug}`;
      json(path.join(folder, 'chapter.json'), {
        ...chapter, panel_split_mode: 'python',
        updated_at: tagged ? UPDATED_AT + 1000 : UPDATED_AT,
        panels: panels.map((panel, i) => {
          const box = boxes[id][language][i];
          const panelBox = page.panel_boxes[i];
          return {
            panel_id: `${slug}_p${i + 1}`, page_number: 1, panel_index: i + 1, alt: panel.alt, is_panel_cut: true,
            image_url: `${base}/panel_${i + 1}.webp`, page_image_url: `${base}/page_1.webp`, panel_bbox: panelBox,
            dialogues: [lineOf(panel, language, box, pageBoxOf(box, panelBox))],
          };
        }),
      });
      json(path.join(folder, 'manifest.json'), {
        series_slug: slug, english_title: title.en, series_title: title[language],
        chapters: [{ ...chapter, panel_count: panels.length, data_url: `${base}/chapter.json`, has_spaced_kana: true }],
      });
      list.push({ slug, language, english: title.en, title: title[language], ...(language === 'ja' && { reading }) });
    }
  }
  fs.writeFileSync(path.join(root, 'src/gallery.json'), `${JSON.stringify(list, null, 2)}\n`);
  console.log(`${list.length} comics in public/gallery`);
} finally {
  fs.rmSync(drawings, { recursive: true });
}
