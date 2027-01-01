import assert from 'node:assert/strict';
import test from 'node:test';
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
