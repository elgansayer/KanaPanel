import assert from 'node:assert/strict';
import test from 'node:test';
import type { ChapterData } from '../types/reader';
import { lineWords } from './comicLine';
import { clearProfileStorage } from './profileStorage';
import { editDialogueWordBoundaries } from './readerEdits';
import { restoreLocalWordBoundaryCorrections, saveLocalWordBoundaryCorrection, WORD_BOUNDARY_STORAGE_KEY } from './wordBoundaryStorage';

const original: ChapterData = {
  chapter_id: 'c1', chapter_number: 1, title: 'Chapter 1',
  panels: [{ panel_id: 'p1', image_url: '/p1.webp', dialogues: [{ speaker_id: 'P', lang: 'en', original_jp: 'New York.', spaced_kana: 'New York.' }] }],
};
const words = (chapter: ChapterData) => lineWords(chapter.panels[0].dialogues[0]).filter((word) => !word.isPunctuation).map(({ surface }) => surface);

function memoryStorage() {
  const entries = new Map<string, string>();
  return {
    getItem: (key: string) => entries.get(key) ?? null,
    setItem: (key: string, value: string) => { entries.set(key, value); },
    removeItem: (key: string) => { entries.delete(key); },
  };
}

test('local boundaries survive cache eviction and stay scoped to the reader and comic', () => {
  const storage = memoryStorage();
  const corrected = editDialogueWordBoundaries(original, 0, 0, [], 2000);
  saveLocalWordBoundaryCorrection(storage, 'reader-a', 'comic-1', corrected, 'p1', 0);
  assert.deepEqual(words(restoreLocalWordBoundaryCorrections(storage, 'reader-a', 'comic-1', original)), ['New York']);
  assert.equal(restoreLocalWordBoundaryCorrections(storage, 'reader-b', 'comic-1', original), original);
  assert.equal(restoreLocalWordBoundaryCorrections(storage, 'reader-a', 'comic-2', original), original);
  clearProfileStorage(storage, 'reader-a', [WORD_BOUNDARY_STORAGE_KEY]);
  assert.equal(restoreLocalWordBoundaryCorrections(storage, 'reader-a', 'comic-1', original), original);
});

test('newer account corrections win and a local reset survives seeing an old cached correction', () => {
  const storage = memoryStorage();
  const joined = editDialogueWordBoundaries(original, 0, 0, [], 2000);
  saveLocalWordBoundaryCorrection(storage, 'reader-a', 'comic-1', joined, 'p1', 0);
  const newer = { ...original, updated_at: 3000 };
  assert.equal(restoreLocalWordBoundaryCorrections(storage, 'reader-a', 'comic-1', newer), newer);
  assert.deepEqual(words(restoreLocalWordBoundaryCorrections(storage, 'reader-a', 'comic-1', newer, true)), ['New York']);
  const reset = editDialogueWordBoundaries(joined, 0, 0, undefined, 4000);
  saveLocalWordBoundaryCorrection(storage, 'reader-a', 'comic-1', reset, 'p1', 0);
  assert.deepEqual(words(restoreLocalWordBoundaryCorrections(storage, 'reader-a', 'comic-1', joined)), ['New', 'York']);
});
