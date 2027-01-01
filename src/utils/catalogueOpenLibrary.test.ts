import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCatalogueSearch, createOpenLibraryProvider } from './catalogue';

const title = 'ألف ليلة';
const work = { key: '/works/OL123W', title, author_name: ['نور'], first_publish_year: 1999, coverFilename: 'ignore.png' };
const signal = new AbortController().signal;

test('Open Library sends only the chosen title and caches deduplicated facts separately', async () => {
  let calls = 0;
  const search = createCatalogueSearch([createOpenLibraryProvider(async (input, options) => {
    calls++;
    const url = new URL(String(input));
    assert.equal(url.origin + url.pathname, 'https://openlibrary.org/search.json');
    assert.deepEqual(Object.fromEntries(url.searchParams), {
      title, fields: 'key,title,author_name,first_publish_year', limit: '12',
    });
    assert.equal(options?.credentials, 'omit');
    assert.equal(options?.referrerPolicy, 'no-referrer');
    assert.equal(options?.redirect, 'error');
    assert.equal(options?.headers, undefined);
    return Response.json({ docs: [work, work, { ...work, key: '/books/OL123M' }] });
  })]);
  const other = createCatalogueSearch([{ async search() { return []; } }]);
  assert.deepEqual(await other({ title }, signal), []);
  assert.equal(calls, 0);
  const [results, shared] = await Promise.all([search({ title, publisher: 'private' }, signal), search({ title }, signal)]);
  assert.deepEqual(results, shared);
  assert.equal(results.length, 1);
  assert.deepEqual(results[0].identifiers, { openLibrary: 'OL123W' });
  assert.equal(results[0].author, 'نور');
  assert.equal(results[0].publicationYear, 1999);
  assert.equal(results[0].coverFilename, undefined);
  assert.deepEqual(await search({ title }, signal), results);
  assert.equal(calls, 1);
});

test('Open Library distinguishes empty results from malformed data and respects backoff', async () => {
  for (const body of [{}, { docs: [null] }]) {
    await assert.rejects(createOpenLibraryProvider(async () => Response.json(body)).search(title, signal));
  }
  assert.deepEqual(await createOpenLibraryProvider(async () => Response.json({ docs: [] })).search(title, signal), []);
  let calls = 0;
  const provider = createOpenLibraryProvider(async () => {
    calls++;
    return new Response(null, { status: 429, headers: { 'Retry-After': '60' } });
  });
  await assert.rejects(provider.search(title, signal));
  await assert.rejects(provider.search(title, signal), /busy/);
  assert.equal(calls, 1);
});

test('cancelling while throttled prevents the second Open Library request', async () => {
  let calls = 0;
  const provider = createOpenLibraryProvider(async () => {
    calls++;
    return Response.json({ docs: [] });
  });
  await provider.search(title, signal);
  const controller = new AbortController();
  const pending = provider.search('ไทย', controller.signal);
  await new Promise(resolve => setTimeout(resolve, 10));
  controller.abort();
  await assert.rejects(pending, { name: 'AbortError' });
  assert.equal(calls, 1);
});
