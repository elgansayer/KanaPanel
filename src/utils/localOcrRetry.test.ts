import assert from 'node:assert/strict';
import test from 'node:test';
import { uncertainLocalBoxes } from './localOcrRetry';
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
