// Loaded into the test server with --import. Answers for one publisher, so nothing leaves this computer.
import sharp from 'sharp';

const PAGES = 6;
const pageImages = new Map();
const pageImage = async (episodeId, pageIndex) => {
  const key = `${episodeId}:${pageIndex}`;
  if (!pageImages.has(key)) {
    const mark = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="800" height="1200"><text x="12" y="32" font-size="18" fill="#111">${episodeId}-${pageIndex}</text></svg>`);
    pageImages.set(key, sharp({ create: { width: 800, height: 1200, channels: 3, background: '#ddd' } }).composite([{ input: mark }]).webp().toBuffer());
  }
  return pageImages.get(key);
};
const comic = (episodeId) => JSON.stringify({
  readableProduct: {
    title: `[第${episodeId}話] リンク`,
    isPublic: true,
    series: { title: 'リンクのまんが' },
    pageStructure: {
      choJuGiga: 'none',
      pages: Array.from({ length: PAGES }, (_, i) => ({ type: 'main', src: `https://cdn-img.tonarinoyj.jp/public/page/${episodeId}/${i}` })),
    },
  },
});
const realFetch = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : input);
  if (url.hostname === 'cdn-img.tonarinoyj.jp') {
    const segments = url.pathname.split('/');
    const image = await pageImage(segments.at(-2), Number(segments.at(-1)));
    return new Response(image, { headers: { 'Content-Type': 'image/webp' } });
  }
  if (url.hostname !== 'tonarinoyj.jp') return realFetch(input, init);
  const episodeId = /episode\/(?:v)?(\d+)/.exec(url.pathname)?.[1] ?? '123';
  const payload = comic(episodeId);
  // The chapter list is not there at once, as with the real publisher
  await new Promise((resolve) => setTimeout(resolve, 700));
  if (url.pathname.endsWith('.json')) return new Response(payload, { headers: { 'Content-Type': 'application/json' } });
  return new Response(`<html><script id="episode-json" data-value="${payload.replaceAll('"', '&quot;')}"></script></html>`, {
    headers: { 'Content-Type': 'text/html' },
  });
};
