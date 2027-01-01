import assert from 'node:assert/strict';
import test from 'node:test';
import { auth } from '../firebase.ts';
import type { ChapterData, DialogueEntry } from '../types/reader';
import { harvestIslandWordGlosses, serializeBoundedWordCache, wordCacheKey } from './cacheKeys';
import { bulkSeedWordTranslations, getCachedInspectionTranslation, getCachedWordTranslation, setCachedWordTranslation } from './clientCache';
import { saveMakers } from './makers';
import { saveOwnKey } from './ownKeys';
import { SignInNeeded, translateNextLines, translateText, untranslatedLanguages } from './translateClient';
import type { TranslationRequest } from './wordTranslation';

const line = (text: string, over: Partial<DialogueEntry> = {}): DialogueEntry => ({ speaker_id: 'A', original_jp: text, spaced_kana: text, romaji: '', translation_en: '', lang: 'bn', ...over });
const chapterOf = (...dialogues: DialogueEntry[]) =>
  ({ chapter_id: 'c', chapter_number: 1, title: '', panels: [{ panel_id: 'p', image_url: '', alt: '', dialogues }] }) as unknown as ChapterData;
const user = (value: unknown) => Object.defineProperty(auth, 'currentUser', { configurable: true, value });

test('a chapter gets the translations it does not have, and keeps what changed meanwhile', async (t) => {
  user({ uid: 'chapter-reader', getIdToken: async () => 'x' });
  const asked: Array<{ lines: string[]; source: string; target: string }> = [];
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body)) as (typeof asked)[number];
    asked.push(body);
    return Response.json({ translations: body.lines.map((l, index) => `th ${l} ${index + 1}`) });
  });
  const start = chapterOf(line('ক'), line('ক'), line('…!'), line('แมว', { lang: 'th' }), line('খ', { translations: { th: 'มี' } }), line('hi', { lang: 'en' }));
  assert.deepEqual(untranslatedLanguages(start, 'th'), ['bn', 'en']);
  const [change] = await Promise.all([translateNextLines(start, 'th', 'bn'), translateNextLines({ ...start }, 'th', 'bn')]);
  assert.deepEqual(asked, [{ lines: ['ক', 'ক'], source: 'bn', target: 'th' }], 'identical batches are asked for once, with both occurrences kept');
  const cached = (await translateNextLines(start, 'th', 'bn'))(start);
  assert.equal(cached.panels[0].dialogues[0].translations?.th, 'th ক 1');
  assert.equal(asked.length, 1, 'an identical batch translated earlier is reused');

  const cutMeanwhile = { ...start, panels: [...start.panels, { ...start.panels[0], panel_id: 'new' }] };
  const next = change(cutMeanwhile);
  assert.equal(next.panels.length, 2);
  assert.deepEqual(next.panels[0].dialogues.map((d) => d.translations?.th), ['th ক 1', 'th ক 2', undefined, undefined, 'มี', undefined]);
  assert.equal(next.panels[1].dialogues[0].translations?.th, undefined, 'new lines were not in the request');
  const done = (await translateNextLines(cached, 'th', 'en'))(cached);
  assert.equal(done.panels[0].dialogues[5].translations?.th, 'th hi 1');
  assert.deepEqual(untranslatedLanguages(done, 'th'), []);
  assert.deepEqual(untranslatedLanguages(chapterOf(line('ক')), 'bn'), [], 'a comic in the reader’s own language needs nothing');
});

test('a single line cache cannot remove its occurrence from another conversation', async (t) => {
  user({ uid: 'lines-reader', getIdToken: async () => 'x' });
  const asked: string[][] = [];
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    const { lines } = JSON.parse(String(init.body));
    asked.push(lines);
    return Response.json({ translations: lines.map(() => lines.join(' ')) });
  });
  await translateText({ kind: 'sentence', text: 'বই', source: 'bn', target: 'th' });
  const start = chapterOf(line('বই'), line('খবর'));
  const changed = chapterOf(line('বই'), line('সংবাদ'));
  const [first, second] = await Promise.all([
    translateNextLines(start, 'th', 'bn'),
    translateNextLines(changed, 'th', 'bn'),
  ]);
  assert.deepEqual(asked, [['বই'], ['বই', 'খবর'], ['বই', 'সংবাদ']]);
  assert.equal(first(start).panels[0].dialogues[0].translations?.th, 'বই খবর');
  assert.equal(second(changed).panels[0].dialogues[0].translations?.th, 'বই সংবাদ');
});

