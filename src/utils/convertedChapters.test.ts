import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { readConvertedChapter, slugForEpisode } from './convertedChapters.ts';
import { seriesSlugForEpisodeUrl } from './gigaviewer.ts';

const episode = (n: number) => new URL(`https://shonenjumpplus.com/episode/${n}`);
const slug = seriesSlugForEpisodeUrl(episode(1));

function folder(t: { after: (fn: () => void) => void }) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'kanapanel-chapters-'));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const save = (file: string, json: unknown) => {
    fs.mkdirSync(path.dirname(path.join(base, file)), { recursive: true });
    fs.writeFileSync(path.join(base, file), JSON.stringify(json));
  };
  return { base, save };
}

test('an episode is stored in a series only where the list of this server has it', (t) => {
  const { base, save } = folder(t);
  const chapters = [1, 2].map((n) => ({ chapter_id: `chapter_000${n}`, source_uri: episode(n).toString() }));
  assert.equal(slugForEpisode(base, slug, 'chapter_0001', episode(1)), slug, 'the first one needs no list');
  assert.notEqual(slugForEpisode(base, slug, 'chapter_0002', episode(2)), slug);
  save(`${slug}/manifest.json`, { source_url: episode(1).toString(), chapters });
  assert.equal(slugForEpisode(base, slug, 'chapter_0002', episode(2)), slug);
  assert.equal(slugForEpisode(base, slug, 'chapter_0002', episode(3)), seriesSlugForEpisodeUrl(episode(3)));
  assert.equal(slugForEpisode(base, slug, 'chapter_0001', episode(2)), seriesSlugForEpisodeUrl(episode(2)));
  save(`${slug}/manifest.json`, { source_url: episode(9).toString(), chapters });
  assert.notEqual(slugForEpisode(base, slug, 'chapter_0002', episode(2)), slug, 'a list of another comic does not count');
});

test('a saved chapter is opened only for its own episode', (t) => {
  const { base, save } = folder(t);
  save('older-name/chapter_0001/data.json', { source_uri: `${episode(1)}/`, title: 'one' });
  const read = (url: URL) => readConvertedChapter([base], [slug, 'older-name'], 'chapter_0001', url)?.title;
  assert.equal(read(episode(1)), 'one', 'comics saved under an older name still open');
  assert.equal(read(new URL(`${episode(1)}?from=x`)), 'one');
  assert.equal(read(episode(2)), undefined);
});
