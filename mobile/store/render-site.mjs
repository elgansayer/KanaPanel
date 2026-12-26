// Makes the front page's comic and the banner of the Play listing from the sample comic. Run: node mobile/store/render-site.mjs
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { closeDrawing, dataUrl, draw } from './draw.mjs';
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

// The picture at the top of the Play listing, and the one other sites show beside a link to the front page
const cat = dataUrl(path.join(site, 'panels/2.webp'), 'image/webp');
const banner = (w, height, h = Math.min(height, w * 0.488)) => `<div style="height:100%;display:grid;grid-template-columns:1fr ${h * 0.86}px;align-items:center;gap:${h * 0.09}px;padding:0 ${h * 0.09}px">
  <div style="background:#fff;border:${h * 0.016}px solid #000;border-radius:${h * 0.13}px;padding:${h * 0.075}px">
    <div style="font-size:${h * 0.13}px">KanaPanel</div>
    <div style="font-size:${h * 0.093}px;line-height:1.15;margin-top:${h * 0.05}px;text-wrap:balance">Japanese comics, large enough to read</div>
  </div>
  <div style="border:${h * 0.016}px solid #000;background:#000;color:#ffe600;height:${h * 0.84}px;display:flex;flex-direction:column">
    <img src="${cat}" style="flex:1;min-height:0;width:100%;object-fit:cover;object-position:top">
    <div style="font:700 ${h * 0.12}px/1.5 B;padding:0 ${h * 0.04}px">にゃあ</div>
  </div></div>`;
const feature = path.resolve(import.meta.dirname, '../../fastlane/metadata/android/en-GB/images/featureGraphic.png');
for (const [file, w, h] of [[path.join(site, 'share.png'), 1200, 630], [feature, 1024, 500]]) {
  await draw(file, w, h, banner(w, h));
  fs.writeFileSync(file, await sharp(file).removeAlpha().png({ palette: true, colours: 64 }).toBuffer());
}
await closeDrawing();
