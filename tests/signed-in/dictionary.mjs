// Signed-in dictionary management, contextual lookup, offline storage and saved attribution.
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import { chromium } from 'playwright-core';
import { closeComicFilters, openComicFilters, showFreeComics } from './freeComics.mjs';

const port = 3078;
const site = `http://127.0.0.1:${port}`;
const date = '2026-10-01';
const panelSentence = '独楽が回る。';
const contextualMeaning = 'the toy spinning in this panel';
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
let unavailableTranslation;
const pretendGemini = http.createServer(async (_req, res) => {
  aiCalls += 1;
  res.setHeader('Content-Type', 'application/json');
  if (unavailableTranslation) {
    await unavailableTranslation.promise;
    unavailableTranslation = undefined;
    res.statusCode = 402;
    res.end(JSON.stringify({ error: { message: 'Prepayment credits depleted.', code: 402 } }));
    return;
  }
  const text = JSON.stringify({ translation: contextualMeaning, kanji: '独楽' });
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

  const galleryChapterPath = '/gallery/free-lost-hat-ja/chapter.json';
  const galleryChapter = JSON.parse(fs.readFileSync(`public${galleryChapterPath}`, 'utf8'));
  Object.assign(galleryChapter.panels[0].dialogues[0], {
    original_jp: panelSentence,
    spaced_kana: 'こま が まわる。',
    romaji: 'koma ga mawaru',
    translation_en: 'The spinning top spins.',
    translations: {},
    tokens: [
      { surface: '独楽', kana: 'こま', romaji: 'koma' },
      { surface: 'が', kana: 'が', romaji: 'ga' },
      { surface: '回る', kana: 'まわる', romaji: 'mawaru' },
      { surface: '。', kana: '。', romaji: '' },
    ],
  });
  await page.route(`**${galleryChapterPath}`, (route) => route.fulfill({ json: galleryChapter }));
  await page.goto(`${site}/app/library`);
  await showFreeComics(page);
  await openComicFilters(page);
  const comicLanguage = page.getByTestId('comic-language-picker');
  await comicLanguage.selectOption('*');
  await comicLanguage.selectOption('ja');
  await closeComicFilters(page);
  await page.getByTestId('gallery-card-free-lost-hat-ja').getByRole('button').first().click();
  await page.getByTestId('gallery-guide-read').click();
  await page.getByTestId('dialogue-text').first().getByRole('button', { name: /^(独楽|こま)$/ }).click();
  const inspect = page.getByRole('dialog');
  const definition = inspect.getByTestId('inspect-translation');
  const dictionaryMeaning = definition.filter({ hasText: /^a spinning top$/ });
  await dictionaryMeaning.waitFor();
  assert.equal(await inspect.getByTestId('inspect-comic-sentence').innerText(), panelSentence);

  const explain = inspect.getByTestId('inspect-explain-in-panel');
  assert.equal(await explain.getAttribute('aria-busy'), 'false');
  const isExplanation = (request) => request.url().endsWith('/api/translate/word') &&
    request.method() === 'POST' && request.postDataJSON().contextual === true;
  const waitForExplanation = () => page.waitForResponse((reply) => isExplanation(reply.request()));
  let explanationRequests = 0;
  page.on('request', (request) => { if (isExplanation(request)) explanationRequests += 1; });
  const authMessage = 'Sign in with Google to translate uncached words.';
  await page.route('**/api/translate/word', (route) => route.fulfill({
    status: 401, json: { error: authMessage },
  }), { times: 2 });
  const rejectedToken = waitForExplanation();
  await explain.click();
  assert.equal((await rejectedToken).status(), 401);
  const signIn = inspect.getByRole('button', { name: 'Sign in with Google', exact: true });
  const authError = inspect.getByTestId('inspect-context-error').filter({ hasText: authMessage });
  await signIn.waitFor();
  await authError.waitFor();
  await dictionaryMeaning.waitFor();

  const stillRejected = waitForExplanation();
  await signIn.click();
  const unauthorized = await stillRejected;
  assert.equal(unauthorized.status(), 401);
  assert.equal(unauthorized.request().postDataJSON().sentenceJp, panelSentence);
  await signIn.waitFor();
  await authError.waitFor();
  await assert.rejects(page.waitForRequest(isExplanation, { timeout: 500 }), /Timeout/);
  assert.equal(explanationRequests, 2);

  unavailableTranslation = Promise.withResolvers();
  const failure = waitForExplanation();
  await signIn.click();
  try {
    await inspect.getByText('Translating...', { exact: true }).waitFor();
    assert.equal(await explain.getAttribute('aria-busy'), 'true');
    assert.equal(await explain.isDisabled(), true);
    assert.ok(await dictionaryMeaning.isVisible(), 'the definition stays visible while the explanation loads');
  } finally {
    unavailableTranslation.resolve();
  }
  const failed = await failure;
  assert.equal(failed.status(), 503);
  assert.equal(failed.request().postDataJSON().sentenceJp, panelSentence);
  const notice = inspect.getByTestId('inspect-context-error');
  await notice.filter({ hasText: /^The translation service is not available\.$/ }).waitFor();
  await dictionaryMeaning.waitFor();
  assert.equal(await explain.getAttribute('aria-busy'), 'false');

  const retry = waitForExplanation();
  await explain.click();
  const explained = await retry;
  assert.equal(explained.status(), 200);
  assert.equal(explained.request().postDataJSON().sentenceJp, panelSentence);
  assert.equal((await explained.json()).dictionary, undefined);
  await definition.filter({ hasText: contextualMeaning }).waitFor();
  await notice.waitFor({ state: 'detached' });
  await page.keyboard.press('Escape');
  await inspect.waitFor({ state: 'detached' });
  assert.equal(explanationRequests, 4);
  assert.equal(aiCalls, 3);
  console.log('ok - Explain in this panel resumes after sign-in, reports an outage, and retries with the offline definition still visible');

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
  assert.equal(await options.getByRole('heading', { name: 'On this device' })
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
  assert.equal(aiCalls, 3);
  console.log('ok - downloaded packs work across page loads while offline and Options removes only the chosen edition');
} catch (error) {
  console.error(log);
  throw error;
} finally {
  unavailableTranslation?.resolve();
  await browser?.close();
  process.kill(-server.pid);
  pretendGemini.close();
}
