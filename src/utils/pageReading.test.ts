import assert from 'node:assert/strict';
import test from 'node:test';
import { chapterDirection, chapterTagConfidence, chapterTagSuggestions, PAGE_TRANSCRIPTION_PROMPT, pageReadingSchema, parsePageReading, type PageReading } from './pageReading';
import { inferTags, uploadHints } from './comicTags';
import { lineWords, shownLine } from './comicLine';

const page = (dialogues: unknown[], more: Record<string, unknown> = {}) =>
  JSON.stringify({ reading_direction: 'ltr', panels: [{ box_2d: [0, 0, 1000, 1000] }], dialogues, ...more });
const line = (over: Record<string, unknown>) => ({
  speaker_id: 'A', language: 'ja', text: '猫だ', reading: 'ねこ だ', romanization: 'neko da', translation: 'It is a cat', box_2d: [100, 100, 200, 200], ...over,
});

test('a page is asked for in the language of the reader', () => {
  const { translation } = pageReadingSchema('bn').properties.dialogues.items.properties;
  assert.ok(translation);
  assert.match(translation.description, /Bangla translation/);
});

test('deferred OCR transcribes and segments without requesting or keeping glosses', () => {
  const schema = pageReadingSchema(null).properties.dialogues.items;
  assert.equal(Object.hasOwn(schema.properties, 'translation'), false);
  assert.ok(!schema.required.includes('translation'));
  assert.match(PAGE_TRANSCRIPTION_PROMPT, /with its language, transcription, reading, romanization\./);
  const [dialogue] = parsePageReading(page([line({})]), null).dialogues;
  assert.deepEqual(
    [dialogue.original_jp, dialogue.spaced_kana, dialogue.translation_en, dialogue.translations],
    ['猫だ', 'ねこ だ', '', undefined],
  );
});

test('word types keep their place across script choices and languages', () => {
  const word = (surface: string, word_type: string, kana = '') => ({ surface, word_type, kana });
  const words = [word('猫', 'noun', 'ねこ'), word('が', 'particle', 'が'), word('走る', 'verb', 'はしる'), word('。', 'unknown', '。')];
  const { dialogues: [japanese, thai, arabic, wrongText, wrongReading] } = parsePageReading(page([
    line({ text: '猫が走る。', reading: 'ねこ が はしる。', words }),
    line({ language: 'th', text: 'แมววิ่ง', reading: '', words: [word('แมว', 'noun'), word('วิ่ง', 'verb')] }),
    line({ language: 'ar', text: 'ركض سريعًا.', reading: '', words: [word('ركض', 'verb'), word('سريعًا', 'adverb'), word('.', 'unknown')] }),
    line({ text: '犬が走る。', reading: 'ねこ が はしる。', words }),
    line({ text: '猫が走る。', reading: 'いぬ が はしる。', words }),
  ]), 'en');
  for (const settings of [
    { letters: 'own', showOriginalJp: true },
    { letters: 'own', showOriginalJp: false },
    { letters: 'latin', showOriginalJp: false },
  ] as const) {
    assert.deepEqual(shownLine(japanese, settings).words.map(({ word }) => word?.wordType), ['noun', 'particle', 'verb', undefined]);
  }
  assert.deepEqual(lineWords(thai).map(({ wordType }) => wordType), ['noun', 'verb']);
  assert.deepEqual(lineWords(arabic).map(({ wordType }) => wordType), ['verb', 'adverb', undefined]);
  assert.equal(wrongText.tokens, undefined);
  assert.equal(wrongReading.tokens, undefined);
});

test('page tagging distinguishes everyday vocabulary and downward reading progression', () => {
  const tags = pageReadingSchema('en').properties.tags.items.properties.code.enum;
  assert.ok(tags.includes('everyday-vocabulary'));
  assert.ok(tags.includes('reading-down'));
  assert.match(pageReadingSchema('en').properties.tags.description, /reading-down/);
});

test('Japanese for an English reader is kept as apps before 1.3.0 know it', () => {
  const { dialogues } = parsePageReading(page([line({})]), 'en');
  assert.deepEqual(dialogues, [
    { speaker_id: 'A', original_jp: '猫だ', spaced_kana: 'ねこ だ', romaji: 'neko da', translation_en: 'It is a cat', bbox: [100, 100, 200, 200], ocr_lang: 'ja' },
  ]);
});

