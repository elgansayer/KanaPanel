import assert from 'node:assert/strict';
import test from 'node:test';
import { mergeAiFallbackPage, uncertainLocalBoxes } from './localOcrRetry';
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
