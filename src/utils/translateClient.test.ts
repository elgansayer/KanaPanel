import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test, { type TestContext } from 'node:test';
import { auth } from '../firebase.ts';
import type { ChapterData, DialogueEntry } from '../types/reader';
import { harvestIslandWordGlosses, serializeBoundedWordCache, wordCacheKey } from './cacheKeys';
import { bulkSeedWordTranslations, getCachedInspectionTranslation, getCachedWordTranslation, setCachedWordTranslation } from './clientCache';
import { setLocalLineTranslation } from './localLineCache';
import { loadMakers, saveMakers } from './makers';
import { saveOwnKey } from './ownKeys';
import { SignInNeeded, translateNextLines, translateText, untranslatedLanguages } from './translateClient';
import type { TranslationRequest } from './wordTranslation';

const line = (text: string, over: Partial<DialogueEntry> = {}): DialogueEntry => ({ speaker_id: 'A', original_jp: text, spaced_kana: text, romaji: '', translation_en: '', lang: 'bn', ...over });
const chapterOf = (...dialogues: DialogueEntry[]) =>
  ({ chapter_id: 'c', chapter_number: 1, title: '', panels: [{ panel_id: 'p', image_url: '', alt: '', dialogues }] }) as unknown as ChapterData;
const user = (value: unknown) => Object.defineProperty(auth, 'currentUser', { configurable: true, value });

function stubGlobal(t: TestContext, key: string, value: unknown) {
  const prior = Object.getOwnPropertyDescriptor(globalThis, key);
  Object.defineProperty(globalThis, key, { configurable: true, value });
  t.after(() => {
    if (prior) Object.defineProperty(globalThis, key, prior);
    else Reflect.deleteProperty(globalThis, key);
  });
}

function useTranslationMaker(t: TestContext, settings: object) {
  const storage = new Map<string, string>();
  const select = (choice: object) => storage.set('kanapanel.makers.v1', JSON.stringify(choice));
  stubGlobal(t, 'window', { localStorage: { getItem: storage.get.bind(storage), setItem: storage.set.bind(storage) } });
  select(settings);
  return select;
}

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
  assert.equal(asked.length, 3);
  assert.deepEqual(asked[0], ['বই']);
  assert.deepEqual(new Set(asked.slice(1)), new Set([['বই', 'খবর'], ['বই', 'সংবাদ']]));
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

test('a refused hosted explanation can be retried with refreshed authentication and the same context', async (t) => {
  let token = 'expired';
  user({ uid: 'hosted-context-reader', getIdToken: async () => token });
  const sent: Array<{ auth: string | null; body: Record<string, unknown> }> = [];
  const fetched = t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.equal(url, '/api/translate/word');
    const auth = new Headers(init.headers).get('Authorization');
    sent.push({ auth, body: JSON.parse(String(init.body)) });
    return auth === 'Bearer expired'
      ? Response.json({ error: 'Sign in with Google to translate.' }, { status: 401 })
      : Response.json({ translation: 'bridge', kanji: '橋' });
  });
  const sentenceKana = 'はし を わたる。';
  const request = { kind: 'word', text: 'はし', source: 'ja', target: 'en', contextual: true, sentenceKana } as const;
  await assert.rejects(translateText(request, { refresh: true }), SignInNeeded);
  assert.equal(fetched.mock.callCount(), 1);
  token = 'refreshed';
  assert.equal((await translateText(request, { refresh: true })).translation, 'bridge');
  assert.deepEqual(sent.map(({ auth }) => auth), ['Bearer expired', 'Bearer refreshed']);
  assert.deepEqual(sent[0].body, sent[1].body);
  assert.equal(sent[1].body.contextual, true);
  assert.equal(sent[1].body.sentenceKana, sentenceKana);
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

function lineCacheKey(kind: 'single' | 'batch', context: unknown[]): string {
  return kind + ':' + createHash('sha256').update(JSON.stringify(context)).digest('hex');
}

