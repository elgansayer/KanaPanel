import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { test } from 'node:test';
import { createSessionToken, readSessionCookie, readSessionToken, SESSION_COOKIE, SESSION_MAX_AGE_MS, withoutSessionCookie } from './sessionCookie.ts';

const secret = crypto.randomBytes(32);
const cookie = (token: string) => `other=1; ${SESSION_COOKIE}=${token}; last=2`;

test('a session cookie names its user until it expires', () => {
  const token = createSessionToken('user-1', secret, 1000);
  assert.equal(readSessionCookie(cookie(token), secret, 2000), 'user-1');
  assert.equal(readSessionCookie(cookie(token), secret, 1000 + SESSION_MAX_AGE_MS), null);
});

test('missing, altered and foreign cookies are refused', () => {
  const token = createSessionToken('user-1', secret);
  const [uid, expires, signature] = token.split('.');
  assert.equal(readSessionCookie(undefined, secret), null);
  assert.equal(readSessionCookie(cookie(''), secret), null);
  assert.equal(readSessionCookie(cookie(`${uid}.${Number(expires) + 1}.${signature}`), secret), null);
  assert.equal(readSessionCookie(cookie(`${Buffer.from('admin').toString('base64url')}.${expires}.${signature}`), secret), null);
  assert.equal(readSessionCookie(cookie(token), crypto.randomBytes(32)), null);
});

test('an image address with several tokens or none is refused', () => {
  const token = createSessionToken('user-1', secret, 1000);
  assert.equal(readSessionToken(token, secret, 2000), 'user-1');
  assert.equal(readSessionToken([token, token], secret, 2000), null);
  assert.equal(readSessionToken(undefined, secret, 2000), null);
});

test('the session is taken out of a cookie header that goes elsewhere', () => {
  assert.equal(withoutSessionCookie(cookie('a.b.c')), 'other=1; last=2');
  assert.equal(withoutSessionCookie(`${SESSION_COOKIE}=a;${SESSION_COOKIE} =b`), '');
});
