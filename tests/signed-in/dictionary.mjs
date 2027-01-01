// Signed-in dictionary management, contextual lookup, offline storage and saved attribution.
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import { chromium } from 'playwright-core';

const port = 3078;
const site = `http://127.0.0.1:${port}`;
const date = '2026-10-01';
const { projectId, firestoreDatabaseId } = JSON.parse(fs.readFileSync('firebase-applet-config.json', 'utf8'));
const row = {
  lang_code: 'ja',
  word: '独楽',
  forms: [{ form: 'こま', tags: ['hiragana'] }],
  senses: [{ glosses: ['a spinning top'] }],
};
const examples = [
  { source: 'en', lang: 'en', sentence: 'The books are here.', query: 'books', word: 'book', gloss: 'a work with pages', tag: 'plural' },
  { source: 'zh-Hant', lang: 'zh', sentence: '我愛電腦。', query: '電腦', word: '电脑', gloss: 'computer', tag: 'traditional' },
  { source: 'ko', lang: 'ko', sentence: '나는 먹었다.', query: '먹었다', word: '먹다', gloss: 'to eat', tag: 'past' },
  { source: 'th', lang: 'th', sentence: 'ฉันรักแมว', query: 'แมว', word: 'แมว', gloss: 'cat' },
  { source: 'ar', lang: 'ar', sentence: 'أقرأ كتاب.', query: 'كتاب', word: 'كِتَاب', gloss: 'book' },
];

fs.mkdirSync('data/processed', { recursive: true });
fs.writeFileSync('data/processed/library.json', JSON.stringify({ default_series: '', series: [] }));
const rows = [row, ...examples.map(({ lang, word, gloss, query, tag }) => ({
  lang_code: lang,
  word,
  senses: [{ glosses: [gloss] }],
  ...(tag && { forms: [{ form: query, tags: [tag] }] }),
}))];
fs.writeFileSync('data/dictionary-test.jsonl', rows.map((entry) => JSON.stringify(entry)).join('\n') + '\n');
execFileSync('node_modules/.bin/tsx', [
  'scripts/build-dictionaries.ts', date, 'data/dictionary-test.jsonl', 'data/dictionaries',
  ...rows.map((entry) => entry.lang_code),
]);
fs.writeFileSync('data/dictionary-test-fr.jsonl', JSON.stringify({
  ...row, senses: [{ glosses: ['un jouet qui tourne'] }],
}) + '\n');
execFileSync('node_modules/.bin/tsx', [
  'scripts/build-dictionaries.ts', date, 'data/dictionary-test-fr.jsonl', 'data/dictionaries', 'ja', '--target=fr',
]);

let aiCalls = 0;
const pretendGemini = http.createServer((_req, res) => {
  aiCalls += 1;
  const text = JSON.stringify({ translation: 'the toy spinning in this panel', kanji: '独楽' });
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify({ id: 'test', status: 'completed', steps: [{ type: 'model_output', content: [{ type: 'text', text }] }] }));
});
await new Promise((resolve) => pretendGemini.listen(0, '127.0.0.1', resolve));
fs.writeFileSync('.env', `GEMINI_API_KEY=server-test-key-000000000000\nGOOGLE_GEMINI_BASE_URL=http://127.0.0.1:${pretendGemini.address().port}\n`);

const server = spawn('npx', ['tsx', 'server.ts'], {
  env: {
    ...process.env,
    PORT: String(port),
    NODE_ENV: 'development',
    DISABLE_HMR: 'true',
    FIREBASE_AUTH_EMULATOR_HOST: '127.0.0.1:9099',
    VITE_FIREBASE_EMULATORS: 'true',
  },
  stdio: ['ignore', 'pipe', 'pipe'],
  detached: true,
});
let log = '';
for (const stream of [server.stdout, server.stderr]) stream.on('data', (data) => (log += data));
let browser;

