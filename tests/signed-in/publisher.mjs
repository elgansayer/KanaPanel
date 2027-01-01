// Loaded into the test server with --import. Answers for one publisher, so nothing leaves this computer.
import sharp from 'sharp';

const PAGES = 6;
const pages = await Promise.all(Array.from({ length: PAGES }, (_, index) =>
  sharp({ create: { width: 800, height: 1200, channels: 3, background: { r: 216 + index * 5, g: 216 + index * 5, b: 216 + index * 5 } } }).webp().toBuffer()
));
const comic = JSON.stringify({
  readableProduct: {
    title: '[第1話] リンク',
    isPublic: true,
    series: { title: 'リンクのまんが' },
    pageStructure: {
      choJuGiga: 'none',
      pages: Array.from({ length: PAGES }, (_, i) => ({ type: 'main', src: `https://cdn-img.tonarinoyj.jp/public/page/2/${i}` })),
    },
  },
});
const realFetch = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : input);
  if (url.hostname === 'cdn-img.tonarinoyj.jp') {
    const pageIndex = Number(url.pathname.split('/').at(-1));
    return new Response(pages[pageIndex] ?? pages[0], { headers: { 'Content-Type': 'image/webp' } });
  }
  if (url.hostname !== 'tonarinoyj.jp') return realFetch(input, init);
  // The chapter list is not there at once, as with the real publisher
  await new Promise((resolve) => setTimeout(resolve, 700));
  if (url.pathname.endsWith('.json')) return new Response(comic, { headers: { 'Content-Type': 'application/json' } });
  return new Response(`<html><script id="episode-json" data-value="${comic.replaceAll('"', '&quot;')}"></script></html>`, {
    headers: { 'Content-Type': 'text/html' },
  });
};
