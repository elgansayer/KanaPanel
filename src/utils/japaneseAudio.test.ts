import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  buildTtsCacheKey,
  playJapaneseSpeech,
  prepareJapaneseSpeechText,
  MAX_SPEECH_RATE,
  MIN_SPEECH_RATE,
  sanitizeSpeechRate,
  sanitizeVoiceId,
  VOICE_OPTIONS,
} from './japaneseAudio.ts';
import { auth } from '../firebase.ts';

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

test('of two quick taps, only the last one is heard', async (t) => {
  const played: string[] = [];
  class FakeAudio {
    onended: (() => void) | null = null;
    async play() {
      setImmediate(() => this.onended?.());
    }
    pause() {}
  }
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    played.push((JSON.parse(String(init.body)) as { text: string }).text);
    return new Response(new Uint8Array([1]), { headers: { 'content-type': 'audio/wav' } });
  });
  Object.assign(globalThis, { Audio: FakeAudio });
  Object.defineProperty(navigator, 'onLine', { configurable: true, value: true });
  // The first tap waits for a new token; the second one gets it at once
  let giveToken = (_token: string) => {};
  const tokens = [new Promise<string>((resolve) => (giveToken = resolve)), Promise.resolve('b')];
  Object.defineProperty(auth, 'currentUser', { configurable: true, value: { getIdToken: () => tokens.shift() } });
  const started: string[] = [];
  const play = (text: string) =>
    playJapaneseSpeech({ id: text, text, voice: 'Kore', rate: 1, kind: 'word', onStart: () => started.push(text) });

  const first = play('いち');
  const second = play('に');
  await second;
  giveToken('a');
  await first;
  assert.deepEqual([played, started], [['に'], ['に']]);
});
