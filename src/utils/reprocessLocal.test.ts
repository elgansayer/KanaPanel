import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MAX_PANELS_PER_CHAPTER } from './uploadLimits';
import { parseLocalReprocessChapters } from './reprocessLocal';

const panels = [{ panel_id: 'p1', image_url: '/page.webp', dialogues: [] }];

test('local reprocess rejects the whole request on duplicate chapters before writing', () => {
  const result = parseLocalReprocessChapters([
    { chapter_id: 'chapter_0001', panels },
    { chapter_id: ' chapter_0001 ', panels },
  ], new Set(['chapter_0001']));
  assert.equal(result.ok, false);
  assert.equal(result.ok === false && result.error, 'Fix the missing or duplicate pages before adding this comic.');
});

test('local reprocess rejects empty, non-object and oversized panel lists', () => {
  assert.deepEqual(parseLocalReprocessChapters([{ chapter_id: 'chapter_0001', panels: [] }], new Set(['chapter_0001'])),
    { ok: false, error: 'Provide the panels to split.' });
  assert.deepEqual(parseLocalReprocessChapters([{ chapter_id: 'chapter_0001', panels: ['bad'] }], new Set(['chapter_0001'])),
    { ok: false, error: 'Every panel must be an object.' });
  const huge = Array.from({ length: MAX_PANELS_PER_CHAPTER + 1 }, (_, i) => ({ panel_id: String(i) }));
  const result = parseLocalReprocessChapters([{ chapter_id: 'chapter_0001', panels: huge }], new Set(['chapter_0001']));
  assert.equal(result.ok, false);
  assert.match(result.ok === false ? result.error : '', /at most 2000 panels/);
});

test('local reprocess ignores unknown or malformed chapter entries and keeps valid order', () => {
  const result = parseLocalReprocessChapters([
    null,
    { chapter_id: 'missing' },
    { chapter_id: 'chapter_0002', panels, panel_split_mode: 'gutter' },
    { chapter_id: 'chapter_0001', panels: [panels[0]] },
    { chapter_id: 42, panels },
  ], new Set(['chapter_0001', 'chapter_0002']));
  assert.ok(result.ok);
  if (!result.ok) return;
  assert.deepEqual(result.chapters.map((chapter) => chapter.chapter_id), ['chapter_0002', 'chapter_0001']);
  assert.equal(result.chapters[0].panel_split_mode, 'gutter');
  assert.equal(result.chapters[1].panel_split_mode, undefined);
});

test('local reprocess rejects requests with no known chapters or a non-array body', () => {
  assert.deepEqual(parseLocalReprocessChapters(undefined, new Set(['chapter_0001'])),
    { ok: false, error: 'No chapters yet.' });
  assert.deepEqual(parseLocalReprocessChapters([{ chapter_id: 'other', panels }], new Set(['chapter_0001'])),
    { ok: false, error: 'The page images could not be loaded. Please try again.' });
});
