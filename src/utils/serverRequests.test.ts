import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import net, { type AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import express from 'express';
import multer from 'multer';
import sharp from 'sharp';
import { forwardAsyncErrors, sendError } from './asyncRoutes.ts';
import { CloudCreditLedger, creditAccountId } from './cloudCredits.ts';
import { prepareUploadTempDir, uploadTempDiskStorage } from './uploadLimits.ts';
import { beginUploadReceipt, finishUploadReceipt, uploadOperationKey } from './uploadReceipt.ts';
import { createUploadStore, loadOrCreateSecret } from './uploadStore.ts';

const { projectId } = JSON.parse(fs.readFileSync('firebase-applet-config.json', 'utf8')) as { projectId: string };

// The server keeps its data next to its code, so it runs from a copy.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kanapanel-server-'));
let site = '';
let log = '';
let server: ReturnType<typeof spawn>;
const interruptedUpload = { reader: 'interrupted-upload', slug: 'interrupted-comic', token: 'f'.repeat(32) };
const completedUpload = { reader: 'completed-upload', slug: 'completed-comic', token: 'e'.repeat(32) };
const completedResult = { chapterCount: 1 };
const previouslyFailedPage = '/sample/page_001.webp';

// Pretend Gemini: finds one panel with one bubble, unless the page has the `unreadable` shade of grey, and
// "translates" lines by putting the reader's language before them.
let geminiCalls = 0;
let geminiPrepaymentDepleted = false;
let pagesRead = 0;
let textCorrections = 0;
let unreadable = -1;
let linesAsked: string[][] = [];
let ocrTranslationFields: boolean[] = [];
const gemini = http.createServer(async (req, res) => {
  geminiCalls += 1;
  let body = '';
  for await (const chunk of req) body += chunk;
  res.setHeader('Content-Type', 'application/json');
  if (geminiPrepaymentDepleted) {
    res.statusCode = 402;
    res.end(JSON.stringify({ error: { message: 'Prepayment credits depleted.', code: 402 } }));
    return;
  }
  const answer = (value: unknown) =>
    res.end(JSON.stringify({ id: 'x', status: 'completed', steps: [{ type: 'model_output', content: [{ type: 'text', text: JSON.stringify(value) }] }] }));
  const into = /natural, concise (\w+)/i.exec(body)?.[1];
  if (!body.includes('image/jpeg')) {
    const { input } = JSON.parse(body) as { input: string };
    if (body.includes('OCR correction from text-only context')) {
      const entries = JSON.parse(/Input: (\[.*\])\s*$/s.exec(input)?.[1] ?? '[]') as Array<{ id: string; originalText: string }>;
      textCorrections += 1;
      answer({ corrections: entries.map(({ id, originalText }) => ({ id, text: originalText === '猫か' ? '猫も' : originalText })) });
      return;
    }
    if (input.startsWith('Target word: bank') || input.startsWith('{')) {
      await new Promise((resolve) => setTimeout(resolve, 150));
      if (input.startsWith('{')) answer({ pronunciation: JSON.parse(input).context });
      else if (input.includes('played by the bank')) answer({ translation: 'river shore' });
      else if (input.includes('worked at the bank')) answer({ translation: 'financial institution' });
      else answer({ translation: 'bank' });
      return;
    }
    const lines = JSON.parse(input) as string[];
    linesAsked.push(lines);
    if (lines[0] === lines[2]) {
      await new Promise((resolve) => setTimeout(resolve, 150));
      answer({ translations: lines.map((line, index) => `${into} ${index + 1}: ${line}`) });
      return;
    }
    // One line is lost, as an AI sometimes does
    answer({ translations: lines.filter((line) => line !== 'lost').map((line) => `${into}: ${line}`) });
    return;
  }
  const image = Buffer.from(/"data":\s*"([^"]+)"/.exec(body)?.[1] ?? '', 'base64');
  const [{ mean }] = (await sharp(image).stats()).channels;
  if (Math.abs(mean - unreadable) < 5) {
    res.statusCode = 400;
    res.end('{"error":{"message":"no"}}');
    return;
  }
  pagesRead += 1;
  const { response_format } = JSON.parse(body);
  ocrTranslationFields.push(Object.hasOwn(response_format.schema.properties.dialogues.items.properties, 'translation'));
  answer({
    reading_direction: 'rtl',
    panels: [{ box_2d: [0, 0, 1000, 1000] }],
    dialogues: [{ speaker_id: 'A', language: 'ja', text: '猫', reading: 'ねこ', romanization: 'neko', translation: `${into} cat`, box_2d: [100, 100, 200, 200] }],
  });
});

