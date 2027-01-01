import { test } from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { cleanCoverSample, coverTitle } from './coverIdentification';

const sample = (width: number) => sharp({ create: { width, height: 10, channels: 3, background: 'white' } })
  .withMetadata().jpeg().toBuffer();

test('cover identification requires consent and a single small JPEG without extra fields', async () => {
  const image = (await sample(128)).toString('base64');
  for (const body of [null, { image }, { image, consent: false }, { image, consent: true, title: 'private' },
    { consent: true, image: (await sample(769)).toString('base64') },
    { consent: true, image: '/9j/' + 'A'.repeat(256 * 1024) }, { consent: true, image: '/9j/' }]) {
    assert.equal(await cleanCoverSample(body), null);
  }
  const data = await cleanCoverSample({ image, consent: true });
  assert.ok(data);
  const metadata = await sharp(Buffer.from(data, 'base64')).metadata();
  assert.equal(metadata.width, 128);
  assert.equal(metadata.exif, undefined);
});

test('only a bounded plain title can leave the model response', () => {
  assert.equal(coverTitle('{"title":"  كتاب  ","other":"ignored"}'), 'كتاب');
  for (const title of [null, [], {}, 'a'.repeat(201), 'a\nb', '\u202eabc']) {
    assert.equal(coverTitle(JSON.stringify({ title })), '');
  }
  assert.equal(coverTitle('invalid'), '');
});
