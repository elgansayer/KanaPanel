// Loaded into the test server with --import. Answers for one publisher, so nothing leaves this computer.
import sharp from 'sharp';

const PAGES = 6;
const comic = (episodeId) => JSON.stringify({
  readableProduct: {
    title: `[第${episodeId}話] リンク`,
    isPublic: true,
    series: { title: 'リンクのまんが' },
    pageStructure: {
      choJuGiga: 'none',
      pages: Array.from({ length: PAGES }, (_, index) => ({
        type: 'main',
        src: `https://cdn-img.tonarinoyj.jp/public/page/${episodeId}/${index}`,
      })),
    },
  },
});

const realFetch = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : input);
  if (url.hostname === 'cdn-img.tonarinoyj.jp') {
    const [episodeId, indexText] = url.pathname.split('/').slice(-2);
    const left = 50 + Number(episodeId.slice(-3)) % 300;
    const top = 50 + Number(indexText) * 80;
    const panel = Buffer.from(`<svg width="800" height="1200"><rect x="${left}" y="${top}" width="300" height="350" fill="#333"/></svg>`);
    const image = await sharp({ create: { width: 800, height: 1200, channels: 3, background: '#ddd' } })
      .composite([{ input: panel }]).webp().toBuffer();
    return new Response(image, { headers: { 'Content-Type': 'image/webp' } });
  }
  if (url.hostname !== 'tonarinoyj.jp') return realFetch(input, init);
  const episodeId = /episode\/(?:v)?(\d+)/.exec(url.pathname)?.[1] ?? '123';
  const payload = comic(episodeId);
  // The chapter list is not there at once, as with the real publisher.
  await new Promise((resolve) => setTimeout(resolve, 700));
  if (url.pathname.endsWith('.json')) return new Response(payload, { headers: { 'Content-Type': 'application/json' } });
  return new Response(`<html><script id="episode-json" data-value="${payload.replaceAll('"', '&quot;')}"></script></html>`, {
    headers: { 'Content-Type': 'text/html' },
  });
};
