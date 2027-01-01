import assert from 'node:assert/strict';
import test from 'node:test';
import type { ChapterData, DialogueEntry, LanguageIslandItem, SeriesEntry, SeriesProgressRecord } from '../types/reader';
import { filterByTopics } from './comicTags';
import { comicLanguages, findComics } from './gallery';
import {
  chapterVocabulary, comicReadingLevel, currentReadingLevel, loadVocabularyMarks, nextReads, recommendations,
  savedVocabulary, saveVocabularyMarks, vocabularyCoverage, vocabularyStatus,
} from './libraryDiscovery';

function comic(slug: string, language: string, tags: string[], fields: Partial<SeriesEntry> = {}): SeriesEntry {
  return {
    series_slug: slug, series_title: slug, english_title: slug, series_title_kana: '',
    cover_image_url: '', source_site: '', start_url: '', manifest_url: '', chapter_count: 2,
    language, tags, ...fields,
  };
}
function progress(slug: string, finished = true): SeriesProgressRecord {
  return { seriesSlug: slug, lastChapterId: 'ch1', readChapters: finished ? ['ch1'] : [], scrollY: 0 };
}
function line(lang: string, printed: string, spaced = printed): DialogueEntry {
  return { lang, speaker_id: '', original_jp: printed, spaced_kana: spaced };
}
function chapter(dialogues: DialogueEntry[]): ChapterData {
  return { chapter_id: 'ch1', chapter_number: 1, title: '', panels: [{ panel_id: 'p1', image_url: '', dialogues }] };
}

test('recommendations use preferred languages and distinct applied tags from private progress', () => {
  const starter = comic('Starter', 'th', ['food', 'cats', 'custom:favorite']);
  const best = comic('Best', 'ar', ['food', 'custom:favorite', 'food']);
  const thai = comic('Thai', 'th', ['fantasy']);
  const unrelated = comic('Wild', 'fr', [], { tag_suggestions: ['food'] });
  const started = comic('Started', 'ar', ['food', 'cats']);
  const copy = comic('Shared duplicate', 'th', ['cats'], { account_slug: 'Starter' });
  const library = [thai, unrelated, starter, started, copy, best];
  const privateProgress = { Starter: progress('Starter'), Started: progress('Started', false) };
  const result = recommendations(library, privateProgress, ['ar']);
  assert.deepEqual(result.map(({ comic }) => comic), [best, thai]);
  assert.deepEqual(result[0], { comic: best, tags: ['food', 'custom:favorite'], language: 'ar' });
  assert.deepEqual(recommendations([unrelated, thai], {}, ['th']).map(({ comic }) => comic), [thai]);
  assert.deepEqual(recommendations([unrelated], {}, ['th']), []);
});

test('reading level uses completed chapters in the selected language and abstains on conflicts', () => {
  const beginner = comic('Read', 'th', ['beginner']);
  const next = comic('Next', 'th', ['language:th'], { tag_suggestions: ['intermediate'] });
  const tooHard = comic('Hard', 'th', ['advanced']);
  const conflicting = comic('Conflict', 'th', ['advanced', 'beginner']);
  const other = comic('Other', 'ar', ['advanced']);
  const withoutText = comic('No estimate', 'th', []);
  const library = [beginner, next, tooHard, conflicting, other, withoutText];
  const privateProgress = { Read: progress('Read'), Other: progress('Other') };
  assert.equal(comicReadingLevel(conflicting), undefined);
  assert.equal(comicReadingLevel(withoutText), undefined);
  assert.equal(comicReadingLevel({ ...next, removed_tags: ['intermediate'] }), undefined);
  assert.equal(currentReadingLevel(library, privateProgress, 'th'), 'beginner');
  assert.equal(currentReadingLevel(library, {}, 'th'), undefined);
  assert.deepEqual(nextReads(library, privateProgress, 'th', new Map([['Next', 80]])).map(({ comic, coverage }) => [comic, coverage]), [[next, 80]]);
  assert.deepEqual(nextReads(library, privateProgress, 'th', new Map([['Next', 25]])), []);
});

