import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeDescrambleTiles,
  makeFirestoreSafeId,
  parseEpisodeAuthorFromHtml,
  parseEpisodeJsonFromHtml,
  seriesSlugForEpisodeUrl,
  toEpisodeJsonUrl,
  tonariEpisode,
  validateCdnImageUrl,
  isPublisherComic,
  validatePublisherUrl,
} from './gigaviewer.ts';

test('parseEpisodeJsonFromHtml parses single- and double-quoted GigaViewer script tags', () => {
  const htmlSingle = `<script id='episode-json' type='text/json' data-value='{&quot;readableProduct&quot;:{&quot;title&quot;:&quot;[第1話]怪獣8号&quot;,&quot;nextReadableProductUri&quot;:&quot;https://shonenjumpplus.com/episode/2&quot;}}'></script>`;
  const parsed1 = parseEpisodeJsonFromHtml(htmlSingle);
  assert.ok(parsed1);
  assert.equal((parsed1.readableProduct as { title: string }).title, '[第1話]怪獣8号');

  const htmlDouble = `<script data-value="{&quot;readableProduct&quot;:{&quot;title&quot;:&quot;Ch 1&quot;}}" id="episode-json"></script>`;
  const parsed2 = parseEpisodeJsonFromHtml(htmlDouble);
  assert.ok(parsed2);
  assert.equal((parsed2.readableProduct as { title: string }).title, 'Ch 1');

  assert.equal(parseEpisodeJsonFromHtml('<html>no script</html>'), null);
});

test('computeDescrambleTiles generates 16 4x4 transposed tiles with multiple-of-8 dimensions', () => {
  const tiles = computeDescrambleTiles(800, 1150, 4, 8);
  assert.equal(tiles.length, 16);
  // floor(800 / 32) * 8 = 25 * 8 = 200
  // floor(1150 / 32) * 8 = 35 * 8 = 280
  assert.equal(tiles[0].width, 200);
  assert.equal(tiles[0].height, 280);

  // Tile (row=1, col=2) should move from (col*200, row*280) = (400, 280) -> (row*200, col*280) = (200, 560)
  const tileR1C2 = tiles[1 * 4 + 2];
  assert.deepEqual(tileR1C2, {
    srcLeft: 400,
    srcTop: 280,
    dstLeft: 200,
    dstTop: 560,
    width: 200,
    height: 280,
  });

  // Invalid dimensions return empty array safely
  assert.deepEqual(computeDescrambleTiles(0, 100), []);
  assert.deepEqual(computeDescrambleTiles(10, 10), []);
});

test('validatePublisherUrl and validateCdnImageUrl enforce strict SSRF allowlists', () => {
  assert.ok(validatePublisherUrl('https://tonarinoyj.jp/episode/10000000000000000001'));
  assert.ok(validatePublisherUrl('https://shonenjumpplus.com/episode/10000000000000000002'));
  assert.equal(validatePublisherUrl('http://tonarinoyj.jp/episode/10000000000000000001'), null);
  assert.equal(validatePublisherUrl('https://169.254.169.254/latest/meta-data'), null);
  assert.equal(validatePublisherUrl('https://evil.example.com/episode/1'), null);

  assert.ok(
    validateCdnImageUrl('https://cdn-img.tonarinoyj.jp/public/page/2/10000000000000000009-abc')
  );
  assert.ok(
    validateCdnImageUrl('https://cdn-scissors.gigaviewer.com/image/scale/abc/thumb')
  );
  assert.equal(validateCdnImageUrl('https://localhost:3000/secret.png'), null);
  assert.equal(validateCdnImageUrl('https://cdn-img.tonarinoyj.jp:8443/page.jpg'), null);
  assert.equal(
    validateCdnImageUrl('https://a:b@cdn-img.tonarinoyj.jp/page.jpg?1696#x')?.toString(),
    'https://cdn-img.tonarinoyj.jp/page.jpg',
    'one image has one address, so it is fetched and kept once'
  );
  assert.equal(validateCdnImageUrl('http://cdn-img.tonarinoyj.jp/page.jpg'), null);
});