test('imported panels with the same ID keep their own line positions', async (t) => {
  user({ uid: 'import-reader', getIdToken: async () => 'x' });
  t.mock.method(globalThis, 'fetch', async () => Response.json({ translations: ['first', 'second'] }));
  const start = chapterOf(line('বই'));
  const chapter = { ...start, panels: [...start.panels, { ...start.panels[0] }] };
  const translated = (await translateNextLines(chapter, 'th', 'bn'))(chapter);
  assert.deepEqual(translated.panels.map((panel) => panel.dialogues[0].translations?.th), ['first', 'second']);
});

test('ordinary word lookups coalesce within the same context and account', async (t) => {
  user({ uid: 'first-reader', getIdToken: async () => 'x' });
  const fetched = t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    const { sentenceJp } = JSON.parse(String(init.body));
    return Response.json({ translation: sentenceJp });
  });
  const bridge: TranslationRequest = { kind: 'word', text: 'はし', source: 'ja', target: 'en', sentenceJp: '橋を渡る' };
  const chopsticks = { ...bridge, sentenceJp: '箸を持つ' };
  const [first, identical, second] = await Promise.all([
    translateText(bridge), translateText({ ...bridge, contextual: false }), translateText(chopsticks),
  ]);
  assert.equal(first.translation, bridge.sentenceJp);
  assert.equal(identical.translation, first.translation);
  assert.equal(second.translation, chopsticks.sentenceJp);
  assert.equal(fetched.mock.callCount(), 2);
  assert.equal(getCachedWordTranslation(wordCacheKey(bridge.text, bridge.source, bridge.target)), null);
  await translateText(bridge);
  assert.equal(fetched.mock.callCount(), 2);
  user({ uid: 'second-reader', getIdToken: async () => 'x' });
  await translateText(bridge);
  assert.equal(fetched.mock.callCount(), 3);
});

test('a failed refresh keeps the external translation for the same word, context and account', async (t) => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const storage = new Map<string, string>();
  const browser = Object.assign(new EventTarget(), { localStorage: {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
  } });
  Object.defineProperty(globalThis, 'window', { configurable: true, value: browser });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'window', previous);
    else Reflect.deleteProperty(globalThis, 'window');
  });
  saveMakers({ translation: 'own', translationService: 'gemini' });
  saveOwnKey('gemini', 'test-key-used-by-browser-000');
  user({ uid: 'own-key-reader' });
  const fetched = t.mock.method(globalThis, 'fetch', async (url: string) => {
    assert.match(url, /^https:\/\/generativelanguage\.googleapis\.com\//);
    return Response.json({ steps: [{ type: 'model_output', content: [{ text: '{"translation":"a bridge"}' }] }] });
  });
  const request: TranslationRequest = { kind: 'word', text: 'はし', source: 'ja', target: 'en', sentenceJp: '橋を渡る' };
  assert.equal((await translateText(request)).translation, 'a bridge');
  fetched.mock.mockImplementation(async () => new Response(null, { status: 403 }));
  await assert.rejects(translateText(request, { refresh: true }));
  assert.equal((await translateText(request)).translation, 'a bridge');
  assert.equal(fetched.mock.callCount(), 2, 'reopening the unchanged word does not contact Gemini');
  assert.equal(getCachedWordTranslation(wordCacheKey(request.text, request.source, request.target)), null);
  await assert.rejects(translateText({ ...request, sentenceJp: '箸を持つ' }));
  user({ uid: 'another-own-key-reader' });
  await assert.rejects(translateText(request));
  assert.equal(fetched.mock.callCount(), 4);
});

test('a visitor is told to sign in, and a short or empty answer is an error', async (t) => {
  user(null);
  const fetched = t.mock.method(globalThis, 'fetch', async () => Response.json({ translations: [] }));
  await assert.rejects(translateNextLines(chapterOf(line('গ')), 'th', 'bn'), SignInNeeded);
  assert.equal(fetched.mock.callCount(), 0);
  user({ uid: 'chapter-reader', getIdToken: async () => 'x' });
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
