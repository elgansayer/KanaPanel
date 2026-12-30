import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { publishedGallery } from './publishedGallery';
import { onlineGallery, comicName } from './gallery';
import { pictureText, setMessages } from '../i18n/messages';

test('only complete published stories appear, newest first, with localized descriptions', async (t) => {
  const cache = path.join(os.homedir(), '.cache');
  await fs.mkdir(cache, { recursive: true });
  const root = await fs.mkdtemp(path.join(cache, 'test-gallery-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  t.after(() => { onlineGallery([], 'en'); setMessages('en', {}); });
  assert.deepEqual(await publishedGallery(path.join(root, 'missing'), 'th'), []);
  for (const [published, id] of ['first', 'second', 'broken', '.stage', 'rainy-day-cat'].entries()) {
    await fs.mkdir(path.join(root, id));
    const slug = id === 'broken' ? 'wrong' : `free-${id}-en`;
    await fs.writeFile(path.join(root, id, 'story.json'), JSON.stringify({
      published, editions: [{ slug, language: 'en', title: id, english: id }],
      translations: { th: { second: 'สอง', Cat: 'แมว' }, ar: { Cat: 'قطة' } },
    }));
  }
  const stories = await publishedGallery(root, 'th');
  assert.deepEqual(stories.map(s => s.id), ['rainy-day-cat', 'second', 'first']);
  assert.deepEqual(stories[0].texts, { second: 'สอง', Cat: 'แมว' });
  setMessages('th', {});
  const comics = onlineGallery(stories, 'th');
  assert.equal(comics.length, 2, 'a bundled edition wins');
  assert.equal(comics[0].manifest_url, '/data/gallery/second/free-second-en/manifest.json');
  assert.equal(comicName('second'), 'สอง');
  assert.equal(pictureText('Cat'), 'แมว');
  setMessages('ar', {});
  assert.equal(pictureText('Cat'), 'Cat');
  onlineGallery(await publishedGallery(root, 'ar'), 'ar');
  assert.equal(pictureText('Cat'), 'قطة');
  assert.deepEqual((await publishedGallery(root, 'en'))[0].texts, {});
});
