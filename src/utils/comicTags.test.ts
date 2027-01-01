import assert from 'node:assert/strict';
import test from 'node:test';
import type { SeriesEntry } from '../types/reader';
import { similarComics } from './comicTags';

function comic(series_slug: string, metadata: Pick<SeriesEntry, 'tags' | 'tag_suggestions'> = {}): SeriesEntry {
  return {
    series_slug,
    series_title: series_slug,
    english_title: '',
    series_title_kana: '',
    cover_image_url: '',
    source_site: '',
    start_url: '',
    manifest_url: '',
    chapter_count: 1,
    ...metadata,
  };
}

test('similar comics rank by distinct shared applied tags and preserve input order for ties', () => {
  const start = comic('start', { tags: ['cats', 'cats', 'funny', 'language:th', 'unknown'] });
  const singleMatch = comic('single-match', { tags: ['funny', 'food'] });
  const repeatedMatch = comic('repeated-match', { tags: ['cats', 'cats', 'cats'] });
  const bestMatch = comic('best-match', { tags: ['cats', 'language:th'] });
  const available = [singleMatch, repeatedMatch, bestMatch];

  assert.deepEqual(similarComics(start, available), [bestMatch, singleMatch, repeatedMatch]);
  assert.deepEqual(available, [singleMatch, repeatedMatch, bestMatch]);
});

test('similar comics exclude the starting comic and require a valid applied tag on both comics', () => {
  const start = comic('start', { tags: ['cats', 'unknown'], tag_suggestions: ['travel'] });
  const match = comic('related', { tags: ['cats'] });
  const available = [
    start,
    { ...start },
    comic('unrelated', { tags: ['school'] }),
    comic('invalid-only', { tags: ['unknown'] }),
    comic('suggested-only', { tag_suggestions: ['cats'] }),
    comic('suggested-by-start', { tags: ['travel'] }),
    comic('untagged'),
    match,
  ];

  assert.deepEqual(similarComics(start, available), [match]);
  assert.deepEqual(similarComics(comic('empty', { tags: [], tag_suggestions: ['cats'] }), available), []);
  assert.deepEqual(similarComics(comic('suggestions', { tag_suggestions: ['cats'] }), available), []);
});
