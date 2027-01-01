import test from 'node:test';
import assert from 'node:assert/strict';
import { restoreUserTagFields, serializeUserTagFields } from './comicTags.ts';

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
  const fields = serializeUserTagFields(['cats', 'language:th', 'custom:private'], []);
  assert.deepEqual(fields.tags, ['cats']);
});