test('a downloaded browser model translates offline and the saved line works after the model goes missing', async (t) => {
  user(null);
  const choose = useTranslationMaker(t, { translation: 'device' });
  stubGlobal(t, 'navigator', { onLine: false });
  const fetched = t.mock.method(globalThis, 'fetch', async () => { throw new Error('offline'); });
  const create = t.mock.fn(async () => ({ translate: async (text: string) => {
    assert.equal(text, 'สวัสดี');
    return 'مرحبًا';
  }, destroy() {} }));
  let available = true;
  stubGlobal(t, 'Translator', {
    async availability(pair: object) {
      assert.deepEqual(pair, { sourceLanguage: 'th', targetLanguage: 'ar' });
      return available ? 'available' : 'downloadable';
    },
    create,
  });
  assert.deepEqual(await translateText({ kind: 'sentence', text: 'สวัสดี', source: 'th', target: 'ar' }), { translation: 'مرحبًا', kanji: '' });
  available = false;
  choose({ translation: 'device', translationService: 'openai' });

  const saved = chapterOf(line('สวัสดี', { lang: 'th' }));
  const change = await translateNextLines(saved, 'ar', 'th');
  assert.equal(change(saved).panels[0].dialogues[0].translations?.ar, 'مرحبًا');
  const missing = chapterOf(line('แมว', { lang: 'th' }));
  await assert.rejects(translateNextLines(missing, 'ar', 'th'), /Download the offline translator/);
  assert.equal(create.mock.callCount(), 1, 'a missing model does not start a download in the background');
  assert.equal(fetched.mock.callCount(), 0, 'the selected device maker never falls back to a server');
  assert.equal(loadMakers().translation, 'device');

  choose({ translation: 'kanapanel' });
  user({ uid: 'offline-reader', getIdToken: async () => 'x' });
  await assert.rejects(translateNextLines(saved, 'ar', 'th'), /Check your connection/);
  assert.equal(fetched.mock.callCount(), 1, 'an explicit KanaPanel choice does not use a cached device translation');
});

test('a browser translator can translate a word but cannot pretend to explain it in context', async (t) => {
  user(null);
  useTranslationMaker(t, { translation: 'device' });
  const fetched = t.mock.method(globalThis, 'fetch', async () => { throw new Error('unexpected network request'); });
  const plain = t.mock.fn(async () => 'banque');
  stubGlobal(t, 'Translator', {
    async availability() { return 'available'; },
    async create() { return { translate: plain, destroy() {} }; },
  });
  const word = {
    kind: 'word', text: 'bank', source: 'en', target: 'fr', sentenceJp: 'A duck rested on the river bank.',
  } as const;
  await assert.rejects(translateText({ ...word, contextual: true }), /This translator cannot provide study details/);
  assert.equal(plain.mock.callCount(), 0);
  assert.equal((await translateText(word)).translation, 'banque');
  assert.deepEqual(plain.mock.calls[0].arguments, ['bank']);
  assert.equal(fetched.mock.callCount(), 0, 'contextual requests do not fall back to a different maker');
});

test('the selected local AI receives the target word and its panel sentence', async (t) => {
  user(null);
  useTranslationMaker(t, { translation: 'local', aiUrl: 'https://localhost', picks: { 'translation:local': { id: 'fixture' } } });
  const sentence = 'A duck rested on the river bank.';
  const fetched = t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.equal(url, 'https://localhost/v1/chat/completions');
    const { messages, model } = JSON.parse(String(init.body));
    assert.equal(model, 'fixture');
    assert.deepEqual(messages[1], { role: 'user', content: `Target word: bank\nOriginal sentence (English): ${sentence}` });
    return Response.json({ choices: [{ message: { content: JSON.stringify({ translation: 'berge' }) } }] });
  });
  const contextual = await translateText({ kind: 'word', text: 'bank', contextual: true, source: 'en', target: 'fr', sentenceJp: sentence });
  assert.equal(contextual.translation, 'berge');
  assert.equal(fetched.mock.callCount(), 1);
});

