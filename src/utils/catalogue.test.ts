import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCatalogueSearch, createWikidataProvider, rankCatalogueMatches } from './catalogue';

const claim = (value: unknown) => ({ rank: 'normal', mainsnak: { datavalue: { value } } });
const item = (id: string) => claim({ id });
const json = (body: unknown) => new Response(JSON.stringify(body));

test('finds multilingual works, omits unrelated results and sends only the approved title', async () => {
  const requests: URL[] = [];
  const fetcher: typeof fetch = async (input, options) => {
    const url = new URL(String(input));
    requests.push(url);
    assert.equal(url.origin, 'https://www.wikidata.org');
    assert.equal(url.searchParams.get('maxlag'), '5');
    assert.equal(options?.credentials, 'omit');
    assert.equal(options?.referrerPolicy, 'no-referrer');
    assert.match(new Headers(options?.headers).get('Api-User-Agent') ?? '', /KanaPanel.*github\.com/);
    if (url.searchParams.get('action') === 'wbsearchentities') {
      assert.equal(url.searchParams.get('search'), '별의 밤');
      assert.equal(url.searchParams.get('language'), 'ko');
      return json({ search: [{ id: 'Q1' }, { id: 'Q1' }, { id: 'Q2' }, { id: 'javascript:bad' }] });
    }
    if (requests.length === 2) {
      assert.equal(url.searchParams.get('ids'), 'Q1|Q2');
      return json({ entities: {
        Q1: { labels: { ko: { value: '별의 밤' }, en: { value: 'Night of Stars' } },
          descriptions: { en: { value: 'a graphic novel' } },
          claims: {
            P31: [item('Q725377')], P50: [item('Q3')], P407: [item('Q4')], P136: [item('Q5')],
            P1476: [claim({ text: '별의 밤', language: 'ko' })], P212: [claim('9780306406157')],
            P577: [claim({ time: '+2020-08-19T00:00:00Z', precision: 11 })], P478: [claim('4')],
            P123: [item('Q6')], P110: [item('Q7')], P1104: [claim({ amount: '+149' })],
            P1406: [item('Q7333457')], P18: [claim('Cover.jpg')],
          },
        },
        Q2: { labels: { ko: { value: '별의 밤' } }, claims: { P31: [item('Q5')] } },
      } });
    }
    return json({ entities: {
      Q3: { labels: { ko: { value: '작가' } } }, Q4: { claims: { P218: [claim('ko')] } },
      Q5: { labels: { en: { value: 'Adventure' } } }, Q6: { labels: { ko: { value: '출판사' } } },
      Q7: { labels: { ko: { value: '화가' } } },
    } });
  };
  const search = createCatalogueSearch([createWikidataProvider(fetcher, 0)]);
  const signal = new AbortController().signal;
  const details = { title: '별의 밤', language: 'ko', author: '작가', volume: '04',
    isbn: '9780306406157', description: 'my private notes', identifiers: { custom: 'reader-private-id' } };
  const [match] = await search(details, signal);
  assert.equal(requests.length, 3);
  assert.equal(match.title, '별의 밤');
  assert.deepEqual(match.alternativeTitles, ['Night of Stars']);
  assert.equal(match.author, '작가');
  assert.deepEqual(match.artists, ['화가']);
  assert.equal(match.publisher, '출판사');
  assert.equal(match.language, 'ko');
  assert.equal(match.originalLanguage, 'ko');
  assert.equal(match.direction, 'rtl');
  assert.equal(match.publicationDate, '2020-08-19');
  assert.equal(match.pageCount, 149);
  assert.equal(match.volume, '4');
  assert.deepEqual(match.identifiers, { wikidata: 'Q1', isbn: '9780306406157' });
  assert.equal(match.matchConfidence, 0.995);
  assert.ok(match.matchReasons.includes('isbn'));
  assert.ok(!('cover' in match));
  assert.ok(!requests.some((url) => url.href.includes('private') || url.href.includes('9780306406157')));
  assert.deepEqual(await search(details, signal), [match]);
  assert.equal(requests.length, 3);
});

