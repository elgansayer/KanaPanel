import assert from 'node:assert/strict';
import test from 'node:test';
import { readIdenticalOcrPage } from './ocrPageReuse';

test('OCR shares exact copies but preserves independent results and retry slots', async () => {
  const reads = new Map<string, Promise<{ panels: string[] }>>();
  let paid = 0;
  let duplicates = 0;
  const read = (bytes: string, attempt = 0) => readIdenticalOcrPage(reads, Buffer.from(bytes), attempt, async () => {
    paid++;
    if (bytes === 'bad' && attempt === 0) throw new Error('retry');
    return { panels: [bytes] };
  }, () => { duplicates++; });
  const [first, copy, another] = await Promise.all([read('one'), read('one'), read('two')]);
  first.panels.push('edited');
  assert.deepEqual(copy.panels, ['one']);
  assert.deepEqual(another.panels, ['two']);
  await Promise.all([assert.rejects(read('bad')), assert.rejects(read('bad'))]);
  assert.deepEqual(await read('bad', 1), { panels: ['bad'] });
  assert.equal(paid, 4);
  assert.equal(duplicates, 1);
});