test('vocabulary counts unique terms by language and remembers reversible reader marks privately', () => {
  const words = chapterVocabulary([
    chapter([line('th', 'แมวกินปลา', 'แมว กิน ปลา'), line('ar', 'قط، قط!'), line('und', 'unreadable'), line('en', 'Cat cat CAT.')]),
    chapter([line('th', 'แมว!')]),
  ]);
  const thaiWord = [...words.values()].find(({ term }) => term === 'แมว')!;
  const arabicWord = [...words.values()].find(({ term }) => term === 'قط')!;
  assert.deepEqual(vocabularyCoverage(words.values(), {}, 'th'), { learned: 0, total: 3, percent: 0 });
  assert.deepEqual(vocabularyCoverage(words.values(), {}, 'ar'), { learned: 0, total: 1, percent: 0 });
  assert.deepEqual(vocabularyCoverage(words.values(), {}, 'en'), { learned: 0, total: 1, percent: 0 });
  assert.equal(vocabularyCoverage(words.values(), {}, 'und'), undefined);
  const saved = savedVocabulary([
    { id: 'a', kind: 'word', lang: 'ar', originalJp: 'قط', kana: '', savedAt: 1 } as LanguageIslandItem,
    { id: 't', kind: 'sentence', lang: 'th', originalJp: 'แมว', kana: '', savedAt: 1 } as LanguageIslandItem,
  ]);
  assert.equal(vocabularyStatus(thaiWord.key, {}, saved), 'unmarked');
  assert.equal(vocabularyStatus(arabicWord.key, {}, saved), 'unfamiliar');
  const marks = { [thaiWord.key]: 'learned', [arabicWord.key]: 'unmarked' } as const;
  const memory = new Map<string, string>();
  const storage = {
    getItem: (key: string) => memory.get(key) ?? null,
    setItem: (key: string, value: string) => { memory.set(key, value); },
    removeItem: (key: string) => { memory.delete(key); },
  };
  saveVocabularyMarks(storage, 'reader-a', marks);
  assert.deepEqual(loadVocabularyMarks(storage, 'reader-a'), marks);
  assert.deepEqual(loadVocabularyMarks(storage, 'reader-b'), {});
  assert.equal(vocabularyStatus(arabicWord.key, marks, saved), 'unmarked');
  assert.deepEqual(vocabularyCoverage(words.values(), marks, 'th'), { learned: 1, total: 3, percent: 33 });
});

test('advanced search combines metadata facets with evidenced secondary languages', () => {
  const tags = ['language:ar', 'beginner', 'reading-ltr', 'large-text', 'food-vocabulary', 'comic-strip'];
  const match = comic('Multilingual strip', 'th', tags);
  const withoutArabic = comic('Thai strip', 'th', tags.slice(1));
  const withoutFormat = comic('Multilingual pages', 'th', tags.slice(0, -1));
  const library = [withoutArabic, withoutFormat, match];
  assert.deepEqual(comicLanguages(library, 'ar'), ['ar', 'th']);
  assert.deepEqual(filterByTopics(findComics(library, ['ar'], ''), tags.slice(1), ''), [match]);
  assert.deepEqual(filterByTopics(findComics(library, ['ar'], 'strip'), ['webtoon'], ''), []);
});

test('advanced difficulty includes a single undismissed estimate with other chosen filters', () => {
  const estimate = comic('Arabic estimate', 'ar', ['webtoon'], { tag_suggestions: ['intermediate'], });
  const dismissed = comic('Dismissed', 'ar', ['webtoon'], { tag_suggestions: ['intermediate'], removed_tags: ['intermediate'] });
  const ambiguous = comic('Conflicting', 'ar', ['webtoon'], { tag_suggestions: ['advanced', 'intermediate'] });
  const override = comic('Reader choice', 'ar', ['webtoon', 'advanced'], { tag_suggestions: ['intermediate'] });
  assert.deepEqual(filterByTopics([dismissed, estimate, ambiguous, override], ['webtoon', 'intermediate'], ''), [estimate]);
  assert.deepEqual(filterByTopics([dismissed, estimate, ambiguous, override], ['webtoon', 'advanced'], ''), [override]);
});
