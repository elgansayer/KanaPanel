import assert from 'node:assert/strict';
import test from 'node:test';
import { auth } from '../firebase.ts';
import type { ChapterData, DialogueEntry } from '../types/reader';
import { harvestIslandWordGlosses, serializeBoundedWordCache, wordCacheKey } from './cacheKeys';
import { bulkSeedWordTranslations, getCachedInspectionTranslation, getCachedWordTranslation, setCachedWordTranslation } from './clientCache';
import { SignInNeeded, translateNextLines, translateText, untranslatedLanguages } from './translateClient';

const line = (text: string, over: Partial<DialogueEntry> = {}): DialogueEntry => ({ speaker_id: 'A', original_jp: text, spaced_kana: text, romaji: '', translation_en: '', lang: 'bn', ...over });
const chapterOf = (...dialogues: DialogueEntry[]) =>
  ({ chapter_id: 'c', chapter_number: 1, title: '', panels: [{ panel_id: 'p', image_url: '', alt: '', dialogues }] }) as unknown as ChapterData;
const user = (value: unknown) => Object.defineProperty(auth, 'currentUser', { configurable: true, value });

test('a chapter gets the translations it does not have, and keeps what changed meanwhile', async (t) => {
  user({ getIdToken: async () => 'x' });
  const asked: Array<{ lines: string[]; source: string; target: string }> = [];
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body)) as (typeof asked)[number];
    asked.push(body);
    return Response.json({ translations: body.lines.map((l) => `th ${l}`) });
  });
  const start = chapterOf(line('ক'), line('ক'), line('…!'), line('แมว', { lang: 'th' }), line('খ', { translations: { th: 'มี' } }), line('hi', { lang: 'en' }));
  assert.deepEqual(untranslatedLanguages(start, 'th'), ['bn', 'en']);
  const [change] = await Promise.all([translateNextLines(start, 'th', 'bn'), translateNextLines({ ...start }, 'th', 'bn')]);
  assert.deepEqual(asked, [{ lines: ['ক'], source: 'bn', target: 'th' }], 'the same lines are asked for once, one language at a time');
  const cached = (await translateNextLines(start, 'th', 'bn'))(start);
  assert.equal(cached.panels[0].dialogues[0].translations?.th, 'th ক');
  assert.equal(asked.length, 1, 'a line translated earlier is reused from the local cache');

  const cutMeanwhile = { ...start, panels: [...start.panels, { ...start.panels[0], panel_id: 'new' }] };
  const next = change(cutMeanwhile);
  assert.equal(next.panels.length, 2);
  assert.deepEqual(next.panels[1].dialogues.map((d) => d.translations?.th), ['th ক', 'th ক', undefined, undefined, 'มี', undefined]);

  const done = (await translateNextLines(next, 'th', 'en'))(next);
  assert.equal(done.panels[0].dialogues[5].translations?.th, 'th hi');
  assert.deepEqual(untranslatedLanguages(done, 'th'), []);
  assert.deepEqual(untranslatedLanguages(chapterOf(line('ক')), 'bn'), [], 'a comic in the reader’s own language needs nothing');
});

test('a visitor is told to sign in, and a short or empty answer is an error', async (t) => {
  user(null);
  const fetched = t.mock.method(globalThis, 'fetch', async () => Response.json({ translations: [] }));
  await assert.rejects(translateNextLines(chapterOf(line('গ')), 'th', 'bn'), SignInNeeded);
  assert.equal(fetched.mock.callCount(), 0);
  user({ getIdToken: async () => 'x' });
  await assert.rejects(translateText({ kind: 'sentence', text: 'ঘ', source: 'bn', target: 'th' }), /unavailable/);
  fetched.mock.mockImplementation(async () => Response.json({ translations: [' '] }));
  await assert.rejects(translateNextLines(chapterOf(line('ঙ')), 'th', 'bn'), /unavailable/);
});

test('a saved dictionary gloss keeps its credit and matches only the printed word and language pair', async () => {
  user(null);
  const dictionary = { snapshot: '2026-10-01', words: ['独楽'] };
  const saved = harvestIslandWordGlosses([{
    id: 'saved-gloss', kind: 'word', kana: 'こま', originalJp: '独楽', romaji: 'koma',
    translation: 'spinning top', lang: 'ja', translationLang: 'en', dictionary,
    chapterTitle: '', seriesTitle: '', savedAt: 1,
  }]);
  assert.equal(bulkSeedWordTranslations(saved), 1);
  assert.equal(getCachedWordTranslation(wordCacheKey('こま', 'ja', 'en')), null);
  const [{ key, entry }] = saved;
  assert.deepEqual(serializeBoundedWordCache([[key, entry]], 1)[key].dictionary, dictionary);

  const request = { kind: 'word', text: 'こま', written: '独楽', source: 'ja', target: 'en' } as const;
  const general = { translation: 'playing piece', kanji: '駒' };
  setCachedWordTranslation(wordCacheKey('こま', 'ja', 'en'), general);
  assert.deepEqual(getCachedInspectionTranslation('こま', '独楽', 'ja', 'en'), entry);
  assert.deepEqual(getCachedInspectionTranslation('こま', '駒', 'ja', 'en'), general);
  const offline = await translateText(request);
  assert.deepEqual(offline, { translation: 'spinning top', kanji: '独楽', dictionary });
  await assert.rejects(translateText({ ...request, written: '駒' }), SignInNeeded);
  await assert.rejects(translateText({ ...request, target: 'fr' }), SignInNeeded);
  await assert.rejects(translateText({ ...request, source: 'zh-Hant' }), SignInNeeded);
  await assert.rejects(translateText({ ...request, contextual: true }), SignInNeeded);
});
