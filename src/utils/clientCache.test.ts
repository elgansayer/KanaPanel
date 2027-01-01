import test from 'node:test';
import assert from 'node:assert/strict';
import { getCachedChaptersForSeries, setCachedChapter } from './clientCache.ts';

test('retagging reads only chapters already cached for the selected profile and series', async () => {
  const chapter = (chapter_id: string) => ({
    chapter_id,
    chapter_number: 1,
    title: chapter_id,
    panels: [],
  });
  setCachedChapter('retag-series', chapter('one'), 'retag-profile');
  setCachedChapter('retag-series', chapter('two'), 'another-profile');
  setCachedChapter('retag-series-else', chapter('three'), 'retag-profile');

  assert.deepEqual(
    (await getCachedChaptersForSeries('retag-series', 'retag-profile')).map((item) => item.chapter_id),
    ['one'],
  );
});
