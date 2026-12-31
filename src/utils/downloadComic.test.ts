import assert from 'node:assert/strict';
import test from 'node:test';
import { downloadComic } from '../native/downloadComic';

test('signed links use the file contents and keep credentials and link details out of the import', async (t) => {
  const link = 'https://example.com/download?sig=abc';
  t.mock.method(globalThis, 'fetch', async (url: URL, options: RequestInit) => {
    assert.equal(url.href, link);
    assert.equal(options.credentials, 'omit');
    assert.equal(options.referrerPolicy, 'no-referrer');
    assert.equal(options.redirect, 'error');
    return new Response('%PDF-1.7');
  });
  const file = await downloadComic(link);
  assert.equal(await file.text(), '%PDF-1.7');
  assert.equal(file.name, 'comic.pdf');
  assert.equal(file.type, 'application/pdf');
});

test('direct archive links keep EPUB and CBZ file types for the import picker', async (t) => {
  const zipped = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0, 0]);
  t.mock.method(globalThis, 'fetch', async () => new Response(zipped, { headers: { 'content-type': 'application/octet-stream' } }));
  const epub = await downloadComic('https://example.com/book.epub?token=secret');
  assert.equal(epub.name, 'comic.epub');
  assert.equal(epub.type, 'application/epub+zip');
  const cbz = await downloadComic('https://example.com/book.cbz?token=secret');
  assert.equal(cbz.name, 'comic.cbz');
  assert.equal(cbz.type, 'application/zip');
  const zip = await downloadComic('https://example.com/download?id=1');
  assert.equal(zip.name, 'comic.zip');
});

test('extensionless EPUB links use their EPUB content type', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => new Response(new Uint8Array([0x50, 0x4b, 3, 4]), { headers: { 'content-type': 'application/epub+zip' } }));
  const file = await downloadComic('https://example.com/download?id=book');
  assert.equal(file.name, 'comic.epub');
});

test('insecure and credentialed links are refused before the request', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => new Response(''));
  for (const link of ['http://example.org', 'file:///comic.pdf', 'https://user:password@example.org']) {
    await assert.rejects(downloadComic(link));
  }
  assert.equal(fetch.mock.callCount(), 0);
});

test('a web page, failed request or oversized file cannot become a comic', async (t) => {
  const responses = [
    new Response('<html>Sign in</html>'),
    new Response('%PDF-', { status: 403 }),
    new Response('%PDF-', { headers: { 'content-length': '32000000' } }),
    new Response(new ReadableStream({
      start(controller) {
        const chunk = new Uint8Array(1024 * 1024);
        controller.enqueue(new TextEncoder().encode('%PDF-'));
        for (let i = 0; i < 30; i++) controller.enqueue(chunk);
        controller.close();
      },
    })),
  ];
  t.mock.method(globalThis, 'fetch', async () => responses.shift());
  for (let i = 0; i < 4; i++) await assert.rejects(downloadComic('https://example.org/comic.pdf'));
});
