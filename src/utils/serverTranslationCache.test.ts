import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { SavedTranslations } from './serverTranslationCache.ts';

test('translations are there again after a restart, the newest ones when there are too many', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kanapanel-translations-'));
  try {
    const file = path.join(dir, 'new-folder', 'lines.json');
    const store = new SavedTranslations(file, 2, 300);
    store.load();
    for (const key of ['a', 'b', 'c']) store.set(key, { translation: `${key} `.repeat(120).trim(), kanji: '' });
    assert.equal(store.get('a'), undefined);
    for (let i = 0; !fs.existsSync(file) && i < 50; i += 1) await new Promise((resolve) => setTimeout(resolve, 50));
    const again = new SavedTranslations(file, 2, 300);
    again.load();
    assert.equal(again.get('c')?.translation.length, 239);
    assert.equal(again.get('a'), undefined);
    fs.writeFileSync(file, '{"broken');
    const damaged = new SavedTranslations(file, 2, 300);
    damaged.load();
    assert.equal(damaged.get('c'), undefined);
  } finally {
    fs.rmSync(dir, { recursive: true });
  }
});
