// Loaded into the test server with --import. Answers for one publisher, so nothing leaves this computer.
import sharp from 'sharp';

const PAGES = 6;
const comics = (episode) => JSON.stringify({
  readableProduct: {
    title: '[第1話] リンク',
    isPublic: true,
    series: { title: 'リンクのまんが' },
    pageStructure: {
      choJuGiga: 'none',
      pages: Array.from({ length: PAGES }, (_, i) => ({ type: 'main', src: `https://cdn-img.tonarinoyj.jp/public/page/2/${episode}/${i}` })),
    },
  },
});
const realFetch = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : input);
  if (url.hostname === 'cdn-img.tonarinoyj.jp') {
    const [, episode, page] = /\/(\d+)\/(\d+)$/.exec(url.pathname) ?? [];
    // Make each fixture page distinct within and across episodes so this test exercises fresh OCR.
    const episodeMarks = [...(episode ?? '0')].map((digit, index) =>
      `<rect x="${50 + 36 * index}" y="${80 + 20 * Number(digit)}" width="25" height="80" fill="#222"/>`).join('');
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="1200"><rect width="800" height="1200" fill="#fff"/>${episodeMarks}<rect x="${50 + 80 * Number(page ?? 0)}" y="400" width="200" height="220" fill="#444"/></svg>`;
    return new Response(await sharp(Buffer.from(svg)).webp().toBuffer(), { headers: { 'Content-Type': 'image/webp' } });
  }
  if (url.hostname !== 'tonarinoyj.jp') return realFetch(input, init);
  // The chapter list is not there at once, as with the real publisher
  await new Promise((resolve) => setTimeout(resolve, 700));
  const comic = comics(url.pathname.match(/\/episode\/(\d+)/)?.[1] ?? '0');
  if (url.pathname.endsWith('.json')) return new Response(comic, { headers: { 'Content-Type': 'application/json' } });
  return new Response(`<html><script id="episode-json" data-value="${comic.replaceAll('"', '&quot;')}"></script></html>`, {
    headers: { 'Content-Type': 'text/html' },
  });
};