try {
  for (let attempts = 0; ; attempts += 1) {
    assert.ok(attempts < 100, 'server started');
    if (await fetch(`${site}/api/health`).then((res) => res.ok, () => false)) break;
    await new Promise((resolve) => setTimeout(resolve, 150));
  }

  assert.equal((await fetch(`${site}/api/dictionaries`)).status, 401);
  assert.equal((await fetch(`${site}/api/dictionaries/ja`)).status, 401);
  browser = await chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome' });
  const context = await browser.newContext({ locale: 'en-GB' });
  await context.addInitScript(() => localStorage.setItem('test_reader', 'dictionary-offline'));
  const page = await context.newPage();
  await page.goto(`${site}/app`);
  await page.getByTestId('gate-sign-in').click();
  await page.getByTestId('account-btn').waitFor();
  await page.getByTestId('improve-no').click();

  const catalog = await page.evaluate(async () => {
    const { getFirebaseAuthHeaders } = await import('/src/firebase.ts');
    const headers = await getFirebaseAuthHeaders();
    const response = await fetch('/api/dictionaries', { headers });
    return { status: response.status, packs: await response.json() };
  });
  assert.equal(catalog.status, 200);
  assert.deepEqual(catalog.packs.map(({ source, target }) => `${source}:${target}`).sort(),
    [...rows.map(({ lang_code }) => `${lang_code}:en`), 'ja:fr'].sort());

  const options = page.getByTestId('options-window');
  const openDictionaries = async () => {
    await page.getByRole('button', { name: 'Options', exact: true }).first().click();
    await options.getByTestId('options-dictionaries').click();
  };
  const closeOptions = async () => {
    await options.getByRole('button', { name: 'Close', exact: true }).click();
    await options.waitFor({ state: 'detached' });
  };
  await openDictionaries();
  const choice = options.getByTestId('dictionary-download-choice');
  await choice.selectOption('ja');
  await options.getByTestId('dictionary-download').click();
  await options.getByTestId('dictionary-remove-ja').waitFor();
  await choice.selectOption('localized/fr/ja');
  await options.getByTestId('dictionary-download').click();
  await options.getByTestId('dictionary-remove-localized/fr/ja').waitFor();
  await closeOptions();
  console.log('ok - signed-in Options lists and downloads English and French dictionary packs');

  const online = await page.evaluate(async () => {
    const { getFirebaseAuthHeaders } = await import('/src/firebase.ts');
    const { installedDictionary } = await import('/src/utils/dictionaryClient.ts');
    const headers = await getFirebaseAuthHeaders();
    const response = await fetch('/api/translate/word', {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ word: 'こま', written: '独楽', source: 'ja', target: 'en' }),
    });
    return {
      definition: await response.json(),
      cached: response.headers.get('X-Cache'),
      installed: await installedDictionary('ja'),
    };
  });
  assert.equal(online.definition.translation, 'a spinning top');
  assert.deepEqual(online.definition.dictionary, { snapshot: date, words: ['独楽'] });
  assert.equal(online.cached, 'DICTIONARY');
  assert.equal(online.installed, true);

  const onlineExamples = await page.evaluate(async (examples) => {
    const { getFirebaseAuthHeaders } = await import('/src/firebase.ts');
    const { lineWords } = await import('/src/utils/comicLine.ts');
    const { installDictionary, installedDictionary } = await import('/src/utils/dictionaryClient.ts');
    const headers = await getFirebaseAuthHeaders();
    const results = [];
    for (const { source, sentence, query } of examples) {
      const token = lineWords({ lang: source, original_jp: sentence, spaced_kana: '', speaker_id: 'A' })
        .find((word) => word.surface === query);
      if (!token) throw new Error(`Could not find "${query}" in "${sentence}"`);
      const lookup = { word: token.kana, written: token.surface, source, target: 'en' };
      const response = await fetch('/api/translate/word', {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify(lookup),
      });
      await installDictionary(source);
      results.push({
        lookup, definition: await response.json(), cached: response.headers.get('X-Cache'),
        installed: await installedDictionary(source),
      });
    }
    return results;
  }, examples);
  for (const [index, { source, word, gloss }] of examples.entries()) {
    const result = onlineExamples[index];
    assert.equal(result.definition.translation, gloss, source);
    assert.deepEqual(result.definition.dictionary, { snapshot: date, words: [word] }, source);
    assert.equal(result.cached, 'DICTIONARY', source);
    assert.equal(result.installed, true, source);
  }
  assert.equal(aiCalls, 0);
  console.log('ok - authenticated lookup and pack download work in English, Japanese, Chinese, Korean, Thai and Arabic without Gemini');

  const localized = await page.evaluate(async () => {
    const { getFirebaseAuthHeaders } = await import('/src/firebase.ts');
    const headers = await getFirebaseAuthHeaders();
    const quota = async () => (await (await fetch('/api/upload/quota', { headers })).json()).quota;
    const before = await quota();
    const response = await fetch('/api/translate/word', {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ word: 'こま', written: '独楽', source: 'ja', target: 'fr' }),
    });
    return {
      definition: await response.json(), cache: response.headers.get('X-Cache'),
      before, after: await quota(),
    };
  });
  assert.equal(localized.definition.translation, 'un jouet qui tourne');
  assert.deepEqual(localized.definition.dictionary, { snapshot: date, words: ['独楽'], edition: 'fr' });
  assert.equal(localized.cache, 'DICTIONARY');
  assert.ok(localized.before);
  assert.deepEqual(localized.after, localized.before);
  assert.equal(aiCalls, 0);
  console.log('ok - preferred-language lookup leaves conversion credits unchanged');

  const missing = await page.evaluate(async () => {
    const { getFirebaseAuthHeaders } = await import('/src/firebase.ts');
    const headers = await getFirebaseAuthHeaders();
    const response = await fetch('/api/translate/word', {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ word: 'こま', written: '独楽', source: 'ja', target: 'de' }),
    });
    return { definition: await response.json(), cache: response.headers.get('X-Cache') };
  });
  assert.equal(missing.definition.dictionary, undefined);
  assert.notEqual(missing.cache, 'DICTIONARY');
  assert.equal(aiCalls, 1);

  const contextual = await page.evaluate(async () => {
    const { getFirebaseAuthHeaders } = await import('/src/firebase.ts');
    const headers = await getFirebaseAuthHeaders();
    const response = await fetch('/api/translate/word', {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        word: 'こま', written: '独楽', source: 'ja', target: 'en',
        contextual: true, sentenceJp: '独楽が回る。',
      }),
    });
    return response.json();
  });
  assert.equal(contextual.translation, 'the toy spinning in this panel');
  assert.equal(contextual.dictionary, undefined);
  assert.equal(aiCalls, 2);

  // The account button appears before the app has created the reader profile in Firestore.
  const { headers, uid } = await page.evaluate(async () => {
    const { auth, getFirebaseAuthHeaders } = await import('/src/firebase.ts');
    return { headers: await getFirebaseAuthHeaders(), uid: auth.currentUser.uid };
  });
  const profile = `http://127.0.0.1:8085/v1/projects/${projectId}/databases/${firestoreDatabaseId}/documents/users/${uid}`;
  for (let attempts = 0; ; attempts += 1) {
    assert.ok(attempts < 100, 'the signed-in reader profile exists');
    const response = await fetch(profile, { headers });
    if (response.ok) break;
    await new Promise((resolve) => setTimeout(resolve, 150));
  }

  const saved = await page.evaluate(async ({ definition, uid }) => {
    const { loadUserIslandPage, upsertCloudIslandItem } = await import('/src/services/firestoreService.ts');
    await upsertCloudIslandItem(uid, {
      id: 'dictionary-example', kind: 'word', kana: 'こま', originalJp: '独楽', romaji: 'koma',
      translation: definition.translation, translationLang: 'fr', dictionary: definition.dictionary, seriesTitle: '', chapterTitle: '',
    });
    return (await loadUserIslandPage(uid)).items.find((item) => item.id === 'dictionary-example');
  }, { definition: localized.definition, uid });
  assert.deepEqual(saved.dictionary, { snapshot: date, words: ['独楽'], edition: 'fr' });
  console.log('ok - contextual explanation uses Gemini and saved gloss keeps the Wiktionary credit');

  await page.goto(`${site}/app/comics`);
  await page.getByTestId('open-upload-pipeline-btn').waitFor();
  await page.evaluate(async () => { window.dictionaryTest = await import('/src/utils/dictionaryClient.ts'); });
  await context.setOffline(true);
  const offlineExamples = await page.evaluate((queries) => Promise.all(
    queries.map(({ word, written, source, target }) =>
      window.dictionaryTest.lookupDownloadedDictionary(word, written, source, target)),
  ), onlineExamples.map((example) => example.lookup));
  assert.deepEqual(offlineExamples, onlineExamples.map((example) => example.definition));
  const offline = await page.evaluate(async () => {
    const dictionary = window.dictionaryTest;
    const before = await dictionary.lookupDownloadedDictionary('こま', '独楽', 'ja', 'en');
    const french = await dictionary.lookupDownloadedDictionary('こま', '独楽', 'ja', 'fr');
    const missing = await dictionary.lookupDownloadedDictionary('こま', '独楽', 'ja', 'de');
    const other = await dictionary.lookupDownloadedDictionary('こま', '駒', 'ja', 'en');
    return { before, other, french, missing };
  });
  assert.deepEqual(offline.before, online.definition);
  assert.deepEqual(offline.french, localized.definition);
  assert.equal(offline.missing, null);
  assert.equal(offline.other, null);

  await openDictionaries();
  const removeEnglish = options.getByTestId('dictionary-remove-ja');
  await removeEnglish.press('Enter');
  await removeEnglish.waitFor({ state: 'detached' });
  assert.equal(await options.getByRole('heading', { name: 'Downloaded dictionaries' })
    .evaluate((heading) => document.activeElement === heading), true);
  await options.getByTestId('dictionary-remove-localized/fr/ja').waitFor();
  const afterRemoval = await page.evaluate(async () => {
    const dictionary = window.dictionaryTest;
    return {
      english: await dictionary.lookupDownloadedDictionary('こま', '独楽', 'ja', 'en'),
      french: await dictionary.lookupDownloadedDictionary('こま', '独楽', 'ja', 'fr'),
    };
  });
  assert.equal(afterRemoval.english, null);
  assert.deepEqual(afterRemoval.french, localized.definition);
  assert.equal(aiCalls, 2);
  console.log('ok - downloaded packs work across page loads while offline and Options removes only the chosen edition');
} catch (error) {
  console.error(log);
  throw error;
} finally {
  await browser?.close();
  process.kill(-server.pid);
  pretendGemini.close();
}
