import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { playSpeech, stopSpeech, type SpeechPlaybackRequest } from './speech';
import { findInstalledVoice } from './speechVoices';

test('a matching regional voice works when the inferred locale is unavailable', () => {
  const mexicanSpanish = { lang: 'es-MX', localService: true };
  const spanishNetwork = { lang: 'es-ES', localService: false };
  assert.equal(findInstalledVoice([spanishNetwork, mexicanSpanish], 'es'), mexicanSpanish);
});

test('voice hints and locale preferences only apply to installed voices', () => {
  const exact = { lang: 'en-US', name: 'Alice', localService: true };
  const regional = { lang: 'en-GB', name: 'Bob', localService: true };
  const network = { lang: 'en-US', name: 'Bob', localService: false };
  const voices = [network, regional, exact];
  assert.equal(findInstalledVoice(voices, 'en'), exact);
  assert.equal(findInstalledVoice(voices, 'en', (voice) => voice.name === 'Bob'), regional);
});

test('missing device voices never substitute network, another language or another script', () => {
  const voices = [{ lang: 'zh-TW', localService: false }, { lang: 'zh-CN', localService: true }];
  assert.equal(findInstalledVoice(voices, 'zh-Hant'), undefined);
  assert.equal(findInstalledVoice(voices, 'th'), undefined);
  assert.equal(findInstalledVoice(voices, 'und'), undefined);
  assert.equal(findInstalledVoice([], 'ar'), undefined);
});

class BrowserSpeech extends EventTarget {
  voices: SpeechSynthesisVoice[] = [];
  spoken: SpeechSynthesisUtterance[] = [];
  getVoices() { return this.voices; }
  cancel() {}
  speak(utterance: SpeechSynthesisUtterance) { this.spoken.push(utterance); }
}

const localVoice: SpeechSynthesisVoice = {
  lang: 'en-GB', localService: true, name: 'Device voice', voiceURI: 'device', default: false,
};

function browserSpeech(t: TestContext) {
  const speech = new BrowserSpeech();
  const oldWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const oldUtterance = Object.getOwnPropertyDescriptor(globalThis, 'SpeechSynthesisUtterance');
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: { speechSynthesis: speech, localStorage: { getItem: () => '{"voice":"device"}' } },
  });
  Object.defineProperty(globalThis, 'SpeechSynthesisUtterance', {
    configurable: true,
    value: class { constructor(readonly text: string) {} },
  });
  t.after(() => {
    stopSpeech();
    for (const [key, descriptor] of [['window', oldWindow], ['SpeechSynthesisUtterance', oldUtterance]] as const) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
  });
  return speech;
}

function request(text: string): SpeechPlaybackRequest {
  return { id: text, kind: 'sentence', text, language: 'en', voice: 'Kore', rate: 1 };
}

test('the first Play waits for the browser voice list and speaks with an installed voice', async (t) => {
  const speech = browserSpeech(t);
  const remove = t.mock.method(speech, 'removeEventListener');
  const error = t.mock.fn();
  const pending = playSpeech({ ...request('First Play'), onError: error });
  speech.dispatchEvent(new Event('voiceschanged'));
  assert.equal(speech.spoken.length, 0);
  speech.voices = [{ ...localVoice, localService: false, lang: 'en-US' }, localVoice];
  speech.dispatchEvent(new Event('voiceschanged'));
  await pending;
  assert.equal(speech.spoken.length, 1);
  assert.equal(speech.spoken[0].voice, localVoice);
  assert.equal(speech.spoken[0].text, 'First Play');
  assert.equal(remove.mock.callCount(), 1);
  assert.equal(error.mock.callCount(), 0);
});

test('stopping or replacing Play clears the pending browser voice request', async (t) => {
  const speech = browserSpeech(t);
  const remove = t.mock.method(speech, 'removeEventListener');
  const errors: string[] = [];
  const ended: string[] = [];
  const issue = (text: string) => playSpeech({
    ...request(text), onError: (error) => errors.push(error), onEnd: () => ended.push(text),
  });
  const stopped = issue('Stopped');
  stopSpeech();
  await stopped;
  const replaced = issue('Replaced');
  const latest = issue('Latest');
  speech.voices = [localVoice];
  speech.dispatchEvent(new Event('voiceschanged'));
  await Promise.all([replaced, latest]);
  assert.deepEqual(speech.spoken.map((utterance) => utterance.text), ['Latest']);
  assert.deepEqual(errors, []);
  assert.deepEqual(ended, []);
  assert.equal(remove.mock.callCount(), 3);
});

test('a missing catalog times out without trying a network voice', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const speech = browserSpeech(t);
  const remove = t.mock.method(speech, 'removeEventListener');
  const error = t.mock.fn();
  const end = t.mock.fn();
  const pending = playSpeech({ ...request('No voice'), onError: error, onEnd: end });
  assert.equal(error.mock.callCount(), 0);
  t.mock.timers.tick(1000);
  await pending;
  speech.voices = [{ ...localVoice, localService: false }];
  speech.dispatchEvent(new Event('voiceschanged'));
  await playSpeech({ ...request('Network only'), onError: error, onEnd: end });
  assert.deepEqual(speech.spoken, []);
  assert.equal(error.mock.callCount(), 2);
  assert.equal(end.mock.callCount(), 2);
  assert.equal(remove.mock.callCount(), 1);
});
