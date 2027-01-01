import test from 'node:test';
import assert from 'node:assert/strict';
import { uploadHints, comicTags, cleanTags, languageTag, tagLabel, uploadLanguageTags, autoUploadTags, accountComicTags } from './comicTags.ts';

test('derive topics from titles or repeated lines, and prefer explicit fixes', () => {
  const hints = uploadHints('School', [{ dialogues: [{ original_jp: '猫です' }, { original_jp: 'ねこ' }] }]);
  assert.equal(hints.language, 'ja');
  assert.deepEqual(hints.tags, ['school', 'cats', 'animals']);
  assert.deepEqual(comicTags({ tag_suggestions: hints.tags }), hints.tags);
  assert.deepEqual(comicTags({ tags: [], tag_suggestions: hints.tags }), []);
});

test('language votes use OCR codes and abstain on ties or empty pages', () => {
  assert.equal(uploadHints('', []).language, undefined);
  assert.equal(uploadHints('', [{ dialogues: [{ lang: 'fr' }, { lang: 'es' }] }]).language, undefined);
  assert.equal(uploadHints('', [{ dialogues: [{ lang: 'fr', original_jp: 'は' }] }]).language, 'fr');
  assert.equal(uploadHints('', [{ dialogues: [{ original_jp: 'What are you doing?' }] }]).language, 'en');
});

test('language tags accept canonical languages, display their names, and ignore unknown languages', () => {
  assert.equal(languageTag('zh_TW'), 'language:zh-Hant');
  assert.deepEqual(cleanTags(['language:zh-Hant', 'language:und', 'language:bad value', 'cats']), ['language:zh-Hant', 'cats']);
  assert.match(tagLabel('language:th'), /Thai/);
  assert.deepEqual(uploadLanguageTags('fr'), ['language:fr']);
  assert.deepEqual(uploadLanguageTags('und'), []);
  assert.deepEqual(autoUploadTags(['school'], ['cats', 'language:fr'], 'fr'), ['school', 'cats', 'language:fr']);
  assert.deepEqual(autoUploadTags([], ['food'], 'und'), ['food']);
});

test('account writes include only the approved topic tags', () => {
  assert.deepEqual(accountComicTags(['cats', 'language:ja', 'surprise', 'cats', 'language:zh-Hant', 'travel']), ['cats', 'travel']);
});