test('every line has its own language, also on a page that mixes them', () => {
  const { dialogues, direction } = parsePageReading(
    page([
      line({ language: 'th', text: 'ฝนตก', reading: 'ฝน ตก', romanization: 'fon tok', translation: 'বৃষ্টি হচ্ছে' }),
      line({ language: 'fr-FR', text: 'Bonjour !', reading: 'x', romanization: 'bonjour', translation: 'হ্যালো!' }),
      line({ language: 'bn', text: 'বিড়াল', reading: '', romanization: 'biral', translation: 'বিড়াল' }),
      // The model called this Chinese, but Chinese has no kana
      line({ language: 'zh', text: '猫だ', translation: 'বিড়াল' }),
    ]),
    'bn'
  );
  assert.deepEqual(
    dialogues.map((d) => [d.lang, d.spaced_kana, d.romaji, d.translation_en, d.translations?.bn]),
    [
      ['th', 'ฝน ตก', 'fon tok', '', 'বৃষ্টি হচ্ছে'],
      ['fr', 'Bonjour !', '', '', 'হ্যালো!'],
      ['bn', 'বিড়াল', 'biral', '', undefined],
      [undefined, 'ねこ だ', 'neko da', '', 'বিড়াল'],
    ]
  );
  assert.equal(direction, 'ltr');
});

test('words that are not in the text are not used, and a line in no language gets that of the page', () => {
  const { dialogues } = parsePageReading(
    page([
      line({ language: 'th', text: 'ฝนตก', reading: 'หิมะ ตก' }),
      line({ language: 'th', text: 'แมว', reading: 'แมว' }),
      line({ language: 'und', text: '…!?', reading: '' }),
      line({ text: ' ', reading: '' }),
    ]),
    'en'
  );
  assert.deepEqual(dialogues.map((d) => [d.lang, d.spaced_kana]), [['th', 'ฝนตก'], ['th', 'แมว'], ['th', '…!?']]);
});

test('explicit kanji-only Japanese is evidence and guessed display languages are not', () => {
  const { dialogues } = parsePageReading(page([
    line({ language: 'ja', text: '誕生日', reading: 'たんじょうび' }),
    line({ language: 'ja', text: '電話', reading: 'でんわ' }),
    line({ language: 'th', text: 'สวัสดี', reading: 'สวัสดี', romanization: 'sawatdi' }),
    line({ language: 'und', text: 'XYZ', reading: 'XYZ' }),
  ]), 'en');
  assert.equal(dialogues[0].lang, undefined);
  assert.equal(dialogues[0].ocr_lang, 'ja');
  assert.equal(dialogues[3].lang, undefined);
  assert.equal(dialogues[3].ocr_lang, 'und');
  const chapters = [{ chapter_id: 'chapter_0001', panels: [{ dialogues }] }];
  const { applied, suggestions } = inferTags({ english_title: 'Test', language: 'und' }, chapters);
  assert.ok(applied.includes('language:ja'));
  assert.ok(applied.includes('language:th'));
  assert.ok(suggestions.includes('multilingual'));
  assert.ok(!applied.includes('multilingual'));
  const nonJapanese = parsePageReading(page([
    line({ language: 'ar', text: 'مرحبًا', reading: '' }),
    line({ language: 'und', text: 'XYZ', reading: '' }),
    line({ language: 'und', text: 'ABC', reading: '' }),
    line({ language: 'th', text: 'สวัสดี', reading: '' }),
  ]), 'en');
  assert.deepEqual(nonJapanese.dialogues.map(({ lang }) => lang), ['ar', 'ar', 'ar', 'th']);
  assert.equal(uploadHints('Test', [nonJapanese]).language, undefined, 'display fallback does not break the tie');
});

test('an answer without panels or lines is an error, so that the page is not paid for', () => {
  assert.throws(() => parsePageReading('{"dialogues":[]}', 'en'));
  assert.throws(() => parsePageReading('', 'en'));
});