test('distinguishes ambiguous title-only matches and downranks contrary details', () => {
  const matches = rankCatalogueMatches({ title: 'Moon', volume: '2', author: 'T. K.', language: 'en' }, [
    { title: 'Moon', language: 'en', volume: '2', author: 'T. K.' },
    { title: 'القمر', alternativeTitles: ['Moon'], author: 'T. K.' },
    { title: 'Moon' },
    { title: 'Moon', language: 'ko', volume: '9', author: 'Different' },
    { title: 'Castle' },
  ]);
  assert.deepEqual(matches.map((match) => match.title), ['Moon', 'القمر', 'Moon']);
  assert.ok(matches[0].matchConfidence >= 0.95);
  assert.deepEqual(matches[1].matchReasons, ['alternativeTitle', 'author']);
  assert.ok(matches[2].matchConfidence < 0.7);
});

test('shares one request, aborts a subscriber independently and caches unranked work', async () => {
  let calls = 0;
  let deliver!: (items: { title: string; author: string }[]) => void;
  const search = createCatalogueSearch([{
    search(_title, signal) {
      calls++;
      assert.equal(signal.aborted, false);
      return new Promise((resolve) => { deliver = resolve; });
    },
  }]);
  const first = new AbortController();
  const second = new AbortController();
  const pending = search({ title: 'Moon', author: 'One' }, first.signal);
  const shared = search({ title: 'Moon', author: 'Two' }, second.signal);
  first.abort();
  await assert.rejects(pending, { name: 'AbortError' });
  deliver([{ title: 'Moon', author: 'Two' }, { title: 'Moon', author: 'One' }]);
  assert.equal((await shared)[0].author, 'Two');
  assert.equal((await search({ title: 'Moon', author: 'One' }, second.signal))[0].author, 'One');
  assert.equal(calls, 1);
});

test('cancels underlying work after the last subscriber leaves and allows retry', async () => {
  let calls = 0;
  let cancelled = false;
  const search = createCatalogueSearch([{
    search(title, signal) {
      calls++;
      if (calls > 1) return Promise.resolve([{ title }]);
      return new Promise((_resolve, reject) => signal.addEventListener('abort', () => {
        cancelled = true;
        reject(signal.reason);
      }, { once: true }));
    },
  }]);
  const controller = new AbortController();
  const pending = search({ title: 'Rain' }, controller.signal);
  controller.abort();
  await assert.rejects(pending, { name: 'AbortError' });
  assert.equal(cancelled, true);
  assert.equal((await search({ title: 'Rain' }, new AbortController().signal))[0].title, 'Rain');
  assert.equal(calls, 2);
});

test('falls back to another provider and honours Retry-After', async () => {
  let calls = 0;
  const wikidata = createWikidataProvider(async () => {
    calls++;
    return new Response('', { status: 429, headers: { 'Retry-After': '60' } });
  }, 0);
  const search = createCatalogueSearch([wikidata, { search: async (title) => [{ title }] }]);
  const signal = new AbortController().signal;
  assert.equal((await search({ title: 'Comet' }, signal))[0].title, 'Comet');
  assert.equal((await search({ title: 'Eclipse' }, signal))[0].title, 'Eclipse');
  assert.equal(calls, 1);
});

test('rejects malformed provider responses and does not cache errors', async () => {
  let calls = 0;
  const wikidata = createWikidataProvider(async () => {
    calls++;
    if (calls === 1) return new Response(new Uint8Array(2 * 1024 * 1024 + 1));
    return json({ search: [] });
  }, 0);
  const search = createCatalogueSearch([wikidata]);
  const signal = new AbortController().signal;
  await assert.rejects(search({ title: 'Sun' }, signal), /temporarily unavailable/);
  assert.deepEqual(await search({ title: 'Sun' }, signal), []);
  assert.equal(calls, 2);
});
