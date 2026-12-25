import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  buildTtsCacheKey,
  prepareJapaneseSpeechText,
  MAX_SPEECH_RATE,
  MIN_SPEECH_RATE,
  sanitizeSpeechRate,
  sanitizeVoiceId,
  VOICE_OPTIONS,
} from './japaneseAudio.ts';

test('prepareJapaneseSpeechText collapses wakachigaki spaces for natural Japanese speech while preferring kanji', () => {
  assert.equal(
    prepareJapaneseSpeechText('にんげん ども よ ！', '人間どもよ！'),
    '人間どもよ！'
  );
  assert.equal(
    prepareJapaneseSpeechText('おれ は ちきゅう の いし から うまれた もの だ ！'),
    'おれはちきゅうのいしからうまれたものだ！'
  );
  assert.equal(prepareJapaneseSpeechText('   '), '');
});

test('sanitizeVoiceId and sanitizeSpeechRate guard bounds and invalid values', () => {
  assert.equal(VOICE_OPTIONS.length, 5);
  assert.equal(sanitizeVoiceId('Puck'), 'Puck');
  assert.equal(sanitizeVoiceId('InvalidVoice'), 'Kore');
  assert.equal(sanitizeSpeechRate(0.75), 0.75);
  assert.equal(sanitizeSpeechRate(3.5), MAX_SPEECH_RATE);
  assert.equal(sanitizeSpeechRate(0.1), MIN_SPEECH_RATE);
  assert.equal(sanitizeSpeechRate('fast'), 1.0);
});

test('the voice speed limits are the ones firestore.rules accepts', () => {
  const rules = readFileSync(new URL('../../firestore.rules', import.meta.url), 'utf8');
  assert.ok(rules.includes(`s.ttsRate >= ${MIN_SPEECH_RATE} && s.ttsRate <= ${MAX_SPEECH_RATE}`));
});

test('buildTtsCacheKey differentiates voice, kind, and text cleanly', () => {
  const k1 = buildTtsCacheKey('Kore', 'word', '人間');
  const k2 = buildTtsCacheKey('Puck', 'word', '人間');
  const k3 = buildTtsCacheKey('Kore', 'sentence', '人間');
  assert.notEqual(k1, k2);
  assert.notEqual(k1, k3);
});
