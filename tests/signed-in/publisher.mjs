// Loaded into the test server with --import. Answers for one publisher, so nothing leaves this computer.
import { readFile } from 'node:fs/promises';

const pageNames = ['page_1.webp', ...Array.from({ length: 5 }, (_, i) => `panel_${i + 1}.webp`)];
// The progress tests need six distinct non-blank pages per episode. A new episode uses different
// KanaPanel art so re-opening from the same account tests a new conversion rather than a cache hit.
const editionByEpisode = new Map([
  ['123', 'free-cat-clock-ja'],
  ['456', 'free-hungry-cat-ja'],
  ['321', 'free-cat-in-box-ja'],
  // Metadata lookup succeeds before the test blocks the chapter listing.
  ['789', 'free-cat-in-box-ja'],
  ['13932016480028985383', 'free-lost-hat-ja'],
]);
const comicFor = (episode) => JSON.stringify({
  readableProduct: {
    title: '[第1話] リンク',
    isPublic: true,
    series: { title: 'リンクのまんが' },
    pageStructure: {
      choJuGiga: 'none',
      pages: pageNames.map((_, i) => ({ type: 'main', src: `https://cdn-img.tonarinoyj.jp/public/page/2/${episode}/${i}` })),
    },
  },
});
const realFetch = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : input);
  if (url.hostname === 'cdn-img.tonarinoyj.jp') {
    const [, episode, index] = url.pathname.match(/^\/public\/page\/2\/(\d+)\/(\d+)$/) ?? [];
    const edition = editionByEpisode.get(episode);
    const pageName = pageNames[Number(index)];
    if (!edition || !pageName) return new Response(null, { status: 404 });
    const page = await readFile(new URL(`../../public/gallery/${edition}/${pageName}`, import.meta.url));
    return new Response(page, { headers: { 'Content-Type': 'image/webp' } });
  }
  if (url.hostname !== 'tonarinoyj.jp') return realFetch(input, init);
  const [, episode] = url.pathname.match(/^\/episode\/(\d+)(?:\.json)?$/) ?? [];
  if (!editionByEpisode.has(episode)) return new Response(null, { status: 404 });
  // The chapter list is not there at once, as with the real publisher.
  await new Promise((resolve) => setTimeout(resolve, 700));
  const comic = comicFor(episode);
  if (url.pathname.endsWith('.json')) return new Response(comic, { headers: { 'Content-Type': 'application/json' } });
  return new Response(`<html><script id="episode-json" data-value="${comic.replaceAll('"', '&quot;')}"></script></html>`, {
    headers: { 'Content-Type': 'text/html' },
  });
};
