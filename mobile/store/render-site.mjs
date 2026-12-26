// Makes the landing page's comic from the sample comic. Run: node mobile/store/render-site.mjs
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { drawPanels, PANELS } from './sample-comic.mjs';

const site = path.resolve(import.meta.dirname, '../../site');
fs.mkdirSync(path.join(site, 'panels'), { recursive: true });
const drawn = await drawPanels();
const ink = (image) => image.greyscale().webp({ quality: 82, effort: 6 });
for (const [i, image] of drawn.entries()) await ink(sharp(image).resize(800)).toFile(path.join(site, `panels/${i + 1}.webp`));

// The whole page, read from the top right, as it looks on paper
const [W, H, GAP] = [480, 528, 18];
const title = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><rect width="${W}" height="${H}" fill="#fff"/>
${['あめのひの', 'ねこ'].map((column, c) => [...column].map((ch, r) => `<text x="${320 - c * 130}" y="${105 + r * 88 + c * 88}" font-family="Noto Sans CJK JP" font-weight="700" font-size="84" text-anchor="middle" dominant-baseline="central">${ch}</text>`).join('')).join('')}</svg>`);
const cells = [title, ...(await Promise.all(drawn.map((image) => sharp(image).resize(W, H).toBuffer())))];
await ink(
  sharp({ create: { width: 2 * W + 3 * GAP, height: 3 * H + 4 * GAP, channels: 3, background: '#fff' } }).composite(
    cells.map((input, i) => ({ input, left: GAP + (1 - (i % 2)) * (W + GAP), top: GAP + Math.floor(i / 2) * (H + GAP) }))
  )
).toFile(path.join(site, 'panels/page.webp'));

await sharp(path.resolve(import.meta.dirname, '../../fastlane/metadata/android/en-GB/images/icon.png'))
  .resize(192).png({ palette: true }).toFile(path.join(site, 'icon.png'));
fs.writeFileSync(
  path.join(site, 'panels.js'),
  `// Made by mobile/store/render-site.mjs\nexport const PANELS = ${JSON.stringify(PANELS.map(({ alt, original, english, words }) => ({ alt, original, english, words })), null, 1)};\n`
);
