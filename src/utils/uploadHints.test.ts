import test from 'node:test';
import type { SeriesEntry } from '../types/reader.ts';
import assert from 'node:assert/strict';
import { uploadHints, comicTags, cleanTags, languageTag, tagLabel, uploadLanguageTags, autoUploadTags, customTag, inferTags, mergeAutoTags, accountComicTags, mergeInferredTagFields } from './comicTags.ts';
import { backgroundUploadTagging, type UploadTagRequest } from './uploadTagging.ts';

test('derive topics from titles or repeated lines, and prefer explicit fixes', () => {
  const hints = uploadHints('School', [{ dialogues: [{ original_jp: '猫です' }, { original_jp: 'ねこ' }] }]);
  assert.equal(hints.language, 'ja');
  assert.deepEqual(hints.tags, ['school', 'cats', 'animals']);
  assert.deepEqual(comicTags({ tag_suggestions: hints.tags }), hints.tags);
  assert.deepEqual(comicTags({ tags: [], tag_suggestions: hints.tags }), []);
});

test('language votes use OCR codes and abstain on ties or empty pages', () => {
  assert.equal(uploadHints('', []).language, undefined);
  assert.equal(uploadHints('', [{ dialogues: [{ lang: 'fr' }, { lang: 'es' }] }]).language, undefined);
  assert.equal(uploadHints('', [{ dialogues: [{ lang: 'fr', original_jp: 'は' }] }]).language, 'fr');
  assert.equal(uploadHints('', [{ dialogues: [{ original_jp: 'What are you doing?' }] }]).language, 'en');
});

test('language tags accept canonical languages, display their names, and ignore unknown languages', () => {
  assert.equal(languageTag('zh_TW'), 'language:zh-Hant');
  assert.deepEqual(cleanTags(['language:zh-Hant', 'language:und', 'language:zz', 'language:bad value', 'cats']), ['language:zh-Hant', 'cats']);
  assert.match(tagLabel('language:th'), /Thai/);
  assert.deepEqual(uploadLanguageTags('fr'), ['language:fr']);
  assert.deepEqual(uploadLanguageTags('und'), []);
  assert.deepEqual(autoUploadTags(['school'], ['cats', 'language:fr'], 'fr'), ['school', 'cats', 'language:fr']);
  assert.deepEqual(autoUploadTags([], ['food'], 'und'), ['food']);
});

test('account writes include only the approved topic tags', () => {
  assert.deepEqual(accountComicTags(['cats', 'language:ja', 'surprise', 'cats', 'language:zh-Hant', 'travel']), ['cats', 'travel']);
});

test('a singular cat in an uploaded title is a confident signal for the Cats filter', () => {
  const frame = { english_title: 'Private Cat', language: 'und' } as SeriesEntry;
  const cat = inferTags(frame, []);
  assert.ok(cat.applied.includes('cats'));
  assert.ok(!cat.suggestions.includes('cats'));
  assert.ok(!inferTags({ ...frame, english_title: 'Catalogue' }, []).applied.includes('cats'));
});

test('custom tags normalize reader labels and reject empty or unsafe values', () => {
  assert.equal(customTag('  Café & Cats! '), 'custom:café-cats');
  assert.equal(customTag('   '), undefined);
  assert.deepEqual(cleanTags(['custom:café-cats', 'custom:', 'custom:a'.repeat(60)]), ['custom:café-cats']);
  assert.equal(tagLabel('custom:café-cats'), 'café cats');
});

test('automatic tags respect dismissals without removing saved reader choices', () => {
  assert.deepEqual(mergeAutoTags(['cats'], ['school', 'food'], ['school']), ['cats', 'food']);
  assert.deepEqual(mergeAutoTags(['school'], ['school'], ['school']), ['school']);
});

test('retagging preserves the current private choice and filters newly dismissed suggestions', () => {
  const latest = { tags: ['custom:mine'], removed_tags: ['cats', 'school'], tag_suggestions: ['travel'] };
  assert.deepEqual(mergeInferredTagFields(latest, {
    applied: ['cats', 'food'], suggestions: ['school', 'travel', 'food', 'manga'],
  }), {
    tags: ['custom:mine', 'food'],
    removed_tags: ['cats', 'school'],
    tag_suggestions: ['travel', 'manga'],
  });
});

test('inference applies repeated or direct signals and keeps weaker signals as suggestions', () => {
  const series = { english_title: 'School manga', series_slug: 'school', language: 'und' } as SeriesEntry;
  const chapter = (tag_suggestions: string[]) => ({
    chapter_id: '1', chapter_number: 1, title: 'First', panels: [], tag_suggestions,
  });
  const inferred = inferTags(series, [chapter(['family']), chapter(['family', 'romance'])]);
  assert.ok(inferred.applied.includes('school'));
  assert.ok(inferred.applied.includes('manga'));
  assert.ok(inferred.applied.includes('family'));
  assert.ok(inferred.suggestions.includes('romance'));
});

