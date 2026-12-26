import assert from 'node:assert/strict';
import { test } from 'node:test';
import { WorkSlots } from './workSlots.ts';

test('two users work at once, and the next one waits for a free place', async () => {
  const slots = new WorkSlots(2, 5000);
  const first = await slots.take('a');
  assert.ok(first && (await slots.take('b')));
  let started = false;
  const third = slots.take('c').then((release) => {
    started = true;
    return release;
  });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(started, false);
  first();
  assert.ok(await third);
});

test('one user cannot take every place, and nobody waits for ever', async () => {
  const slots = new WorkSlots(2, 20, 1);
  const release = await slots.take('a');
  const again = slots.take('a');
  assert.equal(await slots.take('b'), null, 'the queue is full');
  assert.equal(await again, null, 'the wait is over');
  assert.ok(await slots.take('b'));
  release?.();
  assert.ok(await slots.take('a'));
});
