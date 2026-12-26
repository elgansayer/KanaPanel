import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  createUploadStore as createStore,
  loadOrCreateSecret,
  MAX_USER_UPLOAD_BYTES,
  parseUploadUrl,
} from './uploadStore.ts';

function tempDir(t: { after: (fn: () => void) => void }): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kanapanel-uploads-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

const createUploadStore = (dir: string, secret: Buffer) => createStore(path.join(dir, 'uploads'), secret, path.join(dir, 'cuts'));

test('upload addresses are stable, differ per user and series, and reveal neither', (t) => {
  const dir = tempDir(t);
  const store = createUploadStore(dir, Buffer.alloc(32, 1));
  const a = store.urlOf(store.locate('user-one', 'my-comic'));
  assert.equal(a, store.urlOf(store.locate('user-one', 'my-comic')));
  assert.notEqual(a, store.urlOf(store.locate('user-one', 'other-comic')));
  assert.notEqual(a, store.urlOf(store.locate('user-two', 'my-comic')));
  assert.ok(!a.includes('user-one') && !a.includes('my-comic'));
  const otherServer = createUploadStore(dir, Buffer.alloc(32, 2));
  assert.notEqual(a, otherServer.urlOf(otherServer.locate('user-one', 'my-comic')));
});

test('only the owner matches an upload address', (t) => {
  const store = createUploadStore(tempDir(t), Buffer.alloc(32, 1));
  const location = parseUploadUrl(`${store.urlOf(store.locate('owner', 'comic'))}/manifest.json`);
  assert.ok(location);
  assert.equal(store.ownsLocation('owner', location), true);
  assert.equal(store.ownsLocation('someone-else', location), false);
});

test('parseUploadUrl rejects traversal and unrelated addresses', () => {
  for (const url of [
    '/data/uploads/../../billing/cloud_credits.json',
    '/data/uploads/short/keys/manifest.json',
    `/data/uploads/${'a'.repeat(32)}/../x`,
    `https://example.com/data/uploads/${'a'.repeat(32)}/${'b'.repeat(32)}/x`,
    undefined,
  ]) {
    assert.equal(parseUploadUrl(url), null);
  }
});

test('deleting a series or a user removes only their files', async (t) => {
  const store = createUploadStore(tempDir(t), Buffer.alloc(32, 1));
  const write = (uid: string, slug: string) => {
    const dir = store.dirOf(store.locate(uid, slug));
    fs.mkdirSync(path.join(dir, 'chapter_0001'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'chapter_0001', 'page.webp'), 'x');
    return dir;
  };
  const [a1, a2, b1] = [write('a', 'one'), write('a', 'two'), write('b', 'one')];

  await store.deleteSeries(store.locate('a', 'one'));
  assert.deepEqual([a1, a2, b1].map((d) => fs.existsSync(d)), [false, true, true]);
  await store.deleteUser('a');
  assert.deepEqual([a1, a2, b1].map((d) => fs.existsSync(d)), [false, false, true]);
  await store.deleteUser('a');
});

test('commonLocation needs every page to come from one stored series', (t) => {
  const store = createUploadStore(tempDir(t), Buffer.alloc(32, 1));
  const one = store.locate('a', 'one');
  const two = store.locate('a', 'two');
  fs.mkdirSync(store.dirOf(one), { recursive: true });
  const url = store.urlOf(one);
  assert.deepEqual(store.commonLocation([`${url}/1.webp`, `${url}/2.webp`]), one);
  assert.equal(store.commonLocation([`${url}/1.webp`, `${store.urlOf(two)}/1.webp`]), null);
  assert.equal(store.commonLocation([`${store.urlOf(two)}/1.webp`]), null);
  assert.equal(store.commonLocation([]), null);
});

test('cut panels are kept per user, count as their storage, and are deleted with them', async (t) => {
  const dir = tempDir(t);
  const store = createUploadStore(dir, Buffer.alloc(32, 1));
  const id = 'a'.repeat(32);
  const [mine, other] = [store.cutsOf('me', id), store.cutsOf('other', id)];
  assert.notEqual(mine.url, other.url);
  assert.match(mine.url, /^\/data\/cache\/panels\/[\w-]{32}\/a{32}$/);
  assert.throws(() => store.cutsOf('me', '../x'));
  for (const { dir: cuts } of [mine, other]) {
    fs.mkdirSync(cuts, { recursive: true });
    fs.writeFileSync(path.join(cuts, 'p.webp'), 'x');
  }
  fs.truncateSync(path.join(mine.dir, 'p.webp'), MAX_USER_UPLOAD_BYTES);
  assert.match((await store.refusalFor('me', 1)) ?? '', /storage is full/);
  assert.doesNotMatch((await store.refusalFor('other', 1)) ?? '', /storage is full/);
  await store.deleteUser('me');
  assert.deepEqual([mine, other].map((c) => fs.existsSync(c.dir)), [false, true]);
});

test('storage limit is enforced per user', async (t) => {
  const store = createUploadStore(tempDir(t), Buffer.alloc(32, 1));
  assert.match((await store.refusalFor('a', MAX_USER_UPLOAD_BYTES + 1)) ?? '', /storage is full/);
});

test('a secret is created once, kept private, and never silently replaced', (t) => {
  const file = path.join(tempDir(t), 'private', 'upload-secret');
  const first = loadOrCreateSecret(file);
  assert.equal(first.length, 32);
  assert.deepEqual(loadOrCreateSecret(file), first);
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  fs.writeFileSync(file, 'damaged');
  assert.throws(() => loadOrCreateSecret(file), /damaged/);
});