test('a singular Cat in the title counts as direct evidence for the Cats tag', () => {
  const series = { english_title: 'Private Cat', series_slug: 'private-cat', language: 'und' } as SeriesEntry;
  assert.deepEqual(inferTags(series, []), { applied: ['cats'], suggestions: ['animals'] });
});

test('inference keeps every evidenced language, including Thai and Arabic', () => {
  const series = { english_title: 'Visit', series_slug: 'visit', language: 'und' } as SeriesEntry;
  const chapter = {
    chapter_id: '1', chapter_number: 1, title: 'Visit', panels: [{ panel_id: 'a', image_url: '', dialogues: [
      { speaker_id: 'A', lang: 'th', original_jp: 'สวัสดี', spaced_kana: 'สวัสดี' },
      { speaker_id: 'B', lang: 'ar', original_jp: 'مرحبا', spaced_kana: 'مرحبا' },
      { speaker_id: 'C', lang: 'und', original_jp: '', spaced_kana: '' },
    ] }],
  };
  const inferred = inferTags(series, [chapter]);
  assert.ok(inferred.applied.includes('language:th'));
  assert.ok(inferred.applied.includes('language:ar'));
  assert.ok(inferred.suggestions.includes('multilingual'));
});

test('high AI confidence is applied while weaker model guesses remain suggestions', () => {
  const series = { english_title: 'A story', series_slug: 'story', language: 'und' } as SeriesEntry;
  const chapter = {
    chapter_id: '1', chapter_number: 1, title: 'Story', panels: [],
    tag_suggestions: ['romance', 'horror'], tag_confidence: { romance: 0.91, horror: 0.62 },
  };
  const inferred = inferTags(series, [chapter]);
  assert.ok(inferred.applied.includes('romance'));
  assert.ok(!inferred.suggestions.includes('romance'));
  assert.ok(inferred.suggestions.includes('horror'));
});

test('translation text does not make a comic multilingual, and contradictory progression stays unclassified', () => {
  const chapter = {
    chapter_id: '1',
    tag_suggestions: ['reading-down', 'reading-rtl', 'custom:private', 'language:fr'],
    tag_confidence: { 'reading-down': 0.9, 'reading-rtl': 0.9, colour: Infinity, romance: 1.2 },
    panels: [{ dialogues: [
      { lang: 'ar', original_jp: 'مرحبا', translations: { th: 'สวัสดี' }, romaji: 'marhaba' },
      { lang: 'th', original_jp: '' },
    ] }],
  };
  assert.deepEqual(inferTags({ english_title: 'Comic' }, [chapter]), {
    applied: ['translations', 'romanisation', 'language:ar'],
    suggestions: ['reading-down', 'reading-rtl'],
  });
});


test('explicit local page progression outranks inferred layout and mixed directions remain suggestions', () => {
  const series = { english_title: 'Read across the page' };
  const chapter = {
    chapter_id: 'a', panel_order: 'ltr' as const, panels: [],
    tag_confidence: { 'reading-down': 0.9 },
  };
  assert.deepEqual(inferTags(series, [chapter]), { applied: ['reading-ltr'], suggestions: ['reading-down'] });
  const mixed = inferTags(series, [chapter, { ...chapter, chapter_id: 'b', panel_order: 'rtl' }]);
  assert.deepEqual(mixed.applied, []);
  assert.deepEqual(new Set(mixed.suggestions), new Set(['reading-down', 'reading-ltr', 'reading-rtl']));
});

test('actual Japanese readings supply furigana while lookalikes and missing readings do not', () => {
  const comic = { english_title: 'A word' };
  const line = { original_jp: '漢字です。', tokens: [{ surface: '漢字', kana: 'かんじ' }] };
  const tags = (dialogues: Array<typeof line & { lang?: string }>) => inferTags(comic, [{
    chapter_id: 'a', panels: [{ dialogues }],
  }]).applied;
  assert.ok(tags([line]).includes('furigana'));
  assert.ok(!tags([{ ...line, lang: 'zh-Hans' }]).includes('furigana'));
  assert.ok(!tags([{ ...line, original_jp: 'かんじです。' }]).includes('furigana'));
  assert.ok(!tags([{ ...line, tokens: [{ surface: '漢字', kana: 'kanji' }] }]).includes('furigana'));
});

test('short Thai conversation lines can receive cautious learning suggestions', () => {
  const series = { english_title: 'Conversation', series_slug: 'conversation', language: 'th' } as SeriesEntry;
  const chapter = {
    chapter_id: '1', chapter_number: 1, title: 'Conversation', tag_suggestions: [], panels: [{ panel_id: 'a', image_url: '', dialogues: [
      ...Array.from({ length: 4 }, (_, index) => ({ speaker_id: `P${index}`, lang: 'th', original_jp: 'สวัสดีค่ะ วันนี้ไปตลาดไหม', spaced_kana: 'สวัสดีค่ะ วันนี้ไปตลาดไหม' })),
    ] }],
  };
  const inferred = inferTags(series, [chapter]);
  assert.ok(inferred.suggestions.includes('beginner'));
  assert.ok(inferred.suggestions.includes('short-conversation'));
});

