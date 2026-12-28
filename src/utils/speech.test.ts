import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  playSpeech,
  prepareSpeechText,
  MAX_SPEECH_RATE,
  MIN_SPEECH_RATE,
  sanitizeSpeechRate,
  sanitizeVoiceId,
  VOICE_OPTIONS,
} from './speech.ts';
import { auth } from '../firebase.ts';
import { geminiSpeechRequest } from './geminiSpeech.ts';

test('prepareSpeechText collapses wakachigaki spaces for natural Japanese speech while preferring kanji', () => {
  assert.equal(
    prepareSpeechText('にんげん ども よ ！', '人間どもよ！'),
    '人間どもよ！'
  );
  assert.equal(
    prepareSpeechText('おれ は ちきゅう の いし から うまれた もの だ ！'),
    'おれはちきゅうのいしからうまれたものだ！'
  );
  assert.equal(prepareSpeechText('   '), '');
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

test('the voice speaks the language of the line', () => {
  const thai = geminiSpeechRequest('อ๊ะ ฝนตก', 'Kore', 'sentence', 'th');
  assert.deepEqual(thai.generation_config.speech_config, [{ language: 'th-TH', voice: 'Kore' }]);
  assert.match(thai.input[0].annotations[0].style, /native Thai comic/);
  // The quick voice says some Thai words wrong
  assert.equal(thai.model, 'gemini-3.8-flash-tts');
  assert.equal(geminiSpeechRequest('ねこ', 'Kore', 'word', 'ja').model, 'gemini-3.8-flash-lite-tts');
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
    playSpeech({ id: text, text, voice: 'Kore', rate: 1, kind: 'word', language: 'ja', onStart: () => started.push(text) });

  const first = play('いち');
  const second = play('に');
  await second;
  giveToken('a');
  await first;
  assert.deepEqual([played, started], [['に'], ['に']]);
});
