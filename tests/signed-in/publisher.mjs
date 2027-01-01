// Loaded into the test server with --import. Answers for one publisher, so nothing leaves this computer.
import sharp from 'sharp';

const PAGES = 6;
const comicFor = (episode) => JSON.stringify({
  readableProduct: {
    title: '[第1話] リンク',
    isPublic: true,
    series: { title: 'リンクのまんが' },
    pageStructure: {
      choJuGiga: 'none',
      pages: Array.from({ length: PAGES }, (_, i) => ({ type: 'main', src: `https://cdn-img.tonarinoyj.jp/public/page/${episode}/${i}` })),
    },
  },
});
const realFetch = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : input);
  if (url.hostname === 'cdn-img.tonarinoyj.jp') {
    // Each page must have different pixels to test every OCR call against the production cache.
    const [, episode, index] = /\/public\/page\/(\d+)\/(\d+)$/.exec(url.pathname) ?? [];
    if (episode === undefined) return new Response('', { status: 404 });
    const unique = Buffer.from(episode);
    const hue = 25 + unique.reduce((sum, digit) => (sum * 31 + digit) % 120, Number(index));
    const inset = Buffer.from(`<svg width="280" height="600"><rect width="280" height="600" fill="rgb(${hue},${hue},${hue})"/></svg>`);
    const page = await sharp({ create: { width: 800, height: 1200, channels: 3, background: '#ddd' } })
      .composite([{ input: inset }]).webp().toBuffer();
    return new Response(page, { headers: { 'Content-Type': 'image/webp' } });
  }
  if (url.hostname !== 'tonarinoyj.jp') return realFetch(input, init);
  // The chapter list is not there at once, as with the real publisher
  await new Promise((resolve) => setTimeout(resolve, 700));
  const comic = comicFor(/\/episode\/(\d+)/.exec(url.pathname)?.[1] ?? '2');
  if (url.pathname.endsWith('.json')) return new Response(comic, { headers: { 'Content-Type': 'application/json' } });
  return new Response(`<html><script id="episode-json" data-value="${comic.replaceAll('"', '&quot;')}"></script></html>`, {
    headers: { 'Content-Type': 'text/html' },
  });
};
