import assert from 'node:assert/strict';
import test from 'node:test';
import { cleanStudyGuide, parseStudyGuide, studyGuidePrompt } from './studyGuide';

test('word study asks for grammar in the reader’s language and keeps source text together', () => {
  const question = studyGuidePrompt({ kind: 'word', text: 'سافرت', source: 'ar', target: 'th', context: 'سافرت صباحًا' });
  assert.deepEqual(JSON.parse(question.input), { text: 'سافرت', context: 'سافرت صباحًا' });
  assert.match(question.schema.properties.dictionaryForm?.description ?? '', /Arabic/);
  assert.match(question.schema.properties.partOfSpeech?.description ?? '', /Thai/);
  assert.match(question.schema.properties.grammar?.description ?? '', /Thai.*affixes/);
  assert.match(question.schema.properties.example?.description ?? '', /Arabic/);
});

test('a maker can omit an uncertain field and cannot attach word fields to a sentence', () => {
  assert.deepEqual(parseStudyGuide('<think>{}</think>\n{"pronunciation":"/ɡɔ̃/","dictionaryForm":"","partOfSpeech":42}', 'word'), { pronunciation: 'ɡɔ̃' });
  assert.deepEqual(cleanStudyGuide({
    pronunciation: '[il plø]',
    dictionaryForm: 'pleuvoir',
    partOfSpeech: 'verb',
    grammar: 'Impersonal form.',
    example: 'Il pleut encore.',
  }, 'sentence'), { pronunciation: 'il plø' });
  assert.deepEqual(cleanStudyGuide({ dictionaryForm: 'a'.repeat(81), partOfSpeech: 'two\nlines' }, 'word'), {});
  assert.throws(() => parseStudyGuide('no answer', 'sentence'));
});

test('word study preserves original examples, their meanings and inflection explanations', () => {
  const word = {
    dictionaryForm: 'manger',
    meaning: 'to eat',
    example: 'Nous mangeons ici.',
    exampleTranslation: 'We eat here.',
    grammar: 'The ending -ons marks first-person plural in the present tense.',
  };
  assert.deepEqual(cleanStudyGuide(word, 'word'), word);
  assert.deepEqual(cleanStudyGuide({ ...word, example: 'a'.repeat(241) }, 'word'), {
    dictionaryForm: word.dictionaryForm,
    meaning: word.meaning,
    grammar: word.grammar,
  });
});
