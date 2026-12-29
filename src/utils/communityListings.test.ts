import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import { allListingsBelongTo, isListedAdministrator } from './communityListings.ts';

test('files are only deletable when every listing of them is by their owner', async (t) => {
  let owners: string[] = [];
  let status = 200;
  let asked = '';
  const firestore = http.createServer((req, res) => {
    asked = `${req.headers.authorization} ${req.url}`;
    req.resume();
    res.statusCode = status;
    const rows = owners.map((uid) => ({ document: { fields: { ownerId: { stringValue: uid } } } }));
    res.end(JSON.stringify(rows.length ? rows : [{ readTime: 'now' }]));
  });
  await new Promise<void>((resolve) => firestore.listen(0, '127.0.0.1', resolve));
  const before = process.env.FIRESTORE_EMULATOR_HOST;
  process.env.FIRESTORE_EMULATOR_HOST = `127.0.0.1:${(firestore.address() as AddressInfo).port}`;
  t.after(() => {
    firestore.close();
    if (before === undefined) delete process.env.FIRESTORE_EMULATOR_HOST;
    else process.env.FIRESTORE_EMULATOR_HOST = before;
  });
  const check = () =>
    allListingsBelongTo('/data/uploads/a/b/manifest.json', (uid) => uid === 'owner', {
      projectId: 'p',
      databaseId: 'd',
      authorization: 'Bearer token',
    });
  assert.equal(await check(), false, 'no listing, no deletion');
  assert.equal(asked, 'Bearer token /v1/projects/p/databases/d/documents:runQuery');
  owners = ['owner'];
  assert.equal(await check(), true);
  owners = ['owner', 'thief'];
  assert.equal(await check(), false);
  status = 403;
  await assert.rejects(check());

  // The same pretend Firestore, asked who is an administrator
  const listed = (email: string) => isListedAdministrator(email, { projectId: 'p', databaseId: 'd', authorization: 'Bearer token' });
  assert.equal(await listed('a@example.com'), false);
  status = 404;
  assert.equal(await listed('a@example.com'), false);
  status = 200;
  assert.equal(await listed('A/b@Example.com'), true);
  assert.equal(asked, 'Bearer token /v1/projects/p/databases/d/documents/admins/a%2Fb%40example.com');
  status = 500;
  await assert.rejects(listed('a@example.com'), 'without an answer nobody is told that they have no rights');
});
