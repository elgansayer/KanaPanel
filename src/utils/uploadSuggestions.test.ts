import assert from 'node:assert/strict';
import test from 'node:test';
import { suggestComicMetadata } from './uploadSuggestions';

test('suggestComicMetadata cleans file paths and extensions into a title', () => {
  assert.deepEqual(suggestComicMetadata('downloads/My_Manga.02.cbz'), { title: 'My Manga 02', author: '' });
});

test('suggestComicMetadata suggests bracketed credits as editable author metadata', () => {
  assert.deepEqual(suggestComicMetadata('[Akira Toriyama] Dragon Ball 01.pdf'), { title: 'Dragon Ball 01', author: 'Akira Toriyama' });
});

test('suggestComicMetadata does not invent metadata for an empty name', () => {
  assert.deepEqual(suggestComicMetadata(''), { title: '', author: '' });
});
