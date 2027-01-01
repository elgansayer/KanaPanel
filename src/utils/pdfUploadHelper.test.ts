import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCommunitySeriesId,
  classifyCloudUploadFiles,
  isValidPdfBuffer,
  MAX_CLOUD_UPLOAD_PAGES,
  MAX_PDF_BYTES,
  naturalCompareFilenames,
  sanitizeAttributionUrl,
} from './pdfUploadHelper.ts';

test('isValidPdfBuffer accepts standard %PDF- header and rejects non-PDF bytes', () => {
  assert.equal(isValidPdfBuffer(Buffer.from('%PDF-1.7\n1 0 obj\n')), true);
  assert.equal(isValidPdfBuffer(Buffer.from('   %PDF-1.4\r\n')), true);
  assert.equal(isValidPdfBuffer(Buffer.from('PNG\x89fake-not-pdf')), false);
  assert.equal(isValidPdfBuffer(Buffer.alloc(0)), false);
});

test('naturalCompareFilenames orders numeric manga page names in reading order', () => {
  const raw = ['page_10.png', 'page_2.png', 'page_1.png', 'page_20.png', 'page_3.png'];
  const sorted = [...raw].sort(naturalCompareFilenames);
  assert.deepEqual(sorted, ['page_1.png', 'page_2.png', 'page_3.png', 'page_10.png', 'page_20.png']);
});

test('classifyCloudUploadFiles handles single PDF, sorted image batch, and rejects invalid inputs', () => {
  const pdfRes = classifyCloudUploadFiles([
    { originalname: 'chapter1.pdf', size: 1024 * 500, mimetype: 'application/pdf' },
  ]);
  assert.deepEqual(pdfRes, { ok: true, mode: 'pdf', pdfIndex: 0 });

  const imgRes = classifyCloudUploadFiles([
    { originalname: 'p10.jpg', size: 50000 },
    { originalname: 'p2.jpg', size: 50000 },
    { originalname: 'p1.webp', size: 50000 },
  ]);
  assert.deepEqual(imgRes, { ok: true, mode: 'images', imageIndices: [2, 1, 0] });

  const mixed = classifyCloudUploadFiles([
    { originalname: 'ch1.pdf', size: 5000 },
    { originalname: 'p1.png', size: 5000 },
  ]);
  assert.equal(mixed.ok, false);

  const tooBigPdf = classifyCloudUploadFiles([
    { originalname: 'huge.pdf', size: MAX_PDF_BYTES + 1 },
  ]);
  assert.equal(tooBigPdf.ok, false);

  const tooManyImgs = classifyCloudUploadFiles(
    Array.from({ length: MAX_CLOUD_UPLOAD_PAGES + 1 }, (_, i) => ({
      originalname: `page_${i + 1}.png`,
      size: 1000,
    }))
  );
  assert.equal(tooManyImgs.ok, false);

  const badExt = classifyCloudUploadFiles([{ originalname: 'script.exe', size: 500 }]);
  assert.equal(badExt.ok, false);
});

test('sanitizeAttributionUrl only allows https URLs', () => {
  assert.equal(
    sanitizeAttributionUrl('https://tonarinoyj.jp/episode/123'),
    'https://tonarinoyj.jp/episode/123'
  );
  assert.equal(sanitizeAttributionUrl('javascript:alert(1)'), '');
  assert.equal(sanitizeAttributionUrl('http://insecure.example.com'), '');
  assert.equal(sanitizeAttributionUrl(''), '');
});

test('buildCommunitySeriesId produces valid deterministic Firestore slug', () => {
  const id = buildCommunitySeriesId('UserUid_987654321', 'Sample Manga!!');
  assert.match(id, /^[a-z0-9-]{2,80}$/);
  assert.equal(id, 'sample-manga-userui');
  assert.equal(buildCommunitySeriesId('UserUid_987654321', 'Sample Manga!!'), id);
});

test('accept large volumes and keep resource guards', () => {
  assert.ok(classifyCloudUploadFiles([{ originalname: 'volume.pdf', size: 80 * 1024 * 1024 }]).ok);
  assert.ok(classifyCloudUploadFiles(Array.from({ length: 200 }, (_, i) => ({
    originalname: `page_${i}.jpg`, size: 1000,
  }))).ok);
});
