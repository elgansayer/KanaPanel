// Renders the icons. Run: node mobile/art/render.mjs
// mobile/store has the scripts for the other pictures.
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

const root = path.resolve(import.meta.dirname, '../..');
const at = (...p) => path.join(root, ...p);
const save = async (svg, w, h, file) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  await sharp(Buffer.from(svg), { density: 192 }).resize(w, h).png().toFile(file);
};

// Icon: the sample's cat saying "あ". `art` is drawn in a 512 box.
const INK = '#141414';
const art = (mono = false) => {
  const line = mono ? '#fff' : INK;
  const fill = mono ? 'none' : '#fff';
  return `<g stroke="${line}" stroke-width="15" stroke-linejoin="round" stroke-linecap="round">
<path d="M262 226L212 262L294 250Z" fill="${fill}"/><ellipse cx="318" cy="158" rx="104" ry="96" fill="${fill}"/>
${mono ? '' : '<path d="M268 222L238 246L290 244Z" fill="#fff" stroke="none"/>'}
<g transform="translate(212 268)"><path d="M-104 66L-98-42L-40-2Q0-12 40-2L98-42L104 66C106 134 58 158 0 158S-106 134-104 66Z" fill="${fill}"/>
<path d="M40-2L98-42L104 66C82 68 52 48 40-2Z" fill="${line}"/>
<ellipse cx="-40" cy="74" rx="12" ry="18" fill="${line}"/><ellipse cx="40" cy="74" rx="12" ry="18" fill="${line}"/>
<path d="M-9 104h18l-9 10Z" fill="${line}" stroke-width="6"/></g></g>
<text x="318" y="160" font-family="Noto Sans CJK JP" font-weight="700" font-size="128" text-anchor="middle" dominant-baseline="central" fill="${line}">あ</text>`;
};
const svg = (body, bg) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">${bg ? `<rect width="512" height="512" fill="${bg}"/>` : ''}${body}</svg>`;
const YELLOW = '#ffe600';
const placed = (scale, mono) =>
  `<g transform="translate(256 256) scale(${scale}) translate(-262 -244)">${art(mono)}</g>`;

const res = at('android/app/src/main/res');
const densities = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
if (fs.existsSync(res)) {
  for (const [name, d] of Object.entries(densities)) {
    const dir = path.join(res, `mipmap-${name}`);
    await save(svg(placed(1.15), YELLOW), 48 * d, 48 * d, path.join(dir, 'ic_launcher.png'));
    await save(svg(`<clipPath id="c"><circle cx="256" cy="256" r="256"/></clipPath><g clip-path="url(#c)"><rect width="512" height="512" fill="${YELLOW}"/>${placed(1)}</g>`), 48 * d, 48 * d, path.join(dir, 'ic_launcher_round.png'));
    await save(svg(placed(0.78)), 108 * d, 108 * d, path.join(dir, 'ic_launcher_foreground.png'));
    await save(svg(placed(0.78, true)), 108 * d, 108 * d, path.join(dir, 'ic_launcher_monochrome.png'));
  }
}
const iosIcon = at('ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png');
if (fs.existsSync(path.dirname(iosIcon))) {
  await sharp(Buffer.from(svg(placed(1.15), YELLOW)), { density: 192 }).resize(1024, 1024).removeAlpha().png().toFile(iosIcon);
}

await save(svg(placed(1.15), YELLOW), 512, 512, at('fastlane/metadata/android/en-GB/images/icon.png'));
