import test from 'node:test';
import assert from 'node:assert/strict';
import { uploadHints, comicTags } from './comicTags.ts';
import type { SeriesEntry } from '../types/reader';

test('derive topics from titles or repeated lines, and prefer explicit fixes', () => {
  const hints = uploadHints('School', [{ dialogues: [{ original_jp: '猫です' }, { original_jp: 'ねこ' }] }]);
  assert.equal(hints.language, 'ja');
  assert.deepEqual(hints.tags, ['school', 'cats', 'animals']);
  assert.deepEqual(comicTags({ tag_suggestions: hints.tags } as SeriesEntry), hints.tags);
  assert.deepEqual(comicTags({ tags: [], tag_suggestions: hints.tags } as SeriesEntry), []);
});

test('language votes use OCR codes and abstain on ties or empty pages', () => {
  assert.equal(uploadHints('', []).language, undefined);
  assert.equal(uploadHints('', [{ dialogues: [{ lang: 'fr' }, { lang: 'es' }] }]).language, undefined);
  assert.equal(uploadHints('', [{ dialogues: [{ lang: 'fr', original_jp: 'は' }] }]).language, 'fr');
  assert.equal(uploadHints('', [{ dialogues: [{ original_jp: 'What are you doing?' }] }]).language, 'en');
});
