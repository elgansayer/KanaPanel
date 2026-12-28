import assert from 'node:assert/strict';
import test from 'node:test';
import { cleanServerUrl, modelPickId, sanitizeMakers, voicePickId } from './makers';
import { CHAT_SERVICES, textModels } from './services';
import { buildLinesPrompt, buildTranslationPrompt, parseLinesReply, parseTranslationReply, translationSchema } from './wordTranslation';

test('unknown or damaged choices fall back to KanaPanel', () => {
  assert.equal(sanitizeMakers(null).voice, 'kanapanel');
  assert.equal(sanitizeMakers({ voice: 'someone', translation: 'local' }).voice, 'kanapanel');
  assert.equal(sanitizeMakers({ voice: 'someone', translation: 'local' }).translation, 'local');
  assert.equal(sanitizeMakers({ aiUrl: 5 }).aiUrl, '');
  assert.equal(sanitizeMakers({ voice: 'own', voiceService: 'claude' }).voiceService, 'gemini', 'Claude has no voices');
  assert.equal(sanitizeMakers({ azureRegion: 'evil.example/' }).azureRegion, '', 'the region becomes part of an address');
  assert.deepEqual(sanitizeMakers({ picks: { a: { id: 'x' }, b: null, c: { id: 3 } } }).picks, { a: { id: 'x', label: 'x' } });
});

test('a server address is https, or http on this computer only', () => {
  assert.equal(cleanServerUrl(' http://127.0.0.1:50021/ ', true), 'http://127.0.0.1:50021');
  assert.equal(cleanServerUrl('https://pc.example.ts.net/voice/', false), 'https://pc.example.ts.net/voice');
  assert.equal(cleanServerUrl('http://127.0.0.1:50021', false), null);
  assert.equal(cleanServerUrl('http://192.168.1.5:11434', true), null);
  assert.equal(cleanServerUrl('http://localhost.example.com', true), null);
  assert.equal(cleanServerUrl('https://me:secret@pc.example', true), null);
  assert.equal(cleanServerUrl('javascript:alert(1)', true), null);
  assert.equal(cleanServerUrl('', true), null);
});

test('answers of local models are read with thinking, fences and brackets around them', () => {
  assert.deepEqual(parseTranslationReply('{"translation":" older brother ","kanji":"兄"}', 'word'), { translation: 'older brother', kanji: '兄' });
  assert.equal(parseTranslationReply('<think>{hm}</think>```json\n{"translation":"cat"}\n```', 'word').translation, 'cat');
  assert.equal(parseTranslationReply('{"translation":"[suddenly, all of a sudden]","kanji":""}', 'word').translation, 'suddenly, all of a sudden');
  assert.equal(parseTranslationReply('{"translation":"It is a cat.","kanji":"猫"}', 'sentence').kanji, '');
  assert.throws(() => parseTranslationReply('I do not know', 'word'));
  assert.throws(() => parseTranslationReply('{"translation":""}', 'word'));
});

test('a word is asked with its sentence, and a sentence by its original writing', () => {
  assert.match(buildTranslationPrompt({ kind: 'word', text: 'ねこ', source: 'ja', target: 'en', sentenceJp: '猫です。' }).input, /ねこ\n.*猫です。/);
  assert.equal(buildTranslationPrompt({ kind: 'sentence', text: 'ねこ です。', source: 'ja', target: 'en', sentenceJp: '猫です。' }).input, '猫です。');
});

test('each company and the own server remember their own voice and model', () => {
  const makers = sanitizeMakers({ voice: 'own', voiceService: 'eleven', translation: 'local', translationService: 'claude' });
  assert.equal(voicePickId(makers, 'th'), 'voice:eleven');
  assert.equal(modelPickId(makers), 'translation:local');
  // A voice of Microsoft speaks one language, and the Japanese one keeps the place it had before 1.3.0
  const azure = { ...makers, voiceService: 'azure' as const };
  assert.deepEqual([voicePickId(azure, 'ja'), voicePickId(azure, 'th')], ['voice:azure', 'voice:azure:th']);
});

test('every translator is asked for the reader’s language', () => {
  const word = buildTranslationPrompt({ kind: 'word', text: 'বিড়াল', source: 'bn', target: 'th', sentenceJp: 'ছোট্ট বিড়াল।' });
  assert.match(word.instruction, /Bangla-to-Thai/);
  assert.match(word.input, /Original sentence \(Bangla\): ছোট্ট বিড়াল।/);
  assert.match(translationSchema('bn', 'th').properties.translation.description, /Thai/);
  assert.deepEqual(parseTranslationReply('{"translation":"แมว","reading":"biral"}', 'word'), { translation: 'แมว', kanji: '', reading: 'biral' });
  // A blind reader of French comics gets a meaning in French, not a translation
  assert.match(buildTranslationPrompt({ kind: 'word', text: 'chapeau', source: 'fr', target: 'fr' }).instruction, /concise French dictionary/);
});

test('lines that were lost by the AI never end up under another line', () => {
  assert.equal(buildLinesPrompt(['ก', 'ข'], 'th', 'en').input, '["ก","ข"]');
  assert.deepEqual(parseLinesReply('{"translations":[" one ","two"]}', 2), ['one', 'two']);
  assert.throws(() => parseLinesReply('{"translations":["one"]}', 2));
  assert.throws(() => parseLinesReply('{"translations":["one",""]}', 2));
});

test('only models that write text are offered, the newest first, starting with a small one', () => {
  const ids = ['gpt-5-mini', 'gpt-5.4-mini', 'gpt-5.4', 'text-embedding-3-large', 'gpt-4o-mini-tts', 'gpt-image-2', 'whisper-1'];
  const models = textModels(ids.map((id) => ({ id, label: id }))).map((m) => m.id);
  assert.deepEqual(models, ['gpt-5.4-mini', 'gpt-5.4', 'gpt-5-mini']);
  assert.equal(models.find((id) => CHAT_SERVICES.openai.prefer.test(id)), 'gpt-5.4-mini');
});