test('a cached line translated by the phone keeps its Google Translate attribution', async (t) => {
  user(null);
  useTranslationMaker(t, { translation: 'device', translationService: 'openai' });
  const key = lineCacheKey('single', ['device', null, 'fr', 'en', 'Bonjour.']);
  setLocalLineTranslation(key, { translation: 'Hello.', googleTranslate: true });
  const start = chapterOf(line('Bonjour.', { lang: 'fr' }));
  const updated = (await translateNextLines(start, 'en', 'fr'))(start);
  assert.equal(updated.panels[0].dialogues[0].translation_en, 'Hello.');
  assert.deepEqual(updated.panels[0].dialogues[0].google_translated_languages, ['en']);
});

test('changing the model on an explicit local server bypasses the old model’s sentence cache', async (t) => {
  user(null);
  const select = useTranslationMaker(t, { translation: 'local', aiUrl: 'https://localhost', picks: { 'translation:local': { id: 'first' } } });
  const fetched = t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.equal(url, 'https://localhost/v1/chat/completions');
    const { model } = JSON.parse(String(init.body));
    return Response.json({ choices: [{ message: { content: JSON.stringify({ translation: model }) } }] });
  });
  const request = { kind: 'sentence' as const, text: '雨。', source: 'ja', target: 'en' };
  assert.equal((await translateText(request)).translation, 'first');
  assert.equal((await translateText(request)).translation, 'first');
  assert.equal(fetched.mock.callCount(), 1);
  assert.equal((await translateText(request, { refresh: true })).translation, 'first');
  assert.equal(fetched.mock.callCount(), 2, 'Translate again asks the selected maker even after a cache hit');
  select({ translation: 'local', aiUrl: 'https://localhost', picks: { 'translation:local': { id: 'second' } } });
  assert.equal((await translateText(request)).translation, 'second');
  assert.equal(fetched.mock.callCount(), 3);
});

test('a stored KanaPanel batch belongs to the same reader and the same ordered dialogue', async (t) => {
  useTranslationMaker(t, { translation: 'kanapanel' });
  const switchReader = (uid: string) => user({ uid, getIdToken: async () => 'x' });
  switchReader('saved-reader');
  const asked = t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    const { lines } = JSON.parse(String(init.body)) as { lines: string[] };
    return Response.json({ translations: lines.map((original) => 'network ' + original) });
  });

  const dialogue = ['শুধু', 'শুধু', 'মেঘ'];
  const key = lineCacheKey('batch', ['saved-reader', 'bn', 'th', dialogue]);
  ['first', 'second', 'third'].forEach((translation, index) => {
    setLocalLineTranslation(key + ':' + index, { translation });
  });
  const translate = async (originals: string[]) => {
    const chapter = chapterOf(...originals.map((original) => line(original)));
    const update = await translateNextLines(chapter, 'th', 'bn');
    return update(chapter).panels[0].dialogues.map((entry) => entry.translations?.th);
  };
  assert.deepEqual(await translate(dialogue), ['first', 'second', 'third']);
  assert.equal(asked.mock.callCount(), 0);
  const reordered = [dialogue[2], ...dialogue.slice(0, 2)];
  assert.deepEqual(await translate(reordered), reordered.map((original) => 'network ' + original));
  switchReader('other-reader');
  assert.deepEqual(await translate(dialogue), dialogue.map((original) => 'network ' + original));
  assert.equal(asked.mock.callCount(), 2);
});

test('Translate again replaces the saved KanaPanel sentence after a successful refresh', async (t) => {
  user({ uid: 'refresh-reader', getIdToken: async () => 'x' });
  useTranslationMaker(t, { translation: 'kanapanel' });
  let next = 'initial';
  const fetched = t.mock.method(globalThis, 'fetch', async () => Response.json({ translations: [next] }));
  const request = { kind: 'sentence', text: 'বাংলা', source: 'bn', target: 'th' } as const;
  assert.equal((await translateText(request)).translation, 'initial');
  next = 'refreshed';
  assert.equal((await translateText(request)).translation, 'initial');
  assert.equal((await translateText(request, { refresh: true })).translation, 'refreshed');
  assert.equal((await translateText(request)).translation, 'refreshed');
  assert.equal(fetched.mock.callCount(), 2);
});
