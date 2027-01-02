import assert from 'node:assert/strict';
import { test } from 'node:test';
import { keepUnreplacedPanels } from './reprocessPanels';

test('whole-page reprocessing removes replaced panels across overlapping groups and ignores out-of-range indexes', () => {
  const panels = Array.from({ length: 8 }, (_, index) => ({ id: index }));
  const kept = keepUnreplacedPanels(panels, [
    { replaces: [0, 1, 99] },
    { replaces: [1, 4] },
    { replaces: [-1, 7] },
  ]);
  assert.deepEqual(kept.map((panel) => panel.id), [2, 3, 5, 6]);
  assert.equal(kept[0], panels[2], 'untouched panel objects are preserved');
});

test('whole-page reprocessing keeps every panel when no groups replace anything', () => {
  const panels = [{ id: 'a' }, { id: 'b' }];
  assert.deepEqual(keepUnreplacedPanels(panels, []), panels);
  assert.deepEqual(keepUnreplacedPanels(panels, [{ replaces: [] }]), panels);
  assert.deepEqual(keepUnreplacedPanels([], [{ replaces: [0, 1] }]), []);
});
