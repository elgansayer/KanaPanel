import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { auth } from '../firebase.ts';
import type { ChapterData, DialogueEntry } from '../types/reader';
import { setLocalLineTranslation } from './localLineCache';
import { loadMakers } from './makers';
import { SignInNeeded, translateNextLines, translateText, untranslatedLanguages } from './translateClient';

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

test('a downloaded browser model translates offline and the saved line works after the model goes missing', async (t) => {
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
  user({ getIdToken: async () => 'x' });
  await assert.rejects(translateNextLines(saved, 'ar', 'th'), /Check your connection/);
  assert.equal(fetched.mock.callCount(), 1, 'an explicit KanaPanel choice does not use a cached device translation');
});

test('a cached line translated by the phone keeps its Google Translate attribution', async (t) => {
  useTranslationMaker(t, { translation: 'device', translationService: 'openai' });
  setLocalLineTranslation('device|translation:gemini|fr>en|Bonjour.', { translation: 'Hello.', googleTranslate: true });
  const start = chapterOf(line('Bonjour.', { lang: 'fr' }));
  const updated = (await translateNextLines(start, 'en', 'fr'))(start);
  assert.equal(updated.panels[0].dialogues[0].translation_en, 'Hello.');
  assert.deepEqual(updated.panels[0].dialogues[0].google_translated_languages, ['en']);
});

test('changing the model on an explicit local server bypasses the old model’s sentence cache', async (t) => {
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
  assert.equal((await translateText(request, true)).translation, 'first');
  assert.equal(fetched.mock.callCount(), 2, 'Translate again asks the selected maker even after a cache hit');
  select({ translation: 'local', aiUrl: 'https://localhost', picks: { 'translation:local': { id: 'second' } } });
  assert.equal((await translateText(request)).translation, 'second');
  assert.equal(fetched.mock.callCount(), 3);
});
