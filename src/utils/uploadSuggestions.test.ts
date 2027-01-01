import assert from 'node:assert/strict';
import test from 'node:test';
import { chapterVolume, groupUploadPages, hasPossibleDuplicateFiles, placeUploadedChapter, suggestComicGrouping, suggestComicMetadata } from './uploadSuggestions';
import { mergeChaptersLists } from './ordering';

test('suggestComicMetadata cleans file paths and extensions into a title', () => {
  assert.deepEqual(suggestComicMetadata('downloads/My_Manga.02.cbz'), { title: 'My Manga 02', author: '' });
});

test('suggestComicMetadata suggests bracketed credits as editable author metadata', () => {
  assert.deepEqual(suggestComicMetadata('[Akira Toriyama] Dragon Ball 01.pdf'), { title: 'Dragon Ball 01', author: 'Akira Toriyama' });
});

test('suggestComicMetadata does not invent metadata for an empty name', () => {
  assert.deepEqual(suggestComicMetadata(''), { title: '', author: '' });
});

test('filename grouping recognises explicit markers and local digits without guessing bare numbers', () => {
  assert.deepEqual(suggestComicGrouping(['[Anne] A Story - Vol. 2 - Ch. 13.cbz']), {
    title: 'A Story', author: 'Anne', volume: 2, chapter: 13,
  });
  assert.deepEqual(suggestComicGrouping(['เรื่องแมว เล่ม ๒ ตอน ๓.pdf']), {
    title: 'เรื่องแมว', author: '', volume: 2, chapter: 3,
  });
  assert.deepEqual(suggestComicGrouping(['رحلة المجلد ٢ الفصل ٤.zip']), {
    title: 'رحلة', author: '', volume: 2, chapter: 4,
  });
  assert.deepEqual(suggestComicGrouping(['A Story 2027.cbz']), {
    title: 'A Story 2027', author: '', volume: undefined, chapter: undefined,
  });
});

test('only marked groups from one series split pages, and ambiguous pages stay available', () => {
  const paths = ['Cat/Vol 1/Chapter 2/Page 1.webp', 'Cat/Vol 2/Chapter 2/Page 1.webp', 'Cat/Vol 2/Chapter 2/Page 2.webp'];
  const group = (files: string[]) => groupUploadPages(files, (file) => file);
  assert.deepEqual(group(paths), {
    hasMixedChapters: true,
    groups: [{ chapter: 2, volume: 1, items: paths.slice(0, 1) }, { chapter: 2, volume: 2, items: paths.slice(1) }],
  });
  assert.deepEqual(group([...paths, 'surprise.png']), { hasMixedChapters: true, groups: [] });
  assert.deepEqual(group(['First/chapter 1/page 01.webp', 'Second/chapter 1/page 01.webp']), { hasMixedChapters: true, groups: [] });
  assert.deepEqual(group(['Cover.webp', 'Endpaper.webp']), { hasMixedChapters: false, groups: [] });
  assert.deepEqual(group(['Cat/Chapter 1/Page 1.webp', 'Dog/Chapter 2/Page 1.webp']), {
    hasMixedChapters: true, groups: [],
  });
});

test('volume IDs preserve chapters with the same number and source link', () => {
  const chapter = { chapter_id: 'chapter_0001', chapter_number: 1, title: 'Chapter 1', panels: [] };
  const later = placeUploadedChapter(chapter, 2, 3);
  const earlier = placeUploadedChapter(chapter, 2, 2);
  assert.equal(later.title, 'Chapter 2');
  assert.equal(chapterVolume(later.chapter_id), 3);
  const summaries = [later, earlier].map((item) => ({ ...item, source_uri: 'https://example.org/cat', data_url: '', panel_count: 0 }));
  assert.deepEqual(mergeChaptersLists([summaries]).map((item) => item.chapter_id), ['chapter_0002_v0002', 'chapter_0002_v0003']);
});

test('possible duplicate inputs are detected without altering the selected files', () => {
  const file = { name: 'Page 1.png', size: 1234, lastModified: 20 };
  assert.equal(hasPossibleDuplicateFiles([file, { ...file, size: 1500 }]), false);
  assert.equal(hasPossibleDuplicateFiles([file, { ...file, name: 'page 1.png' }]), true);
});
