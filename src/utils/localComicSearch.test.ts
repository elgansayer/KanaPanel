import assert from 'node:assert/strict';
import test from 'node:test';
import type { DialogueEntry } from '../types/reader';
import { matchingLocalLineText } from './localComicSearch';

const line = (over: Partial<DialogueEntry> = {}): DialogueEntry => ({
  speaker_id: 'A', spaced_kana: 'ねこ です', original_jp: '猫です', ...over,
});

test('search matches the original, a reader correction, a saved conflict, and translated text', () => {
  assert.equal(matchingLocalLineText(line(), '猫'), '猫です');
  assert.equal(matchingLocalLineText(line({ original_jp: 'ねこです', ocr_original_jp: '猫です' }), '猫'), '猫です');
  assert.equal(matchingLocalLineText(line({ original_jp: 'ねこです', conflict_original_jp: '猫です' }), '猫'), '猫です');
  assert.equal(matchingLocalLineText(line({ translations: { th: 'แมว' } }), 'แมว'), 'แมว');
});

test('search normalizes case and Unicode compatibility forms and ignores blank queries', () => {
  assert.equal(matchingLocalLineText(line({ lang: 'en', original_jp: 'ＦＯＯ bar' }), 'foo'), 'ＦＯＯ bar');
  assert.equal(matchingLocalLineText(line(), '  '), undefined);
});
