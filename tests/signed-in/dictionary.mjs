// Signed-in dictionary download, contextual lookup, offline storage and saved attribution.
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

fs.mkdirSync('data/processed', { recursive: true });
fs.writeFileSync('data/processed/library.json', JSON.stringify({ default_series: '', series: [] }));
fs.writeFileSync('data/dictionary-test.jsonl', JSON.stringify(row) + '\n');
execFileSync('node_modules/.bin/tsx', ['scripts/build-dictionaries.ts', date, 'data/dictionary-test.jsonl', 'data/dictionaries', 'ja']);
fs.writeFileSync('data/dictionary-test-fr.jsonl', JSON.stringify({
  ...row, senses: [{ glosses: ['un jouet qui tourne'] }],
}) + '\n');
execFileSync('node_modules/.bin/tsx', [
  'scripts/build-dictionaries.ts', date, 'data/dictionary-test-fr.jsonl', 'data/dictionaries', 'ja', '--target=fr',
]);

let aiCalls = 0;
const pretendGemini = http.createServer(async (req, res) => {
  aiCalls += 1;
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const { input } = JSON.parse(Buffer.concat(chunks).toString());
  let reply = { translation: 'the toy spinning in this panel', kanji: '独楽' };
  if (input.startsWith('[')) reply = { translations: JSON.parse(input).map((line, index) => `${index + 1}. ${line}`) };
  else if (input.startsWith('{')) reply = { pronunciation: JSON.parse(input).context };
  else if (input.includes('played by the bank')) reply = { translation: 'river shore' };
  else if (input.includes('worked at the bank')) reply = { translation: 'financial institution' };
  if (input.includes('bank') || input.startsWith('[') || input.startsWith('{')) {
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  const text = JSON.stringify(reply);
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

  assert.equal((await fetch(`${site}/api/dictionaries/ja`)).status, 401);
  browser = await chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome' });
  const context = await browser.newContext({ locale: 'en-GB' });
  await context.addInitScript(() => localStorage.setItem('test_reader', 'dictionary-offline'));
  const page = await context.newPage();
  await page.goto(`${site}/app`);
  await page.getByTestId('gate-sign-in').click();
  await page.getByTestId('account-btn').waitFor();

  const online = await page.evaluate(async () => {
    const { getFirebaseAuthHeaders } = await import('/src/firebase.ts');
    const { installDictionary, installedDictionary } = await import('/src/utils/dictionaryClient.ts');
    const headers = await getFirebaseAuthHeaders();
    const response = await fetch('/api/translate/word', {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ word: 'こま', written: '独楽', source: 'ja', target: 'en' }),
    });
    await installDictionary('ja');
    return {
      definition: await response.json(),
      cached: response.headers.get('X-Cache'),
      installed: await installedDictionary('ja'),
    };
  });
  assert.equal(online.definition.translation, 'a spinning top');
  assert.equal(online.cached, 'DICTIONARY');
  assert.equal(online.installed, true);
  assert.equal(aiCalls, 0);
  console.log('ok - authenticated lookup and pack download use no Gemini calls');

  const localized = await page.evaluate(async () => {
    const { getFirebaseAuthHeaders } = await import('/src/firebase.ts');
    const { installDictionary } = await import('/src/utils/dictionaryClient.ts');
    const headers = await getFirebaseAuthHeaders();
    const quota = async () => (await (await fetch('/api/upload/quota', { headers })).json()).quota;
    const before = await quota();
    const response = await fetch('/api/translate/word', {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ word: 'こま', written: '独楽', source: 'ja', target: 'fr' }),
    });
    await installDictionary('ja', 'fr');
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
  const offline = await page.evaluate(async () => {
    const dictionary = window.dictionaryTest;
    const before = await dictionary.lookupDownloadedDictionary('こま', '独楽', 'ja', 'en');
    const french = await dictionary.lookupDownloadedDictionary('こま', '独楽', 'ja', 'fr');
    const missing = await dictionary.lookupDownloadedDictionary('こま', '独楽', 'ja', 'de');
    const other = await dictionary.lookupDownloadedDictionary('こま', '駒', 'ja', 'en');
    await dictionary.removeDictionary('ja');
    const after = await dictionary.lookupDownloadedDictionary('こま', '独楽', 'ja', 'en');
    const frenchAfter = await dictionary.lookupDownloadedDictionary('こま', '独楽', 'ja', 'fr');
    return { before, other, after, french, missing, frenchAfter };
  });
  assert.deepEqual(offline.before, online.definition);
  assert.deepEqual(offline.french, localized.definition);
  assert.deepEqual(offline.frenchAfter, localized.definition);
  assert.equal(offline.missing, null);
  assert.equal(offline.other, null);
  assert.equal(offline.after, null);
  assert.equal(aiCalls, 2);
  console.log('ok - downloaded pack works across page loads while offline and can be removed');

  const ask = async (route, data) => {
    const response = await fetch(`${site}/api/translate/${route}`, {
      method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(data),
    });
    assert.equal(response.status, 200);
    return response.json();
  };
  const word = { source: 'en', target: 'fr', word: 'bank' };
  const river = { ...word, sentenceJp: 'They played by the bank.' };
  const financial = { ...word, sentenceJp: 'They worked at the bank.' };
  const answers = await Promise.all([ask('word', river), ask('word', financial), ask('word', river)]);
  assert.deepEqual(answers.map(({ translation }) => translation), ['river shore', 'financial institution', 'river shore']);
  assert.equal(aiCalls, 4, 'the same contextual word uses one call and a different sentence uses another');
  await ask('word', word);
  await ask('word', word);
  assert.equal(aiCalls, 5, 'context-free word cache does not contain a contextual answer');

  const study = { kind: 'sentence', text: 'A bank.', source: 'en', target: 'fr' };
  const riverStudy = { ...study, context: river.sentenceJp };
  const financialStudy = { ...study, context: financial.sentenceJp };
  const guides = await Promise.all([ask('study', riverStudy), ask('study', financialStudy), ask('study', riverStudy)]);
  assert.deepEqual(guides.map(({ pronunciation }) => pronunciation), [river.sentenceJp, financial.sentenceJp, river.sentenceJp]);
  assert.equal(aiCalls, 7, 'study prompts are shared only when their context matches');

  const lines = { source: 'en', target: 'fr', lines: ['Yes.', 'A bank?', 'Yes.'] };
  const batchAnswers = await Promise.all([ask('lines', lines), ask('lines', lines)]);
  for (const answer of [...batchAnswers, await ask('lines', lines)]) {
    assert.deepEqual(answer.translations, ['1. Yes.', '2. A bank?', '3. Yes.']);
  }
  assert.equal(aiCalls, 8, 'identical batches share a call and preserve repeated positions in the cache');
  console.log('ok - concurrent translation only shares matching context and preserves line order');
} catch (error) {
  console.error(log);
  throw error;
} finally {
  await browser?.close();
  process.kill(-server.pid);
  pretendGemini.close();
}