test('a chapter has one direction, and pages with several panels decide', () => {
  const read = (direction: 'rtl' | 'ltr', panels: number): PageReading => ({ direction, directionEvidence: direction, dialogues: [], panelBoxes: Array(panels).fill([0, 0, 1, 1]) });
  assert.equal(chapterDirection([read('ltr', 1), read('ltr', 1), read('rtl', 4)]), 'rtl');
  assert.equal(chapterDirection([read('ltr', 4), read('rtl', 1)]), 'ltr');
  assert.equal(chapterDirection([]), 'rtl');
});

test('two OCR panels without an explicit direction do not provide RTL evidence', () => {
  const panels = [{ box_2d: [0, 0, 400, 400] }, { box_2d: [500, 500, 1000, 1000] }];
  const missing = parsePageReading(page([], { reading_direction: undefined, panels }), 'en');
  const malformed = parsePageReading(page([], { reading_direction: 'diagonal', panels }), 'en');
  const ltr = parsePageReading(page([], { reading_direction: 'ltr', panels }), 'en');
  assert.equal(missing.direction, 'rtl');
  assert.equal(chapterDirection([missing, malformed]), 'rtl');
  assert.deepEqual(chapterTagConfidence([missing, malformed]), {});
  assert.equal(chapterDirection([missing, malformed, ltr]), 'ltr');
  assert.deepEqual(chapterTagConfidence([missing, malformed, ltr]), { 'reading-ltr': 0.9 });
});

test('AI tag suggestions stay in the page vocabulary and recurring subjects rank first', () => {
  const read = (tags?: unknown) => parsePageReading(page([], { tags }), 'en');
  const first = read(['beginner', 'cats', 'cats', 'short', 'cute', 'invented']);
  const second = read(['school', 'cute']);
  assert.deepEqual(chapterTagSuggestions([first, second]), ['cute', 'cats', 'school']);
  assert.deepEqual(chapterTagSuggestions([second, first]), ['cute', 'cats', 'school']);
  assert.equal(chapterTagSuggestions([read(), read('cats')]), undefined);
});

test('AI tag confidence is bounded, retained for comic-level application, and rejects weak signals', () => {
  const parsed = parsePageReading(page([], { tags: [
    { code: 'family', confidence: 0.9 },
    { code: 'romance', confidence: 0.7 },
    { code: 'cats', confidence: 0.4 },
    { code: 'school', confidence: 1.2 },
    { code: 'invented', confidence: 0.99 },
  ] }), 'en');
  assert.deepEqual(parsed.tagSuggestions, ['family', 'romance']);
  assert.deepEqual(parsed.tagConfidence, { family: 0.9, romance: 0.7 });
  assert.deepEqual(chapterTagConfidence([parsed]), { family: 0.9, romance: 0.7 });
  const tags = pageReadingSchema('en').properties.tags;
  assert.equal(tags.maxItems, 8);
  assert.ok(tags.items.properties.confidence);
});

test('chapter progression tags are separate from vertical text and use multi-panel evidence', () => {
  const ltr = parsePageReading(page([], { reading_direction: 'ltr' }), 'en');
  const rtlMany = parsePageReading(page([], { reading_direction: 'rtl', panels: [
    { box_2d: [0, 0, 400, 400] }, { box_2d: [500, 500, 1000, 1000] },
  ] }), 'en');
  assert.deepEqual(chapterTagConfidence([ltr]), {});
  assert.deepEqual(chapterTagConfidence([rtlMany]), { 'reading-rtl': 0.9 });
});

test('conflicting or tied horizontal and top-to-bottom progression signals abstain', () => {
  const ltrMany = parsePageReading(page([], { reading_direction: 'ltr', panels: [
    { box_2d: [0, 0, 400, 400] }, { box_2d: [500, 500, 1000, 1000] },
  ] }), 'en');
  const rtlMany = parsePageReading(page([], { reading_direction: 'rtl', panels: [
    { box_2d: [0, 0, 400, 400] }, { box_2d: [500, 500, 1000, 1000] },
  ] }), 'en');
  const topDown = parsePageReading(page([], { tags: [{ code: 'reading-down', confidence: 0.9 }] }), 'en');
  assert.deepEqual(chapterTagConfidence([ltrMany, rtlMany]), {});
  assert.deepEqual(chapterTagConfidence([ltrMany, topDown]), {});
});