test('conflicting level or density evidence stays unclassified', () => {
  const series = { english_title: 'Story', series_slug: 'story', language: 'und' } as SeriesEntry;
  const chapter = {
    chapter_id: '1', chapter_number: 1, title: 'Story', panels: [],
    tag_suggestions: ['beginner', 'advanced'], tag_confidence: { beginner: 0.9, advanced: 0.9 },
  };
  const inferred = inferTags(series, [chapter]);
  assert.ok(!inferred.applied.includes('beginner'));
  assert.ok(!inferred.applied.includes('advanced'));
  assert.ok(inferred.suggestions.includes('beginner'));
  assert.ok(inferred.suggestions.includes('advanced'));
});

test('background upload tagging runs in a worker and sends only comic text metadata', async (t) => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'Worker');
  let request: UploadTagRequest | undefined;
  let terminated = false;
  class FakeWorker {
    onmessage?: (event: { data: unknown }) => void;
    onerror?: () => void;
    onmessageerror?: () => void;
    postMessage(message: UploadTagRequest) {
      request = message;
      queueMicrotask(() => this.onmessage?.({ data: {
        hints: { language: 'th', tags: [] },
        inferred: { applied: ['language:th'], suggestions: ['food'] },
      } }));
    }
    terminate() { terminated = true; }
  }
  Object.defineProperty(globalThis, 'Worker', { configurable: true, value: FakeWorker });
  t.after(() => {
    if (descriptor) Object.defineProperty(globalThis, 'Worker', descriptor);
    else Reflect.deleteProperty(globalThis, 'Worker');
  });
  const series = { english_title: 'Comic', language: 'und' } as SeriesEntry;
  const dialogueLines = Array.from({ length: 6_010 }, (_, index) => ({
    speaker_id: `Reader ${index}`, original_jp: index === 0 ? `อาหาร${'x'.repeat(96)}` : 'x'.repeat(100),
    spaced_kana: '', lang: 'th', tokens: [{ surface: 'secret', kana: 'secret' }],
  }));
  const chapters = [{
    chapter_id: '1', chapter_number: 1, title: 'One', panel_order: 'rtl' as const,
    panels: [{ panel_id: 'p', image_url: 'large-page-image', dialogues: [
      ...dialogueLines.slice(0, 1),
      { speaker_id: '', original_jp: '図書館'.padEnd(100), spaced_kana: '', lang: 'ja',
        tokens: [{ surface: '図書館', kana: 'としょかん' }] },
      ...dialogueLines.slice(2),
    ] }],
  }];
  const pending = backgroundUploadTagging(series, chapters);
  assert.ok(request);
  const result = await pending;
  assert.deepEqual(result.inferred.applied, ['language:th']);
  assert.equal(request?.chapters[0].panel_order, 'rtl');
  assert.equal(request?.chapters[0].panels[0].image_url, '');
  assert.equal(request?.chapters[0].panels[0].dialogues[1].hasFurigana, true);
  assert.equal(JSON.stringify(request).includes('としょかん'), false);
  assert.equal(request?.chapters[0].panels[0].dialogues[0].original_jp?.startsWith('อาหาร'), true);
  assert.equal(request?.chapters[0].panels[0].dialogues.length, 6_000);
  assert.equal(request?.chapters[0].panels.reduce((total, panel) => total + panel.dialogues.reduce((sum, line) => sum + (line.original_jp?.length ?? 0), 0), 0), 500_000);
  assert.equal(JSON.stringify(request).includes('large-page-image'), false);
  assert.equal(JSON.stringify(request).includes('Reader name'), false);
  assert.equal(JSON.stringify(request).includes('secret'), false);
  assert.equal(terminated, true);
});

test('background worker failures fall back to inference and terminate the worker', async (t) => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'Worker');
  let terminated = false;
  class BrokenWorker {
    onmessage?: (event: { data: unknown }) => void;
    onerror?: () => void;
    onmessageerror?: () => void;
    postMessage() { queueMicrotask(() => this.onerror?.()); }
    terminate() { terminated = true; }
  }
  Object.defineProperty(globalThis, 'Worker', { configurable: true, value: BrokenWorker });
  t.after(() => {
    if (descriptor) Object.defineProperty(globalThis, 'Worker', descriptor);
    else Reflect.deleteProperty(globalThis, 'Worker');
  });
  const result = await backgroundUploadTagging(
    { english_title: 'School', language: 'und' } as SeriesEntry,
    [{ chapter_id: '1', chapter_number: 1, title: 'One', panels: [] }],
  );
  assert.ok(result.inferred.applied.includes('school'));
  assert.equal(terminated, true);
});
