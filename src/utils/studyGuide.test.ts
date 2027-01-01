import assert from 'node:assert/strict';
import test from 'node:test';
import { cleanStudyGuide, parseStudyGuide, studyGuidePrompt } from './studyGuide';

test('word study asks for grammar in the reader’s language and keeps source text together', () => {
  const question = studyGuidePrompt({ kind: 'word', text: 'سافرت', source: 'ar', target: 'th', context: 'سافرت صباحًا' });
  assert.deepEqual(JSON.parse(question.input), { text: 'سافرت', context: 'سافرت صباحًا' });
  assert.match(question.schema.properties.dictionaryForm?.description ?? '', /Arabic/);
  assert.match(question.schema.properties.partOfSpeech?.description ?? '', /Thai/);
});

test('a maker can omit an uncertain field and cannot attach word fields to a sentence', () => {
  assert.deepEqual(parseStudyGuide('<think>{}</think>\n{"pronunciation":"/ɡɔ̃/","dictionaryForm":"","partOfSpeech":42}', 'word'), { pronunciation: 'ɡɔ̃' });
  assert.deepEqual(cleanStudyGuide({ pronunciation: '[il plø]', dictionaryForm: 'pleuvoir', partOfSpeech: 'verb' }, 'sentence'), { pronunciation: 'il plø' });
  assert.deepEqual(cleanStudyGuide({ dictionaryForm: 'a'.repeat(81), partOfSpeech: 'two\nlines' }, 'word'), {});
  assert.throws(() => parseStudyGuide('no answer', 'sentence'));
});
