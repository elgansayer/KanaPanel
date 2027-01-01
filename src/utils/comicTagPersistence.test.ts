import test from 'node:test';
import assert from 'node:assert/strict';
import { editTagCorrections, mergeAutoTags, publicTagCodes, restoreUserTagFields, serializeUserTagFields } from './comicTags.ts';

test('private tag fields round-trip multiple languages, custom tags, and dismissed suggestions', () => {
  const fields = serializeUserTagFields(
    ['school', 'language:th', 'language:ar', 'custom:food-vocabulary'],
    ['romance', 'language:fr'],
  );
  assert.deepEqual(fields, {
    tags: ['school'],
    customTags: ['food-vocabulary'],
    languageTags: ['th', 'ar'],
    removedLanguageTags: ['fr'],
    tagCorrections: ['romance'],
  });
  assert.deepEqual(restoreUserTagFields(fields), {
    tags: ['school', 'language:th', 'language:ar', 'custom:food-vocabulary'],
    removed_tags: ['romance', 'language:fr'],
  });
});

test('public tags discard private language and custom fields', () => {
  assert.deepEqual(publicTagCodes(['cats', 'language:th', 'custom:private', 'unknown']), ['cats']);
});

test('unchecked suggestions and removed tags stay dismissed until the reader restores them', () => {
  const before = {
    tags: ['language:th', 'cats', 'custom:private'],
    tag_suggestions: ['romance', 'food'],
    removed_tags: ['travel', 'language:ar'],
  };
  const selected = ['cats', 'food', 'language:ar'];
  const dismissed = editTagCorrections(before, selected);
  assert.deepEqual(dismissed, ['travel', 'language:th', 'romance']);
  assert.deepEqual(mergeAutoTags(selected, ['language:th', 'travel', 'romance', 'school'], dismissed), [
    ...selected, 'school',
  ]);
});
