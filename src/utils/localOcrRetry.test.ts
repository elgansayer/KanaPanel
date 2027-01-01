import assert from 'node:assert/strict';
import test from 'node:test';
import { applyContextualCorrections, contextualLocalCorrections, mergeAiFallbackPage, uncertainLocalBoxes } from './localOcrRetry';
import type { LocalOcrPage } from './browserLocalOcr';

test('local retry selects only low-confidence boxes with usable geometry and caps work per page', () => {
  const page: LocalOcrPage = {
    text: '',
    boxes: [
      { text: 'uncertain', x: 0.1, y: 0.1, width: 0.2, height: 0.1, confidence: 30 },
      { text: 'clear', x: 0.2, y: 0.2, width: 0.2, height: 0.1, confidence: 90 },
      { text: 'no geometry', x: 0.2, y: 0.2, width: 0, height: 0.1, confidence: 20 },
      ...Array.from({ length: 10 }, (_, i) => ({ text: String(i), x: 0.1, y: 0.3, width: 0.1, height: 0.1, confidence: 40 })),
    ],
  };
  const selected = uncertainLocalBoxes(page);
  assert.equal(selected.length, 8);
  assert.equal(selected[0].text, 'uncertain');
  assert.equal(selected.some((box) => box.text === 'clear' || box.text === 'no geometry'), false);
});

test('AI fallback keeps confident local text and adds non-overlapping missing lines', () => {
  const local: LocalOcrPage = {
    text: 'clear\nuncertain',
    boxes: [
      { text: 'clear', x: 0.1, y: 0.1, width: 0.2, height: 0.1, confidence: 92 },
      { text: 'uncertain', x: 0.5, y: 0.5, width: 0.2, height: 0.1, confidence: 32 },
    ],
  };
  const merged = mergeAiFallbackPage(local, [
    { text: 'clear', x: 0.1, y: 0.1, width: 0.2, height: 0.1 },
    { text: 'new line', x: 0.7, y: 0.7, width: 0.2, height: 0.1 },
  ]);
  assert.deepEqual(merged.boxes.map((box) => box.text), ['clear', 'new line']);
  assert.equal(merged.text, 'clear\nnew line');
});

test('text-only contextual correction needs two clear neighbors and replaces only the target line', () => {
  const local: LocalOcrPage[] = [{
    text: 'clear one\nunclear\nclear two\nlonely unclear',
    boxes: [
      { text: 'clear one', x: 0, y: 0, width: 0.2, height: 0.1, confidence: 90 },
      { text: 'unclear', x: 0, y: 0.2, width: 0.2, height: 0.1, confidence: 20 },
      { text: 'clear two', x: 0, y: 0.4, width: 0.2, height: 0.1, confidence: 90 },
      { text: 'lonely unclear', x: 0, y: 0.6, width: 0.2, height: 0.1, confidence: 10 },
    ],
  }];
  const candidates = contextualLocalCorrections(local);
  assert.deepEqual(candidates.map(({ boxIndex, before, after }) => ({ boxIndex, before, after })), [
    { boxIndex: 1, before: ['clear one'], after: ['clear two'] },
    { boxIndex: 3, before: ['clear one', 'clear two'], after: [] },
  ]);
  const corrected = applyContextualCorrections(local, [{ pageNumber: 1, boxIndex: 1, text: 'clear' }]);
  assert.deepEqual(corrected[0].boxes.map((box) => box.text), ['clear one', 'clear', 'clear two', 'lonely unclear']);
  assert.equal(corrected[0].boxes[1].confidence, 65);
  assert.equal(corrected[0].boxes[0].confidence, 90);
  assert.equal(corrected[0].text, 'clear one\nclear\nclear two\nlonely unclear');
});
