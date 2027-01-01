import test from 'node:test';
import assert from 'node:assert/strict';
import { ProgressQueue } from './progressQueue.ts';

const tick = () => new Promise<void>((resolve) => setImmediate(resolve));

test('writes for one title serialize, preserve other titles and skip superseded positions', async () => {
  const queue = new ProgressQueue();
  const seen: number[] = [];
  let finish!: () => void;
  queue.enqueue('aa', async () => {
    await new Promise<void>(resolve => { finish = resolve; });
    seen.push(1);
    return 'saved';
  }, true);
  for (const n of [2, 3]) queue.enqueue('aa', async () => { seen.push(n); return 'saved'; }, true);
  queue.enqueue('bb', async () => { seen.push(4); return 'saved'; }, false);
  queue.flush();
  assert.deepEqual(seen, [4]);
  finish();
  await tick();
  assert.deepEqual(seen, [4, 1, 3]);
});

test('reconnect retries a failed save and profile changes discard pending work', async () => {
  const queue = new ProgressQueue();
  let calls = 0;
  queue.enqueue('aa', async () => ++calls === 1 ? 'retry' : 'saved', true);
  await tick();
  queue.flush();
  await tick();
  assert.equal(calls, 2);
  queue.enqueue('aa', async () => { calls++; return 'saved'; }, false);
  queue.reset();
  queue.flush();
  assert.equal(calls, 2);
});
