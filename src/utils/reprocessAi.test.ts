import assert from 'node:assert/strict';
import { test } from 'node:test';
import { needsReprocessReservation, resolveReprocessAi } from './reprocessAi';

test('AI reprocessing needs a reservation and is refused when credits are exhausted', () => {
  assert.equal(needsReprocessReservation('ai', true, true), true);
  assert.deepEqual(resolveReprocessAi('ai', true, true, false), { rejected: true, aiAvailable: false });
  assert.deepEqual(resolveReprocessAi('ai', true, true, true), { rejected: false, aiAvailable: true });
});

test('Smart reprocessing works locally without credits but never calls AI without a reservation', () => {
  assert.equal(needsReprocessReservation('smart', true, true), true);
  assert.deepEqual(resolveReprocessAi('smart', true, true, false), { rejected: false, aiAvailable: false });
  assert.deepEqual(resolveReprocessAi('smart', true, true, null), { rejected: false, aiAvailable: false });
  assert.deepEqual(resolveReprocessAi('smart', true, true, true), { rejected: false, aiAvailable: true });
});

test('local mode and disabled AI help never reserve or use AI', () => {
  assert.equal(needsReprocessReservation('local', true, true), false);
  assert.deepEqual(resolveReprocessAi('local', true, true, null), { rejected: false, aiAvailable: false });
  assert.equal(needsReprocessReservation('smart', false, true), false);
  assert.deepEqual(resolveReprocessAi('smart', false, true, null), { rejected: false, aiAvailable: false });
});
