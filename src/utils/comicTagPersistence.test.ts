import test from 'node:test';
import assert from 'node:assert/strict';
import { editTagCorrections, languageTag, MAX_COMIC_LANGUAGE_TAGS, mergeAutoTags, publicTagCodes, restoreUserTagFields, serializeUserTagFields } from './comicTags.ts';
import { readerLanguages } from './languages.ts';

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

test('private applied and removed language fields can hold the reader language catalog', () => {
  const { mine, withMenus, withoutMenus } = readerLanguages('en');
  const tags = [...new Set([...mine, ...withMenus, ...withoutMenus].flatMap((code) => languageTag(code) ?? []))];
  assert.ok(tags.length > 20 && tags.length <= MAX_COMIC_LANGUAGE_TAGS);
  const fields = serializeUserTagFields(tags, tags);
  assert.deepEqual(restoreUserTagFields(fields), { tags, removed_tags: tags });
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