test('toEpisodeJsonUrl appends .json cleanly without duplication', () => {
  const u1 = new URL('https://tonarinoyj.jp/episode/10000000000000000001/');
  assert.equal(toEpisodeJsonUrl(u1), 'https://tonarinoyj.jp/episode/10000000000000000001.json');

  const u2 = new URL('https://tonarinoyj.jp/episode/10000000000000000001.json');
  assert.equal(toEpisodeJsonUrl(u2), 'https://tonarinoyj.jp/episode/10000000000000000001.json');
});

test('makeFirestoreSafeId produces deterministic ASCII IDs matching Firestore isValidId', () => {
  const id1 = makeFirestoreSafeId('word', 'しゅみ');
  const id2 = makeFirestoreSafeId('word', 'しゅみ');
  const id3 = makeFirestoreSafeId('sentence', 'しゅみ で ヒーロー を やっている もの だ');
  assert.equal(id1, id2);
  assert.notEqual(id1, id3);
  assert.match(id1, /^[a-zA-Z0-9_-]{1,128}$/);
  assert.match(id3, /^[a-zA-Z0-9_-]{1,128}$/);
});

test('parseEpisodeAuthorFromHtml reads the creator credit', () => {
  assert.equal(parseEpisodeAuthorFromHtml('<p class="author-name">A &amp; B,\n 山田</p>'), 'A & B, 山田');
  assert.equal(parseEpisodeAuthorFromHtml('<h2 class="series-header-author">山田\n</h2>'), '山田');
  assert.equal(parseEpisodeAuthorFromHtml('<p>No credit</p>'), '');
});

test('seriesSlugForEpisodeUrl is stable and unique per episode link', () => {
  const slug = seriesSlugForEpisodeUrl(new URL('https://tonarinoyj.jp/episode/13932016480028985383?from=x'));
  assert.equal(slug, 'tonarinoyj-jp-13932016480028985383');
  assert.match(slug, /^[a-z0-9-]{2,60}$/);
  assert.notEqual(slug, seriesSlugForEpisodeUrl(new URL('https://tonarinoyj.jp/episode/13932016480028985382')));
});

test('isPublisherComic finds comics from a publisher, and leaves the reader\'s own alone', () => {
  assert.ok(isPublisherComic({ start_url: 'https://tonarinoyj.jp/episode/1' }));
  assert.ok(isPublisherComic({ start_url: '', last_episode_url: 'https://shonenjumpplus.com/episode/2' }));
  assert.ok(isPublisherComic({ start_url: '', source_site: 'Comic-Days.com' }));
  assert.equal(isPublisherComic({ start_url: '', source_site: 'Personal upload' }), false);
  assert.equal(isPublisherComic({ start_url: 'https://example.com/my-comic', last_episode_url: '' }), false);
  assert.equal(isPublisherComic({}), false);
});

test('Tonari links preserve long episode IDs and discard pasted tracking parameters', () => {
  const episode = 'https://tonarinoyj.jp/episode/13932016480028985383';
  assert.equal(tonariEpisode(episode), episode);
  assert.equal(tonariEpisode(` v${episode}/?from=share#page `), episode);
  for (const invalid of [
    'http://tonarinoyj.jp/episode/1', 'https://tonarinoyj.jp.example.org/episode/1',
    'https://name@tonarinoyj.jp/episode/1', 'https://tonarinoyj.jp:8443/episode/1',
    'https://tonarinoyj.jp/episode/1/extra', 'https://tonarinoyj.jp/episode/not-an-id',
    'https://comic-days.com/episode/1', 'https://example.org/comic.pdf',
  ]) assert.equal(tonariEpisode(invalid), null, invalid);
});
