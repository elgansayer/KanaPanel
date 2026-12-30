import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import bundled from '../src/gallery.json';
import { MENU_LANGUAGES } from '../src/utils/languages';
import { problemWith } from './menus/texts';

const [, , id, draft, out] = process.argv;
assert(/^[a-z0-9]+(-[a-z0-9]+)*$/.test(id));
const read = (file: string) => JSON.parse(fs.readFileSync(path.join(draft, file), 'utf8'));
const matches = (row: typeof bundled[number]) => row.slug === `free-${id}-${row.language.toLowerCase()}`;
assert(!bundled.some(matches), 'This story is already bundled');
const editions: typeof bundled = read('src/gallery.json').filter(matches);
assert.deepEqual(editions.map(e => e.language).sort(), [...new Set(bundled.map(e => e.language))].sort());
const english = editions.find(e => e.language === 'en')!.title;
const keys = new Set([english]);
for (const { slug, title, english: name } of editions) {
  assert(title && name === english);
  const folder = `public/gallery/${slug}`;
  const manifest = read(`${folder}/manifest.json`);
  const chapter = read(`${folder}/chapter.json`);
  const base = `/data/gallery/${id}/${slug}`;
  assert.equal(manifest.series_slug, slug);
  assert.equal(manifest.chapters.length, 1);
  assert.equal(manifest.chapters[0].panel_count, chapter.panels.length);
  assert.equal(chapter.panels.length, 5);
  manifest.chapters[0].data_url = `${base}/chapter.json`;
  const dest = path.join(out, slug);
  fs.mkdirSync(dest);
  for (const [i, panel] of chapter.panels.entries()) {
    assert(panel.alt?.trim() && panel.dialogues.length);
    keys.add(panel.alt);
    const image = `panel_${i + 1}.webp`;
    const bytes = fs.readFileSync(path.join(draft, folder, image));
    assert.equal((await sharp(bytes).metadata()).format, 'webp');
    fs.writeFileSync(path.join(dest, image), bytes);
    panel.image_url = `${base}/${image}`;
  }
  fs.writeFileSync(path.join(dest, 'manifest.json'), JSON.stringify(manifest));
  fs.writeFileSync(path.join(dest, 'chapter.json'), JSON.stringify(chapter));
}

const translations = Object.fromEntries(MENU_LANGUAGES.filter(code => code !== 'en').map(code => {
  const file = `public/menus/${code}.json`;
  const menu = read(file);
  return [code, Object.fromEntries([...keys].map(text => {
    const problem = problemWith({ text, file }, menu[text], code);
    assert(!problem, `${code}: ${text} — ${problem}`);
    return [text, menu[text]];
  }))];
}));
fs.writeFileSync(path.join(out, 'story.json'), JSON.stringify({ editions, translations, published: Date.now() }));
console.log(`Checked ${english} (${editions.length} editions, ${MENU_LANGUAGES.length} menu languages)`);
