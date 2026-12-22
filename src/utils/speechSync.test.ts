import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeWordSyncTimings,
  countTokenMorae,
  detectWavSpeechBounds,
  findActiveTokenIndex,
  mapCharIndexToTokenIndex,
  type SyncTokenInput,
} from './speechSync.ts';

function buildSyntheticWav(
  sampleRate: number,
  segments: Array<{ durationSec: number; amplitude: number }>
): ArrayBuffer {
  const totalSamples = segments.reduce((sum, s) => sum + Math.round(s.durationSec * sampleRate), 0);
  const dataBytes = totalSamples * 2;
  const buf = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buf);

  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i += 1) view.setUint8(offset + i, s.charCodeAt(i));
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataBytes, true);

  let sampleIdx = 0;
  for (const seg of segments) {
    const count = Math.round(seg.durationSec * sampleRate);
    for (let i = 0; i < count; i += 1) {
      const val =
        seg.amplitude > 0
          ? Math.round(Math.sin((2 * Math.PI * 440 * i) / sampleRate) * seg.amplitude * 32767)
          : 0;
      view.setInt16(44 + sampleIdx * 2, val, true);
      sampleIdx += 1;
    }
  }
  return buf;
}

test('countTokenMorae accurately weights digraphs, small tsu, elongation, and punctuation', () => {
  // きゃ is 1 mora, not 2; ちきゅう = ち(1) + きゅ(1) + う(1) = 3 morae
  assert.equal(countTokenMorae('ちきゅう', false), 3);
  // ヒーロー = ヒ(1) + ー(0.9) + ロ(1) + ー(0.9) = 3.8 morae
  assert.ok(Math.abs(countTokenMorae('ヒーロー', false) - 3.8) < 0.01);
  // Strong stop punctuation has larger pause weight than a comma
  assert.ok(countTokenMorae('！', true) > countTokenMorae('、', true));
});

test('detectWavSpeechBounds trims leading/trailing silence and detects internal clause pauses', () => {
  // 0.30s silence -> 0.50s speech -> 0.25s pause -> 0.60s speech -> 0.35s trailing silence = 2.00s
  const wav = buildSyntheticWav(16000, [
    { durationSec: 0.3, amplitude: 0 },
    { durationSec: 0.5, amplitude: 0.5 },
    { durationSec: 0.25, amplitude: 0 },
    { durationSec: 0.6, amplitude: 0.5 },
    { durationSec: 0.35, amplitude: 0 },
  ]);

  const bounds = detectWavSpeechBounds(wav);
  assert.ok(bounds);
  assert.ok(Math.abs(bounds.durationSec - 2.0) < 0.01);
  assert.ok(bounds.speechStartSec >= 0.25 && bounds.speechStartSec <= 0.32);
  assert.ok(bounds.speechEndSec >= 1.63 && bounds.speechEndSec <= 1.72);
  assert.equal(bounds.internalPauses.length, 1);
  assert.ok(bounds.internalPauses[0].startSec >= 0.78 && bounds.internalPauses[0].startSec <= 0.84);
  assert.ok(bounds.internalPauses[0].endSec >= 1.02 && bounds.internalPauses[0].endSec <= 1.08);
});

test('computeWordSyncTimings anchors multi-clause Japanese sentences directly to WAV silence pauses', () => {
  const wav = buildSyntheticWav(16000, [
    { durationSec: 0.25, amplitude: 0 },
    { durationSec: 0.55, amplitude: 0.5 },
    { durationSec: 0.25, amplitude: 0 },
    { durationSec: 0.65, amplitude: 0.5 },
    { durationSec: 0.3, amplitude: 0 },
  ]);
  const bounds = detectWavSpeechBounds(wav);
  assert.ok(bounds);

  const tokens: SyncTokenInput[] = [
    { text: 'おとうと', isPunctuation: false },
    { text: 'よ', isPunctuation: false },
    { text: '！', isPunctuation: true },
    { text: 'これ', isPunctuation: false },
    { text: 'を', isPunctuation: false },
    { text: 'のめば', isPunctuation: false },
  ];

  const timings = computeWordSyncTimings(tokens, 2.0, bounds);
  assert.equal(timings.length, 6);

  // Before speech starts -> -1
  assert.equal(findActiveTokenIndex(timings, 0.05), -1);
  // During first word
  assert.equal(findActiveTokenIndex(timings, 0.32), 0);
  // During internal pause at 0.92s -> holds previous word (よ, idx 1) without flickering to -1
  assert.equal(findActiveTokenIndex(timings, 0.92), 1);
  // Right after internal pause -> jumps cleanly to clause 2 word 1 (これ, idx 3)
  assert.equal(findActiveTokenIndex(timings, 1.1), 3);
  // Near end of clause 2 -> final word (のめば, idx 5)
  assert.equal(findActiveTokenIndex(timings, 1.55), 5);
});

test('mapCharIndexToTokenIndex maps browser SpeechSynthesis boundary offsets cleanly', () => {
  const tokens: SyncTokenInput[] = [
    { text: 'また', isPunctuation: false },
    { text: 'ワンパン', isPunctuation: false },
    { text: 'で', isPunctuation: false },
    { text: 'おわっちまった', isPunctuation: false },
    { text: '！', isPunctuation: true },
  ];
  assert.equal(mapCharIndexToTokenIndex(tokens, 0), 0); // また (0..1)
  assert.equal(mapCharIndexToTokenIndex(tokens, 2), 1); // ワンパン (2..5)
  assert.equal(mapCharIndexToTokenIndex(tokens, 6), 2); // で (6)
  assert.equal(mapCharIndexToTokenIndex(tokens, 7), 3); // おわっちまった (7..13)
  assert.equal(mapCharIndexToTokenIndex(tokens, 14), 3); // ！ holds last spoken word
});
