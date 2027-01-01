import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findCatalogueArtwork } from './catalogueCover';

const pixel = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO5+NngAAAAASUVORK5CYII=', 'base64');
const name = 'Local cat.png';
const thumb = 'https://thumb.wikimedia.org/wikipedia/commons/thumb/2/26/Local_cat.png/500px-Local_cat.png';
const cc0 = {
  LicenseShortName: { value: 'CC0' },
  LicenseUrl: { value: 'http://creativecommons.org/publicdomain/zero/1.0/deed.en' },
  AttributionRequired: { value: 'false' },
  Restrictions: { value: '' },
};
const signal = () => new AbortController().signal;

function imageinfo(overrides: Record<string, unknown> = {}) {
  return new Response(JSON.stringify({ query: { pages: [{
    ns: 6, title: 'File:' + name, imagerepository: 'local',
    imageinfo: [{
      size: 55555, thumbwidth: 480, thumbheight: 480, thumbmime: 'image/png',
      thumburl: thumb + '?utm_source=commons.wikimedia.org', extmetadata: cc0, ...overrides,
    }],
  }] } }));
}

test('verifies Wikimedia CC0 data before fetching an approved thumbnail', async () => {
  const hosts: string[] = [];
  const art = await findCatalogueArtwork(name, {
    signal: signal(),
    async fetcher(input, options) {
      const url = new URL(String(input));
      hosts.push(url.hostname);
      assert.equal(options?.credentials, 'omit');
      assert.equal(options?.referrerPolicy, 'no-referrer');
      assert.equal(options?.redirect, 'error');
      if (url.hostname === 'commons.wikimedia.org') {
        assert.equal(url.searchParams.get('titles'), 'File:' + name);
        assert.equal(url.searchParams.get('maxlag'), '5');
        return imageinfo();
      }
      assert.equal(url.href, thumb);
      return new Response(new Uint8Array(pixel), { headers: { 'content-type': 'image/png' } });
    },
  });
  assert.deepEqual(hosts, ['commons.wikimedia.org', 'thumb.wikimedia.org']);
  assert.equal(art?.source, 'https://commons.wikimedia.org/wiki/File:Local_cat.png');
  assert.equal(art?.license, 'https://creativecommons.org/publicdomain/zero/1.0/');
  assert.equal(art?.image.type, 'image/png');
});

test('does not request images with unclear reuse rights or unsafe addresses', async () => {
  const invalid = [
    { extmetadata: { ...cc0, LicenseShortName: { value: 'CC BY-SA 4.0' } } },
    { extmetadata: { ...cc0, LicenseUrl: { value: 'https://example.invalid/publicdomain/zero/1.0/' } } },
    { extmetadata: { ...cc0, AttributionRequired: { value: 'true' } } },
    { extmetadata: { ...cc0, Restrictions: { value: 'noncommercial' } } },
    { thumburl: 'https://invalid.example/wikipedia/commons/2/26/Local_cat.png' },
    { thumburl: thumb.replaceAll('Local_cat.png', 'Other_cover.png') },
    { thumburl: thumb.replace('https://', 'http://') },
    { thumbmime: 'image/svg+xml' },
    { thumbheight: 900000 },
  ];
  for (const response of invalid) {
    let calls = 0;
    const result = await findCatalogueArtwork(name, {
      signal: signal(), fetcher: async () => { calls++; return imageinfo(response); },
    });
    assert.equal(result, undefined);
    assert.equal(calls, 1);
  }
  assert.equal(await findCatalogueArtwork('Image.png|Other.png', {
    signal: signal(), fetcher: async () => { throw new Error('Invalid filename made a request'); },
  }), undefined);
});

test('bounds downloaded image bytes, checks MIME and rejects non-raster payloads', async () => {
  const fetchResponse = (response: () => Response): typeof fetch => async (input) =>
    new URL(String(input)).hostname === 'commons.wikimedia.org' ? imageinfo() : response();
  await assert.rejects(findCatalogueArtwork(name, {
    signal: signal(), fetcher: fetchResponse(() => new Response('unexpected', { headers: { 'content-type': 'text/html' } })),
  }), /Unexpected image type/);
  await assert.rejects(findCatalogueArtwork(name, {
    signal: signal(), fetcher: fetchResponse(() => new Response(new Uint8Array(2 * 1024 * 1024 + 1), { headers: { 'content-type': 'image/png' } })),
  }), /too large/);
  const art = await findCatalogueArtwork(name, {
    signal: signal(), fetcher: fetchResponse(() => new Response('<svg width="1" height="1"></svg>', { headers: { 'content-type': 'image/png' } })),
  });
  assert.equal(art, undefined);
});
