import { createHash } from 'node:crypto';
import { strToU8, unzipSync, zipSync } from 'fflate';
import sharp from 'sharp';
import { sampleComicZip } from '../../mobile/store/sample-comic.mjs';

export const fixtureTitle = index => 'Rain' + createHash('sha256').update(String(index)).digest('hex').slice(0, 12);

// One page of synthetic vector art. Keep offsets in bytes (all strings are ASCII).
function pdf(title, index) {
  const draw = `0.2 0.4 0.6 rg 10 10 300 460 re f 1 1 1 rg 20 20 ${index + 30} 220 re f`;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 320 480] /Resources << >> /Contents 4 0 R >>',
    `<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`,
    `<< /Title (${title}) >>`,
  ];
  let body = '%PDF-1.4\n';
  let table = 'xref\n0 6\n0000000000 65535 f \n';
  objects.forEach((object, i) => {
    table += String(body.length).padStart(10, '0') + ' 00000 n \n';
    body += `${i + 1} 0 obj\n${object}\nendobj\n`;
  });
  return Buffer.from(body + table + `trailer\n<< /Size 6 /Root 1 0 R /Info 5 0 R >>\nstartxref\n${body.length}\n%%EOF\n`);
}

export async function* fixtures(count) {
  const sample = unzipSync(await sampleComicZip());
  const manifest = Object.keys(sample).find(name => name.endsWith('/manifest.json'));
  const { series_slug: slug, series_title: original } = JSON.parse(Buffer.from(sample[manifest]));
  const panel = sample[Object.keys(sample).find(name => name.endsWith('.webp'))];
  const file = (name, type, bytes, folder = '') => ({ name, type, folder, data: Buffer.from(bytes).toString('base64') });
  const archive = (name, files, type = 'application/zip') => file(name, type, zipSync(files, { level: 0 }));
  for (let i = 0; i < count; i++) {
    const title = fixtureTitle(i);
    const image = await sharp(panel).resize(320 + i).webp().toBuffer();
    switch (i % 6) {
      case 0: {
        const book = archive(title + '.cbz', { '001.webp': image });
        yield [book];
        if (i === 0) yield [book];
        break;
      }
      case 1: yield [file(title + '.pdf', 'application/pdf', pdf(title, i))]; break;
      case 2: yield [archive(title + '.epub', {
        mimetype: strToU8('application/epub+zip'),
        'META-INF/container.xml': strToU8('<container><rootfiles><rootfile full-path="pack.opf"/></rootfiles></container>'),
        'pack.opf': strToU8(`<package xmlns:dc="http://purl.org/dc/elements/1.1/"><metadata><dc:title>${title}</dc:title></metadata><manifest><item id="page" href="001.webp" media-type="image/webp"/></manifest><spine><itemref idref="page"/></spine></package>`),
        '001.webp': image,
      }, 'application/epub+zip')]; break;
      case 3: yield [archive(title + '.zip', { 'page.webp': image })]; break;
      case 4: {
        const files = {};
        for (const [path, bytes] of Object.entries(sample)) {
          files[path.replaceAll(slug, title)] = path.endsWith('.json')
            ? strToU8(Buffer.from(bytes).toString().replaceAll(slug, title).replaceAll(original, title))
            : path.endsWith('001.webp') ? image : bytes;
        }
        yield [archive(title + '.kanapanel.zip', files)];
        break;
      }
      case 5: yield ['10.webp', '2.webp'].map(name => file(name, 'image/webp', image, title)); break;
    }
  }
  yield [file('Broken.cbz', 'application/zip', 'bad archive')];
}
