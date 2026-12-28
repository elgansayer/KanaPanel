import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  extractBearerToken,
  isAdminUser,
  parseAdminEmails,
  parseAllowedOrigins,
  resolveAllowedCorsOrigin,
  SlidingWindowRateLimiter,
  verifyFirebaseJwtWithCerts,
} from './serverAuthGuard';

const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});

function signTestJwt(
  header: Record<string, unknown>,
  payload: Record<string, unknown>,
  keyPem = privateKey
): string {
  const headerB64 = Buffer.from(JSON.stringify(header)).toString('base64url');
  const payloadB64 = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(`${headerB64}.${payloadB64}`);
  signer.end();
  const sigB64 = signer.sign(keyPem).toString('base64url');
  return `${headerB64}.${payloadB64}.${sigB64}`;
}

test('extractBearerToken parses valid Bearer JWT and rejects malformed headers', () => {
  assert.equal(extractBearerToken(undefined), null);
  assert.equal(extractBearerToken('Basic abc123'), null);
  assert.equal(extractBearerToken('Bearer not-a-jwt'), null);
  assert.equal(extractBearerToken('Bearer aaa.bbb.ccc'), 'aaa.bbb.ccc');
});

test('verifyFirebaseJwtWithCerts accepts a valid RS256 Firebase ID token', () => {
  const now = 1_750_000_000;
  const token = signTestJwt(
    { alg: 'RS256', kid: 'kid-1' },
    {
      aud: 'neptune-bomberman',
      iss: 'https://securetoken.google.com/neptune-bomberman',
      sub: 'uid-alice-123',
      iat: now - 30,
      auth_time: now - 60,
      exp: now + 3600,
      email: 'Alice@Example.com',
      email_verified: true,
      firebase: { sign_in_provider: 'google.com', identities: { 'google.com': ['1234567890'] } },
    }
  );

  const result = verifyFirebaseJwtWithCerts(token, {
    projectId: 'neptune-bomberman',
    certs: { 'kid-1': publicKey },
    nowSec: now,
  });

  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.user.uid, 'uid-alice-123');
    assert.equal(result.user.email, 'alice@example.com');
    assert.equal(result.user.emailVerified, true);
    assert.equal(result.user.googleId, '1234567890');
  }
});

test('verifyFirebaseJwtWithCerts rejects alg=none, tampered payload, expired token, wrong aud/iss, and anonymous users', () => {
  const now = 1_750_000_000;
  const certs = { 'kid-1': publicKey };
  const basePayload = {
    aud: 'neptune-bomberman',
    iss: 'https://securetoken.google.com/neptune-bomberman',
    sub: 'uid-1',
    iat: now - 30,
    auth_time: now - 30,
    exp: now + 300,
    email: 'user@example.com',
    email_verified: true,
    firebase: { sign_in_provider: 'google.com', identities: { 'google.com': ['1234567890'] } },
  };

  // alg=none attack
  const noneToken = signTestJwt({ alg: 'none', kid: 'kid-1' }, basePayload);
  assert.equal(verifyFirebaseJwtWithCerts(noneToken, { projectId: 'neptune-bomberman', certs, nowSec: now }).ok, false);

  // Tampered payload
  const validToken = signTestJwt({ alg: 'RS256', kid: 'kid-1' }, basePayload);
  const parts = validToken.split('.');
  const evilPayload = Buffer.from(JSON.stringify({ ...basePayload, sub: 'admin-uid' })).toString('base64url');
  const tampered = `${parts[0]}.${evilPayload}.${parts[2]}`;
  assert.equal(verifyFirebaseJwtWithCerts(tampered, { projectId: 'neptune-bomberman', certs, nowSec: now }).ok, false);

  // Expired token
  const expired = signTestJwt({ alg: 'RS256', kid: 'kid-1' }, { ...basePayload, exp: now - 120 });
  assert.equal(verifyFirebaseJwtWithCerts(expired, { projectId: 'neptune-bomberman', certs, nowSec: now }).ok, false);

  // Wrong audience
  const wrongAud = signTestJwt({ alg: 'RS256', kid: 'kid-1' }, { ...basePayload, aud: 'other-project' });
  assert.equal(verifyFirebaseJwtWithCerts(wrongAud, { projectId: 'neptune-bomberman', certs, nowSec: now }).ok, false);

  // Only Google accounts are accepted
  for (const firebase of [
    { sign_in_provider: 'anonymous' },
    { sign_in_provider: 'password', identities: { 'google.com': ['1'] } },
    { sign_in_provider: 'google.com' },
    { sign_in_provider: 'google.com', identities: { 'google.com': [] } },
    null,
  ]) {
    const other = signTestJwt({ alg: 'RS256', kid: 'kid-1' }, { ...basePayload, firebase });
    assert.equal(verifyFirebaseJwtWithCerts(other, { projectId: 'neptune-bomberman', certs, nowSec: now }).ok, false);
  }
});

test('SlidingWindowRateLimiter enforces limits and recovers after window expires', () => {
  const limiter = new SlidingWindowRateLimiter(100);
  const t0 = 1_000_000;

  assert.equal(limiter.checkAndConsume('uid-1', 2, 60_000, t0).allowed, true);
  assert.equal(limiter.checkAndConsume('uid-1', 2, 60_000, t0 + 1000).allowed, true);

  const blocked = limiter.checkAndConsume('uid-1', 2, 60_000, t0 + 2000);
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.remaining, 0);
  assert.ok(blocked.retryAfterSec >= 58);

  // Separate user is unaffected
  assert.equal(limiter.checkAndConsume('uid-2', 2, 60_000, t0 + 2000).allowed, true);

  // Forty lines count as forty, and a question that is too large takes nothing
  assert.equal(limiter.checkAndConsume('lines', 50, 60_000, t0, 40).allowed, true);
  assert.equal(limiter.checkAndConsume('lines', 50, 60_000, t0, 11).allowed, false);
  assert.equal(limiter.checkAndConsume('lines', 50, 60_000, t0, 10).allowed, true);

  // Original user recovers after window expires
  assert.equal(limiter.checkAndConsume('uid-1', 2, 60_000, t0 + 61_000).allowed, true);
});

test('admin email check and strict CORS allowlist reject wildcards and unverified accounts', () => {
  const admins = parseAdminEmails('ops@kanapanel.app', 'admin@example.com');
  assert.equal(
    isAdminUser(
      { uid: '1', email: 'admin@example.com', emailVerified: true, googleId: '1' },
      admins
    ),
    true
  );
  assert.equal(
    isAdminUser(
      { uid: '1', email: 'admin@example.com', emailVerified: false, googleId: '1' },
      admins
    ),
    false
  );
  assert.equal(
    isAdminUser(
      { uid: '2', email: 'guest@example.com', emailVerified: true, googleId: '1' },
      admins
    ),
    false
  );

  const origins = parseAllowedOrigins('https://kanapanel.app, *', 'https://ais-pre.run.app/reader');
  assert.equal(resolveAllowedCorsOrigin('https://kanapanel.app', origins), 'https://kanapanel.app');
  assert.equal(resolveAllowedCorsOrigin('https://ais-pre.run.app', origins), 'https://ais-pre.run.app');
  assert.equal(resolveAllowedCorsOrigin('*', origins), null);
  assert.equal(resolveAllowedCorsOrigin('https://evil.example.com', origins), null);
});
