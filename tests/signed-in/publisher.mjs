// Loaded into the test server with --import. Answers for one publisher, so nothing leaves this computer.
import sharp from 'sharp';

const PAGES = 6;
const comic = (episode) => JSON.stringify({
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
    const [episode, index] = url.pathname.split('/').slice(-2);
    // Distinct, non-blank pages exercise all six OCR calls even with the page cache enabled.
    const left = 50 + Number(episode.slice(-3)) % 300;
    const top = 50 + Number(index) * 80;
    const panel = Buffer.from(`<svg width="800" height="1200"><rect x="${left}" y="${top}" width="300" height="350" fill="#333"/></svg>`);
    const page = await sharp({ create: { width: 800, height: 1200, channels: 3, background: '#ddd' } })
      .composite([{ input: panel }]).webp().toBuffer();
    return new Response(page, { headers: { 'Content-Type': 'image/webp' } });
  }
  if (url.hostname !== 'tonarinoyj.jp') return realFetch(input, init);
  // The chapter list is not there at once, as with the real publisher
  await new Promise((resolve) => setTimeout(resolve, 700));
  const result = comic(url.pathname.match(/\/episode\/(\d+)/)?.[1] ?? '0');
  if (url.pathname.endsWith('.json')) return new Response(result, { headers: { 'Content-Type': 'application/json' } });
  return new Response(`<html><script id="episode-json" data-value="${result.replaceAll('"', '&quot;')}"></script></html>`, {
    headers: { 'Content-Type': 'text/html' },
  });
};