before(async () => {
  for (const name of ['server.ts', 'src', 'public', 'site', 'index.html', 'vite.config.ts', 'tsconfig.json', 'package.json', 'firebase-applet-config.json']) {
    fs.cpSync(name, path.join(dir, name), { recursive: true });
  }
  fs.symlinkSync(path.resolve('node_modules'), path.join(dir, 'node_modules'));
  const billing = path.join(dir, 'data/billing');
  const secret = loadOrCreateSecret(path.join(billing, 'account-secret'));
  const uploadSecret = loadOrCreateSecret(path.join(dir, 'data/private/upload-secret'));
  const ledger = new CloudCreditLedger(path.join(billing, 'cloud_credits.json'));
  const store = createUploadStore(path.join(dir, 'data/uploads'), uploadSecret, path.join(dir, 'data/cache/panels'), path.join(dir, 'data/private/uploaders'));
  for (const fixture of [interruptedUpload, completedUpload]) {
    const location = store.locate(`uid-${fixture.reader}`, fixture.slug);
    const directory = store.dirOf(location);
    fs.mkdirSync(directory, { recursive: true });
    const key = uploadOperationKey(fixture.token, 'ai');
    await beginUploadReceipt(directory, key);
    const id = `upload:${location.userKey}:${location.seriesKey}:${key}`;
    const accountId = creditAccountId(fixture.reader, secret);
    if (fixture === interruptedUpload) {
      ledger.reserveCredit(accountId);
      ledger.grantPurchasedCredits({ uid: accountId, packId: 'pack_2', paymentRef: 'test-interrupted', provider: 'stripe' });
    }
    assert.equal(ledger.reserveUploadCredit(accountId, id, false).ok, true);
    fs.writeFileSync(path.join(directory, 'manifest.json'), '{}');
    if (fixture === completedUpload) await finishUploadReceipt(directory, key, completedResult, [previouslyFailedPage]);
  }
  await new Promise<void>((resolve) => gemini.listen(0, '127.0.0.1', resolve));
  const probe = net.createServer();
  await new Promise<void>((resolve) => probe.listen(0, '127.0.0.1', resolve));
  const { port } = probe.address() as AddressInfo;
  await new Promise((resolve) => probe.close(resolve));
  site = `http://127.0.0.1:${port}`;
  server = spawn(process.execPath, ['--import', 'tsx', 'server.ts'], {
    cwd: dir,
    // The pretend sign-in of the Firebase emulator is accepted, but no emulator is needed.
    env: {
      ...process.env,
      PORT: String(port),
      NODE_ENV: 'test',
      DISABLE_HMR: 'true',
      KANAPANEL_BACKGROUND_OCR: '0',
      GEMINI_API_KEY: 'server-test-key-000000000000',
      GOOGLE_GEMINI_BASE_URL: `http://127.0.0.1:${(gemini.address() as AddressInfo).port}`,
      FIREBASE_AUTH_EMULATOR_HOST: 'unused',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  for (const stream of [server.stdout, server.stderr]) stream?.on('data', (d) => (log += d));
  for (let i = 0; !(await fetch(`${site}/api/health`).then((r) => r.ok, () => false)); i += 1) {
    assert.ok(i < 300 && server.exitCode === null, `the server did not start:\n${log}`);
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
});

after(() => {
  server?.kill('SIGKILL');
  gemini.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

const signedIn = (googleId = '1') => {
  const claims = { aud: projectId, sub: `uid-${googleId}`, firebase: { sign_in_provider: 'google.com', identities: { 'google.com': [googleId] } } };
  return { Authorization: `Bearer e30.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.` };
};
const post = async (route: string, body: unknown, googleId?: string) => {
  const isForm = body instanceof FormData;
  const res = await fetch(site + route, {
    method: 'POST',
    headers: { ...signedIn(googleId), ...(isForm ? {} : { 'Content-Type': 'application/json' }) },
    body: isForm ? body : JSON.stringify(body),
  });
  return { status: res.status, body: (await res.json()) as Record<string, any> };
};
const upload = (files: Array<[string, unknown]>, googleId?: string, replace?: boolean) => {
  const form = new FormData();
  form.append('seriesSlug', 'my-comic');
  form.append('relativePaths', JSON.stringify(files.map(([name]) => name)));
  if (replace !== undefined) form.append('replaceChapters', String(replace));
  for (const [name, data] of files) {
    form.append('files', new Blob([Buffer.isBuffer(data) ? new Uint8Array(data) : JSON.stringify(data)]), name.split('/').at(-1));
  }
  return post('/api/upload/processed', form, googleId);
};

test('requests that used to end the server are refused', async () => {
  assert.deepEqual(await post('/api/panels/split-chapter', { panels: [null] }), {
    status: 400,
    body: { error: 'Every panel must be an object.' },
  });
  const manyPages = Array.from({ length: 601 }, (_, i) => ({ image_url: '/data/processed/missing.webp', page_number: i + 1 }));
  assert.deepEqual(await post('/api/panels/split-chapter', { panels: manyPages, useAi: false }), {
    status: 502,
    body: { error: 'The page images could not be loaded. Please try again.' },
  });
  const chapter = (panels: unknown[]) => ({ chapter_id: 'chapter_0001', panels });
  assert.equal((await upload([['data.json', chapter([null])]])).status, 400);
  assert.equal((await upload([['data.json', chapter(Array(2001).fill({}))]])).status, 400);
  assert.equal((await upload([[`${'a'.repeat(300)}.json`, chapter([{}])]])).status, 400);
  assert.equal((await upload([['data.json', chapter([{ image_url: 'https://example.com/a.webp' }])]])).status, 200);
  assert.equal((await fetch(`${site}/api/health`)).status, 200, `the server ended:\n${log}`);
});

test('volume uploads remain separate and an existing chapter cannot be replaced without confirmation', async () => {
  const chapter = (volume: number, title: string) => ({
    chapter_id: `chapter_0001_v000${volume}`, chapter_number: 1, title,
    panels: [{ image_url: 'https://example.com/a.webp' }],
  });
  const save = (value: ReturnType<typeof chapter>, replace?: boolean) => upload([[value.chapter_id + '/data.json', value]], 'volume', replace);
  const recognized = { ...chapter(1, 'Original'), local_ocr: true, panel_split_mode: 'none' };
  const first = await save(recognized);
  assert.equal(first.status, 200);
  assert.equal(first.body.chapters[0].local_ocr, true);
  assert.equal(first.body.chapters[0].panel_split_mode, 'none');
  const twoVolumes = await save(chapter(2, 'Second volume'));
  assert.equal(twoVolumes.status, 200);
  assert.deepEqual(twoVolumes.body.manifest.chapters.map((item: { title: string }) => item.title), ['Original', 'Second volume']);
  const refused = await save(chapter(1, 'Accidental replacement'));
  assert.deepEqual([refused.status, refused.body.code], [409, 'CHAPTER_EXISTS']);
  const replaced = await save(chapter(1, 'Confirmed replacement'), true);
  assert.equal(replaced.status, 200);
  assert.deepEqual(replaced.body.manifest.chapters.map((item: { title: string }) => item.title), ['Confirmed replacement', 'Second volume']);
});

test('confirmed append preserves existing chapters and recovery remains private to the operation', async () => {
  const seriesSlug = 'append-test';
  const initialToken = 'a'.repeat(32);
  const appendToken = 'b'.repeat(32);
  const author = 'append-owner';
  const stranger = 'append-other';
  const page = await sharp({ create: { width: 100, height: 150, channels: 3, background: '#eee' } }).webp().toBuffer();
  function save(id: number, title: string, token: string, owner: string, append: boolean, replace = false) {
    const chapterId = `chapter_000${id}`;
    const form = new FormData();
    form.set('seriesSlug', seriesSlug);
    form.set('englishTitle', append ? 'Wrong title' : 'Original English title');
    form.set('japaneseTitle', append ? 'Wrong original title' : 'Original title');
    form.set('startUrl', append ? 'https://example.com/other' : 'https://example.com/original');
    form.set('operationToken', token);
    form.set(append ? 'appendToExisting' : 'createOnly', '1');
    form.set('replaceChapters', String(replace));
    form.set('relativePaths', JSON.stringify([`${chapterId}/data.json`, `${chapterId}/panel.webp`]));
    form.append('files', new Blob([JSON.stringify({
      chapter_id: chapterId, chapter_number: id, title, panels: [{ image_url: 'panel.webp' }],
    })]), 'data.json');
    form.append('files', new Blob([new Uint8Array(page)]), 'panel.webp');
    return post('/api/upload/processed', form, owner);
  }
  const recover = (token: string, owner: string) =>
    post('/api/upload/result', { seriesSlug, operationToken: token, kind: 'processed' }, owner);
  const original = await save(1, 'Earlier chapter', initialToken, author, false);
  assert.equal(original.status, 200);
  assert.equal((await save(2, 'Another account', appendToken, stranger, true)).status, 404);
  assert.equal((await save(1, 'Would replace earlier pages', appendToken, author, true, true)).status, 400);
  const appended = await save(2, 'New chapter', appendToken, author, true);
  assert.equal(appended.status, 200);
  assert.deepEqual(appended.body.manifest.chapters.map((item: { title: string }) => item.title), ['Earlier chapter', 'New chapter']);
  const read = (url: string, reader: string) => fetch(site + url, { headers: signedIn(reader) });
  assert.deepEqual(await (await read(original.body.manifestUrl, stranger)).json(), original.body.manifest);
  const { chapters: originalChapters, ...originalMetadata } = original.body.manifest;
  const { chapters: appendedChapters, ...appendedMetadata } = appended.body.manifest;
  assert.deepEqual(appendedMetadata, originalMetadata);
  assert.deepEqual(appendedChapters[0], originalChapters[0]);
  const incoming = appended.body.chapters[0];
  const ownedChapter = await read(incoming.data_url, author);
  assert.equal(ownedChapter.status, 200);
  assert.match(ownedChapter.headers.get('cache-control') ?? '', /\bno-store\b/);
  assert.equal((await read(incoming.data_url, stranger)).status, 403);
  assert.equal((await read(incoming.panels[0].image_url.replace('/private-chapters/', '/%70rivate-chapters/'), stranger)).status, 403);
  assert.deepEqual(Buffer.from(await (await read(incoming.panels[0].image_url, author)).arrayBuffer()), page);
  assert.equal((await post('/api/panels/split-chapter', { panels: incoming.panels }, stranger)).status, 403);
  assert.deepEqual(await recover(appendToken, author), appended);
  assert.deepEqual(await save(2, 'New chapter', appendToken, author, true), appended);
  assert.equal((await recover(appendToken, stranger)).status, 404);
  assert.equal((await recover('c'.repeat(32), author)).status, 404);
  assert.deepEqual(await recover(initialToken, author), original);
  assert.equal((await save(2, 'Accidental overwrite', 'd'.repeat(32), author, true)).status, 409);
  const alternativeConversion = new FormData();
  alternativeConversion.set('seriesSlug', seriesSlug);
  alternativeConversion.set('englishTitle', 'Private append');
  alternativeConversion.set('chapterNumber', '2');
  alternativeConversion.set('replaceChapters', 'true');
  alternativeConversion.append('files', new Blob([new Uint8Array(page)]), 'panel.webp');
  const refused = await post('/api/upload/cloud-ocr', alternativeConversion, author);
  assert.deepEqual([refused.status, refused.body.code], [409, 'CHAPTER_EXISTS']);
  const third = await save(3, 'Another new chapter', 'e'.repeat(32), author, true);
  assert.deepEqual(third.body.manifest.chapters.map((item: { title: string }) => item.title), ['Earlier chapter', 'New chapter', 'Another new chapter']);
});

test('local reprocess saves valid panels and leaves the chapter untouched when the batch is rejected', async () => {
  const reader = 'local-reprocess';
  const chapterId = 'chapter_0001';
  const initialPanels = [{ panel_id: 'p1', image_url: '/data/page.webp', dialogues: [] }];
  const created = await upload([[`${chapterId}/data.json`, {
    chapter_id: chapterId, chapter_number: 1, title: 'Local', panels: initialPanels,
  }]], reader);
  assert.equal(created.status, 200);
  const manifestUrl = created.body.manifestUrl as string;
  const dataUrl = created.body.chapters[0].data_url as string;
  const readPanels = async () => {
    const response = await fetch(site + dataUrl, { headers: signedIn(reader) });
    assert.equal(response.status, 200);
    return ((await response.json()) as { panels: unknown[] }).panels;
  };
  const reprocess = (chapters: unknown[]) =>
    post('/api/series/reprocess-upload-local', { seriesSlug: 'my-comic', manifestUrl, chapters }, reader);

  const savedPanels = [{
    panel_id: 'p2', image_url: '/data/page.webp',
    dialogues: [{ speaker_id: 'ocr_1', original_jp: '猫', spaced_kana: '猫', bbox: [100, 100, 200, 200] }],
  }];
  const saved = await reprocess([{ chapter_id: chapterId, panels: savedPanels, panel_split_mode: 'gutter' }]);
  assert.deepEqual([saved.status, saved.body.chapters], [200, 1]);
  assert.deepEqual(await readPanels(), savedPanels);
  const manifest = await (await fetch(site + manifestUrl, { headers: signedIn(reader) })).json();
  assert.deepEqual(manifest.chapters[0].panel_count, 1);
  assert.equal(manifest.chapters[0].has_spaced_kana, true);

  const replacement = [{ panel_id: 'p3', image_url: '/data/page.webp', dialogues: [] }];
  const duplicate = await reprocess([
    { chapter_id: chapterId, panels: replacement },
    { chapter_id: ` ${chapterId} `, panels: savedPanels },
  ]);
  assert.deepEqual([duplicate.status, duplicate.body.error], [400, 'Fix the missing or duplicate pages before adding this comic.']);
  assert.deepEqual(await readPanels(), savedPanels, 'a rejected batch must not write an earlier chapter');

  const huge = await reprocess([{ chapter_id: chapterId, panels: Array.from({ length: 2001 }, () => ({ panel_id: 'p' })) }]);
  assert.equal(huge.status, 400);
  assert.deepEqual(await readPanels(), savedPanels);
});

test('reprocess endpoints bound request bodies before parsing unbounded uploads', async () => {
  const oversized = await fetch(site + '/api/series/reprocess-upload', {
    method: 'POST',
    headers: { ...signedIn('body-limit'), 'Content-Type': 'application/json' },
    body: JSON.stringify({ seriesSlug: 'my-comic', manifestUrl: '/data/uploads/x/y/manifest.json', padding: 'x'.repeat(40 * 1024) }),
  });
  assert.equal(oversized.status, 413);
  await oversized.text();
  assert.equal((await fetch(`${site}/api/health`)).status, 200);
});

test('the panel cutter accepts large chapters after checking sign-in', async () => {
  const route = '/api/panels/split-chapter';
  const panels = Array.from({ length: 2001 }, (_, i) => ({
    page_number: i + 1,
    is_panel_cut: true,
    dialogues: [{ original_jp: '猫'.repeat(100) }],
  }));
  const chapter = { panels, useAi: false };
  const requestBody = JSON.stringify(chapter);
  assert.ok(Buffer.byteLength(requestBody) > 512 * 1024);

  const anonymous = await fetch(site + route, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: requestBody,
  });
  assert.equal(anonymous.status, 401);
  await anonymous.json();

  const cut = await post(route, chapter);
  assert.equal(cut.status, 200);
  assert.deepEqual(cut.body.panels, panels);
});

test('an account of anything but Google is refused', async () => {
  const headers = { Authorization: signedIn().Authorization.replace(/\.[^.]+\./, `.${Buffer.from(JSON.stringify({ aud: projectId, sub: 'x', firebase: { sign_in_provider: 'password' } })).toString('base64url')}.`) };
  assert.equal((await fetch(`${site}/api/upload/quota`, { headers })).status, 401);
  assert.equal((await fetch(`${site}/api/upload/quota`, { headers: signedIn() })).status, 200);
  assert.equal(fs.statSync(path.join(dir, 'data/billing/account-secret')).mode & 0o777, 0o600);
});

test('one credit reads a chapter once, and only its unread pages again', async () => {
  const pages = await Promise.all(
    [250, 200, 150].map((grey) =>
      sharp({ create: { width: 300, height: 400, channels: 3, background: { r: grey, g: grey, b: grey } } }).webp().toBuffer()
    )
  );
  const names = pages.map((_, i) => `page_${i + 1}.webp`);
  const data = { chapter_id: 'chapter_0001', panels: names.map((name, i) => ({ image_url: name, page_number: i + 1 })) };
  const saved = await upload([['data.json', data], ...names.map((name, i): [string, unknown] => [name, pages[i]])], 'reader');
  assert.equal(saved.status, 200);
  const cut = (panels: unknown[], googleId = 'reader', chapterId = 'chapter_0001') =>
    post('/api/panels/split-chapter', { seriesSlug: 'my-comic', chapterId, panels, useAi: true }, googleId);
  const panels = saved.body.chapters[0].panels as Array<{ image_url: string }>;

  unreadable = 200;
  const first = await cut(panels.slice(0, 2));
  assert.deepEqual([first.status, first.body.aiFailedPages, first.body.notice, pagesRead], [200, 1, undefined, 1]);
  // The same chapter name does not make other pages free
  const other = await cut(panels.slice(2));
  assert.match(other.body.notice, /free AI conversion/);
  assert.equal(pagesRead, 1);

  unreadable = -1;
  const again = await cut(first.body.panels);
  assert.deepEqual([again.body.aiFailedPages, again.body.notice, pagesRead], [0, undefined, 2], 'only the unread page is read');
  assert.ok(again.body.panels.every((p: { dialogues: unknown[] }) => p.dialogues.length === 1));
  assert.equal(again.body.panels[0].dialogues[0].translation_en, 'English cat', 'apps before 1.3.0 do not say a language');
  assert.match((await cut(first.body.panels, 'reader', 'chapter_0002')).body.notice, /free AI conversion/);

  // Someone else who opens this comic never writes into its folder, and does not get this reader's result
  const [, , , userKey] = panels[0].image_url.split('/');
  const stranger = await cut(panels.slice(0, 2), 'stranger');
  assert.deepEqual([stranger.body.cached, stranger.body.aiFailedPages], [false, 0]);
  const folders = fs.readdirSync(path.join(dir, 'data/cache/panels'));
  assert.ok(folders.length === 1 && folders[0] !== userKey);
});

test('a comic is read into the language of the reader', async () => {
  const page = await sharp({ create: { width: 300, height: 400, channels: 3, background: '#446688' } }).png().toBuffer();
  const form = new FormData();
  for (const [name, value] of Object.entries({ seriesSlug: 'thai-reader', englishTitle: 'Cat', chapterNumber: '1', language: 'th' })) form.append(name, value);
  form.append('files', new Blob([new Uint8Array(page)], { type: 'image/png' }), 'page.png');
  const { status, body } = await post('/api/upload/cloud-ocr', form, 'thai');
  assert.equal(status, 200, JSON.stringify(body));
  const [line] = body.chapters[0].panels[0].dialogues;
  assert.deepEqual([line.original_jp, line.translation_en, line.translations], ['猫', '', { th: 'Thai cat' }]);
  const chapterPath = body.chapters[0].data_url;
  const chapterAsset = await fetch(site + chapterPath, { headers: signedIn('thai') });
  assert.equal(chapterAsset.status, 200);
  const chapter = await chapterAsset.json();
  assert.equal('tag_confidence' in chapter || 'tag_suggestions' in chapter, false);
});

test('failed confirmed AI replacement preserves the original pages and chapter metadata', async () => {
  const page = (grey: number) =>
    sharp({ create: { width: 300, height: 400, channels: 3, background: { r: grey, g: grey, b: grey } } }).webp().toBuffer();
  const original = await page(228);
  const chapterId = 'chapter_0001_v0001';
  const stored = await upload([
    [`${chapterId}/page_001.webp`, original],
    [`${chapterId}/data.json`, {
      chapter_id: chapterId, chapter_number: 1, title: 'Original',
      panels: [{ image_url: 'page_001.webp', page_number: 1, panel_index: 1 }],
    }],
  ], 'replacement');
  assert.equal(stored.status, 200);
  const fileAt = async (url: string) => {
    const result = await fetch(site + url, { headers: signedIn('replacement') });
    assert.equal(result.status, 200);
    return Buffer.from(await result.arrayBuffer());
  };
  const baseline = await fileAt(stored.body.manifestUrl);
  const before = await fileAt(stored.body.chapters[0].data_url);
  const imageUrl = stored.body.chapters[0].panels[0].image_url;
  assert.deepEqual(await fileAt(imageUrl), original);
  const form = new FormData();
  for (const [name, value] of Object.entries({
    seriesSlug: 'my-comic', englishTitle: 'New title', chapterNumber: '1', volume: '1', replaceChapters: 'true',
  })) form.set(name, value);
  form.append('files', new Blob([new Uint8Array(await page(65))]), 'page.webp');
  unreadable = 65;
  try {
    const response = await post('/api/upload/cloud-ocr', form, 'replacement');
    assert.equal(response.status, 502, JSON.stringify(response.body));
    assert.deepEqual(await fileAt(stored.body.manifestUrl), baseline);
    assert.deepEqual(await fileAt(stored.body.chapters[0].data_url), before);
    assert.deepEqual(await fileAt(imageUrl), original);
  } finally {
    unreadable = -1;
  }
});

test('local OCR fallback reads only the selected blank pages and preserves their page numbers', async () => {
  const page2 = await sharp({ create: { width: 300, height: 400, channels: 3, background: '#446688' } }).png().toBuffer();
  const page5 = await sharp({ create: { width: 300, height: 400, channels: 3, background: '#884422' } }).png().toBuffer();
  const before = pagesRead;
  const form = new FormData();
  form.append('language', 'th');
  form.append('pageNumbers', JSON.stringify([2, 5]));
  form.append('files', new Blob([new Uint8Array(page2)], { type: 'image/png' }), 'page-2.png');
  form.append('files', new Blob([new Uint8Array(page5)], { type: 'image/png' }), 'page-5.png');
  const { status, body } = await post('/api/upload/cloud-ocr/selected-pages', form, 'selected-fallback');
  assert.equal(status, 200, JSON.stringify(body));
  assert.deepEqual(body.pages.map((item: { pageNumber: number }) => item.pageNumber), [2, 5]);
  assert.equal(pagesRead - before, 2, 'AI received only the two selected pages');

  const chapter = {
    chapter_id: 'chapter_0001',
    panels: body.pages.map((item: { pageNumber: number; dialogues: unknown[] }) => ({
      page_number: item.pageNumber,
      image_url: `fallback-${item.pageNumber}.png`,
      dialogues: item.dialogues,
    })),
  };
  const saved = await upload([
    ['data.json', chapter],
    ['fallback-2.png', page2],
    ['fallback-5.png', page5],
  ], 'selected-fallback');
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  assert.deepEqual(saved.body.chapters[0].panels.map((panel: { page_number: number }) => panel.page_number), [2, 5]);
  assert.equal(saved.body.chapters[0].panels[0].dialogues[0].original_jp, '猫');

  const cached = new FormData();
  cached.append('language', 'th');
  cached.append('pageNumbers', JSON.stringify([2, 5]));
  cached.append('files', new Blob([new Uint8Array(page2)], { type: 'image/png' }), 'page-2.png');
  cached.append('files', new Blob([new Uint8Array(page5)], { type: 'image/png' }), 'page-5.png');
  const repeated = await post('/api/upload/cloud-ocr/selected-pages', cached, 'selected-fallback');
  assert.equal(repeated.status, 200, JSON.stringify(repeated.body));
  assert.deepEqual(repeated.body.quota, body.quota, 'a cache-only fallback does not consume a conversion');

  const uncached = await sharp({ create: { width: 300, height: 400, channels: 3, background: '#123456' } }).png().toBuffer();
  const noCredits = new FormData();
  noCredits.append('language', 'th');
  noCredits.append('pageNumbers', JSON.stringify([7]));
  noCredits.append('files', new Blob([new Uint8Array(uncached)], { type: 'image/png' }), 'uncached.png');
  const denied = await post('/api/upload/cloud-ocr/selected-pages', noCredits, 'selected-fallback');
  assert.equal(denied.status, 402);
  assert.equal(pagesRead - before, 2, 'insufficient credit prevents any model call');

  const invalid = new FormData();
  invalid.append('language', 'th');
  invalid.append('pageNumbers', JSON.stringify([2, 2]));
  invalid.append('files', new Blob([new Uint8Array(page2)], { type: 'image/png' }), 'duplicate.png');
  invalid.append('files', new Blob([new Uint8Array(page2)], { type: 'image/png' }), 'duplicate-again.png');
  const rejected = await post('/api/upload/cloud-ocr/selected-pages', invalid, 'selected-fallback-invalid');
  assert.equal(rejected.status, 400);
  assert.equal(pagesRead - before, 2, 'invalid page selections do not reach AI');

  const blank = await sharp({ create: { width: 300, height: 400, channels: 3, background: '#ffffff' } }).png().toBuffer();
  const blankForm = new FormData();
  blankForm.append('language', 'th');
  blankForm.append('pageNumbers', JSON.stringify([3]));
  blankForm.append('files', new Blob([new Uint8Array(blank)], { type: 'image/png' }), 'blank.png');
  const blankResult = await post('/api/upload/cloud-ocr/selected-pages', blankForm, 'selected-fallback-blank');
  assert.equal(blankResult.status, 200, JSON.stringify(blankResult.body));
  assert.deepEqual(blankResult.body.pages[0].dialogues, []);
  assert.equal(blankResult.body.quota.totalRemaining, 1, 'a blank page does not consume a conversion');
  assert.equal(pagesRead - before, 2, 'blank pages never reach AI');
});

test('Smart contextual correction sends text only and charges once without changing clear lines', async () => {
  const beforePages = pagesRead;
  const beforeCorrections = textCorrections;
  const form = new FormData();
  form.append('sourceLanguage', 'ja');
  form.append('corrections', JSON.stringify([
    { pageNumber: 4, boxIndex: 1, originalText: '猫か', before: ['今日は'], after: ['です'] },
  ]));
  form.append('pageNumbers', '[]');
  const { status, body } = await post('/api/upload/cloud-ocr/selected-pages', form, 'selected-text-correction');
  assert.equal(status, 200, JSON.stringify(body));
  assert.deepEqual(body.corrections, [{ pageNumber: 4, boxIndex: 1, text: '猫も' }]);
  assert.deepEqual(body.pages, []);
  assert.equal(pagesRead, beforePages, 'the page image never reached Gemini');
  assert.equal(textCorrections - beforeCorrections, 1);
  assert.equal(body.quota.totalRemaining, 0, 'the successful correction uses one conversion');

  const malformed = new FormData();
  malformed.append('sourceLanguage', 'ja');
  malformed.append('corrections', JSON.stringify([{ pageNumber: 4, boxIndex: 1, originalText: '', before: [], after: [] }]));
  malformed.append('pageNumbers', '[]');
  assert.equal((await post('/api/upload/cloud-ocr/selected-pages', malformed, 'selected-text-correction-invalid')).status, 400);
  assert.equal(textCorrections - beforeCorrections, 1, 'invalid input never reached Gemini');
});

test('a disabled background conversion cannot call the provider or spend a credit', async () => {
  const reader = 'background-disabled';
  const headers = signedIn(reader);
  const read = async (route: string) => {
    const response = await fetch(site + route, { headers });
    assert.equal(response.status, 200);
    return (await response.json()) as Record<string, unknown>;
  };
  const before = await read('/api/upload/quota');
  const background = await read('/api/upload/background');
  assert.deepEqual([background.enabled, background.quote, background.jobs], [false, null, []]);
  const requests = geminiCalls;
  const page = await sharp({ create: { width: 300, height: 400, channels: 3, background: '#376598' } }).png().toBuffer();
  const form = new FormData();
  for (const [name, value] of Object.entries({
    seriesSlug: 'background-disabled', englishTitle: 'Cat', chapterNumber: '1', background: 'true',
    backgroundQuote: '1', backgroundId: '00000000-0000-4000-8000-000000000040',
  })) form.append(name, value);
  form.append('files', new Blob([new Uint8Array(page)], { type: 'image/png' }), 'page.png');
  const { status, body } = await post('/api/upload/cloud-ocr', form, reader);
  assert.equal(status, 409);
  assert.equal(body.code, 'BACKGROUND_UNAVAILABLE');
  assert.equal(geminiCalls, requests);
  assert.deepEqual((await read('/api/upload/quota')).quota, before.quota);
});

test('a deferred upload keeps transcriptions and only calls the translator on demand', async () => {
  ocrTranslationFields = [];
  linesAsked = [];
  const page = await sharp({ create: { width: 300, height: 400, channels: 3, background: '#376598' } }).png().toBuffer();
  const form = new FormData();
  for (const [name, value] of Object.entries({
    seriesSlug: 'deferred-reader', englishTitle: 'Cat', chapterNumber: '1', language: 'th', deferTranslation: 'true',
  })) form.append(name, value);
  form.append('files', new Blob([new Uint8Array(page)], { type: 'image/png' }), 'page.png');
  const { status, body } = await post('/api/upload/cloud-ocr', form, 'deferred');
  assert.equal(status, 200, JSON.stringify(body));
  const [line] = body.chapters[0].panels[0].dialogues;
  assert.deepEqual([line.original_jp, line.translation_en, line.translations], ['猫', '', undefined]);
  assert.deepEqual(ocrTranslationFields, [false]);
  assert.deepEqual(linesAsked, []);
  const translate = () => post('/api/translate/lines', { lines: [line.original_jp], source: 'ja', target: 'th' }, 'deferred');
  assert.deepEqual((await translate()).body.translations, ['Thai: 猫']);
  assert.deepEqual((await translate()).body.translations, ['Thai: 猫']);
  assert.deepEqual(linesAsked, [['猫']]);
});

test('identical line batches share a call and preserve repeated positions in the prompt and cache', async () => {
  linesAsked = [];
  const ask = (lines: unknown, target = 'th') => post('/api/translate/lines', { lines, source: 'bn', target }, 'lines');
  const repeated = ['ক', 'খ', 'ক'];
  const coalesced = await Promise.all([ask(repeated), ask(repeated)]);
  for (const result of [...coalesced, await ask(repeated)]) {
    assert.deepEqual(result.body.translations, ['Thai 1: ক', 'Thai 2: খ', 'Thai 3: ক']);
  }
  assert.deepEqual((await ask(['খ', 'গ'])).body.translations, ['Thai: খ', 'Thai: গ'], 'other lines beside it: made again');
  assert.deepEqual((await ask(['খ'], 'en')).body.translations, ['English: খ']);
  assert.deepEqual(linesAsked, [repeated, ['খ', 'গ'], ['খ']]);
  assert.equal((await ask(['ঘ', 'lost'])).status, 502);
  for (const wrong of [[], 'ক', [''], [5], Array(41).fill('ক'), ['ক'.repeat(601)]]) assert.equal((await ask(wrong)).status, 400);
  assert.equal((await ask(['ক'], 'bn')).status, 400);
  assert.equal((await fetch(`${site}/api/translate/lines`, { method: 'POST' })).status, 401);
});

test('word and study requests coalesce only in matching context and context-free words are cached', async () => {
  const before = geminiCalls;
  const word = { source: 'en', target: 'fr', word: 'bank' };
  const river = 'They played by the bank.';
  const financial = 'They worked at the bank.';
  const askWord = (sentenceJp?: string) => post('/api/translate/word', { ...word, sentenceJp }, 'context');
  const words = await Promise.all([askWord(river), askWord(financial), askWord(river)]);
  assert.deepEqual(words.map(({ body }) => body.translation), ['river shore', 'financial institution', 'river shore']);
  assert.equal(geminiCalls, before + 2);
  assert.equal((await askWord()).body.translation, 'bank');
  assert.equal((await askWord()).body.translation, 'bank');
  assert.equal(geminiCalls, before + 3);

  const askStudy = (context: string) =>
    post('/api/translate/study', { kind: 'sentence', text: 'A bank.', source: 'en', target: 'fr', context }, 'context');
  const guides = await Promise.all([askStudy(river), askStudy(financial), askStudy(river)]);
  assert.deepEqual(guides.map(({ body }) => body.pronunciation), [river, financial, river]);
  assert.equal(geminiCalls, before + 5);
});

test('hosted translation explains a provider billing outage and still serves cached lines', async () => {
  const pair = { source: 'fr', target: 'th' };
  const askLines = (line: string) => post('/api/translate/lines', { ...pair, lines: [line] }, 'outage');
  const cached = await askLines('Bonsoir.');
  assert.deepEqual(cached.body.translations, ['Thai: Bonsoir.']);
  const before = geminiCalls;
  geminiPrepaymentDepleted = true;
  try {
    for (const response of await Promise.all([
      askLines('Au revoir.'),
      post('/api/translate/word', { ...pair, word: 'étoile' }, 'outage'),
      post('/api/translate/study', { ...pair, kind: 'sentence', text: 'Une étoile.' }, 'outage'),
    ])) {
      assert.equal(response.status, 503);
      assert.deepEqual(response.body, { error: 'The translation service is not available.' });
    }
    assert.deepEqual((await askLines('Bonsoir.')).body, cached.body);
    assert.equal(geminiCalls, before + 3, 'a billing failure never retries with another model on the same key');
  } finally {
    geminiPrepaymentDepleted = false;
  }
  assert.deepEqual((await askLines('Au revoir.')).body.translations, ['Thai: Au revoir.']);
});

test('a failing route answers 500 without the reason, and uploads keep their per-file limits', async (t) => {
  t.mock.method(console, 'error', () => {});
  const app = express();
  forwardAsyncErrors(app);
  app.get('/fails', async () => {
    throw new Error('secret reason');
  });
  app.post(
    '/upload',
    prepareUploadTempDir,
    multer({
      storage: uploadTempDiskStorage(),
      limits: { fileSize: 12 * 1024 * 1024, files: 250 },
    }).array('files', 250),
    async (req, res) => res.json((req.files as Express.Multer.File[]).map((file) => file.size))
  );
  app.use(sendError);
  const local = app.listen(0, '127.0.0.1');
  t.after(() => local.close());
  await new Promise((resolve) => local.once('listening', resolve));
  const base = `http://127.0.0.1:${(local.address() as AddressInfo).port}`;
  const failed = await fetch(`${base}/fails`);
  assert.deepEqual([failed.status, await failed.json()], [500, { error: 'Internal server error.' }]);
  const send = (sizes: number[]) => {
    const form = new FormData();
    for (const size of sizes) form.append('files', new Blob(['x'.repeat(size)]), 'a.webp');
    return fetch(`${base}/upload`, { method: 'POST', body: form });
  };
  assert.deepEqual(await (await send([400, 600])).json(), [400, 600]);
  assert.equal((await send([12 * 1024 * 1024 + 1])).status, 413);
  const chapterBatch = await send(Array(6).fill(11 * 1024 * 1024));
  assert.equal(chapterBatch.status, 200);
  assert.deepEqual(await chapterBatch.json(), Array(6).fill(11 * 1024 * 1024));
});

test('the front page asks for files by an address that changes with their content', async () => {
  const html = await (await fetch(site)).text();
  const files = [...new Set(html.match(/\/site\/[\w./-]+\.(?:css|js|png|webp|mp4)(?:\?v=[0-9a-f]{8})?/g))];
  assert.ok(files.length > 5, 'the front page has its files');
  for (const file of files) {
    assert.match(file, /\?v=/);
    assert.equal((await fetch(site + file)).status, 200, file);
  }
});

test('restart refunds interrupted paid uploads and makes a recorded success recoverable without spending again', async () => {
  const { reader, slug, token } = interruptedUpload;
  const quota = async (account: string) =>
    (await (await fetch(site + '/api/upload/quota', { headers: signedIn(account) })).json()).quota;
  const recover = (account: string, seriesSlug: string, operationToken: string) =>
    post('/api/upload/result', { seriesSlug, operationToken, kind: 'ai' }, account);
  assert.equal((await quota(reader)).totalRemaining, 2);
  assert.equal((await quota(reader)).totalProcessed, 1);
  assert.equal((await recover(reader, slug, token)).status, 404);
  assert.deepEqual(await recover(completedUpload.reader, completedUpload.slug, completedUpload.token), {
    status: 200, body: completedResult,
  });
  assert.equal((await quota(completedUpload.reader)).totalRemaining, 0);
  assert.equal((await quota(completedUpload.reader)).totalProcessed, 1);

  const image = await sharp({ create: { width: 100, height: 150, channels: 3, background: '#ddd' } }).webp().toBuffer();
  const send = () => {
    const form = new FormData();
    form.set('seriesSlug', slug);
    form.set('englishTitle', 'Recover this comic');
    form.set('chapterNumber', '1');
    form.set('createOnly', '1');
    form.set('operationToken', token);
    form.append('files', new Blob([new Uint8Array(image)]), 'page.webp');
    return post('/api/upload/cloud-ocr', form, reader);
  };
  const finished = await send();
  assert.equal(finished.status, 200, JSON.stringify(finished.body));
  assert.deepEqual(await recover(reader, slug, token), finished);
  assert.deepEqual(await send(), finished);
  assert.equal((await quota(reader)).totalRemaining, 1);
  assert.equal((await quota(reader)).totalProcessed, 2);
  const copy = path.join(dir, 'recovered-credits.json');
  fs.copyFileSync(path.join(dir, 'data/billing/cloud_credits.json'), copy);
  const ledger = new CloudCreditLedger(copy);
  assert.deepEqual(ledger.interruptedUploadCredits(), []);
  const secret = loadOrCreateSecret(path.join(dir, 'data/billing/account-secret'));
  assert.equal(ledger.backgroundQuote(creditAccountId(completedUpload.reader, secret), false), null, 'synchronous uploads do not earn a background reward');
  assert.equal(ledger.reservePages(creditAccountId(completedUpload.reader, secret), [previouslyFailedPage]).ok, true,
    'the recovered completed receipt restores only the unread page allowance');
});
