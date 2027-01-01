import assert from 'node:assert/strict';
import test from 'node:test';
import type { ChapterData, PanelData } from '../types/reader';
import { replacementImages, withReplacementImages } from './comicReplacement';

const page = (image_url: string, page_number: number): PanelData => ({
  panel_id: `stable-${page_number}`, page_number, image_url, dialogues: [],
});
const chapter = (panels: PanelData[]): ChapterData => ({
  chapter_id: 'chapter_0002', chapter_number: 2, title: 'Chapter 2', panels,
});

test('compatible replacement keeps chapter and panel identities and existing text', () => {
  const previous = chapter([{ ...page('old-1', 1), alt: 'Reader note' }, page('old-2', 2)]);
  const incoming = chapter([page('new-1', 1), page('new-2', 2)]);
  const mapping = replacementImages(previous, incoming);
  assert.deepEqual([...mapping!], [['old-1', 'new-1'], ['old-2', 'new-2']]);
  const result = withReplacementImages(previous, mapping!);
  assert.equal(result.chapter_id, previous.chapter_id);
  assert.deepEqual(result.panels.map(({ panel_id, alt, image_url }) => [panel_id, alt, image_url]), [
    ['stable-1', 'Reader note', 'new-1'], ['stable-2', undefined, 'new-2'],
  ]);
});

test('rejects missing pages, repeated source images, crop geometry and page reordering', () => {
  const previous = chapter([page('old-1', 1), page('old-2', 2)]);
  for (const panels of [
    [page('new-1', 1)],
    [page('new-1', 1), page('new-1', 2)],
    [page('new-1', 2), page('new-2', 1)],
    [{ ...page('new-1', 1), panel_bbox: [100, 0, 900, 1000] as PanelData['panel_bbox'] }, page('new-2', 2)],
  ]) {
    assert.equal(replacementImages(previous, chapter(panels)), undefined);
  }
});
