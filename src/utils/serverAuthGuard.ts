import crypto from 'crypto';

export interface VerifiedFirebaseUser {
  uid: string;
  /** Google's own ID for the account. Unlike `uid`, it stays the same when the account here is deleted. */
  googleId: string;
  email: string;
  emailVerified: boolean;
}

export interface TokenVerificationResult {
  ok: true;
  user: VerifiedFirebaseUser;
}

export interface TokenVerificationFailure {
  ok: false;
  /** Google could not be reached, so the token may still be good. */
  unavailable?: boolean;
  reason: string;
}

export type VerifyTokenOutcome = TokenVerificationResult | TokenVerificationFailure;

export interface JwtVerificationOptions {
  projectId: string;
  certs: Record<string, string>;
  nowSec?: number;
  clockSkewSec?: number;
}

function decodeBase64UrlJson(segment: string): Record<string, unknown> | null {
  if (!segment || !/^[A-Za-z0-9_-]+$/.test(segment)) return null;
  try {
    const raw = Buffer.from(segment, 'base64url').toString('utf-8');
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    return parsed as Record<string, unknown>;
  } catch {
    return null;
  }
}

/** The Google account that signed in, or null when the token is for any other way of signing in. */
function googleIdOf(payload: Record<string, unknown>): string | null {
  const { sign_in_provider: provider, identities } = (payload.firebase ?? {}) as {
    sign_in_provider?: unknown;
    identities?: Record<string, unknown>;
  };
  const ids = identities?.['google.com'];
  const id: unknown = Array.isArray(ids) ? ids[0] : null;
  return provider === 'google.com' && typeof id === 'string' && id ? id : null;
}

export function extractBearerToken(authorizationHeader: string | undefined | null): string | null {
  if (typeof authorizationHeader !== 'string') return null;
  const trimmed = authorizationHeader.trim();
  if (!trimmed) return null;
  const match = trimmed.match(/^Bearer\s+([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/i);
  return match ? match[1] : null;
}

/**
 * Cryptographically verifies a Firebase Auth ID token (RS256 JWT) against
 * Google's public X.509 certificates following Firebase's official JWT rules.
 */
export function verifyFirebaseJwtWithCerts(
  token: string,
  options: JwtVerificationOptions
): VerifyTokenOutcome {
  const { projectId, certs, nowSec = Math.floor(Date.now() / 1000), clockSkewSec = 10 } = options;

  if (!token || typeof token !== 'string') {
    return { ok: false, reason: 'Missing authentication token.' };
  }
  if (!projectId) {
    return { ok: false, reason: 'Server Firebase projectId is not configured.' };
  }

  const parts = token.split('.');
  if (parts.length !== 3) {
    return { ok: false, reason: 'Malformed authentication token.' };
  }

  const [headerB64, payloadB64, signatureB64] = parts;
  const header = decodeBase64UrlJson(headerB64);
  const payload = decodeBase64UrlJson(payloadB64);

  if (!header || !payload) {
    return { ok: false, reason: 'Invalid token encoding.' };
  }

  if (header.alg !== 'RS256') {
    return { ok: false, reason: 'Unsupported token signing algorithm.' };
  }

  const kid = typeof header.kid === 'string' ? header.kid.trim() : '';
  if (!kid || !Object.prototype.hasOwnProperty.call(certs, kid)) {
    return { ok: false, reason: 'Unknown token signing key.' };
  }

  const certPem = certs[kid];
  if (!certPem || typeof certPem !== 'string') {
    return { ok: false, reason: 'Signing certificate unavailable.' };
  }

  // Verify RS256 signature over "<header>.<payload>"
  try {
    const verifier = crypto.createVerify('RSA-SHA256');
    verifier.update(`${headerB64}.${payloadB64}`);
    verifier.end();
    const signature = Buffer.from(signatureB64, 'base64url');
    if (signature.length === 0 || !verifier.verify(certPem, signature)) {
      return { ok: false, reason: 'Invalid token signature.' };
    }
  } catch {
    return { ok: false, reason: 'Token signature verification failed.' };
  }

  // Validate required Firebase ID token claims
  const expectedIss = `https://securetoken.google.com/${projectId}`;
  if (payload.aud !== projectId) {
    return { ok: false, reason: 'Token audience mismatch.' };
  }
  if (payload.iss !== expectedIss) {
    return { ok: false, reason: 'Token issuer mismatch.' };
  }

  const sub = typeof payload.sub === 'string' ? payload.sub.trim() : '';
  if (!sub || sub.length > 128) {
    return { ok: false, reason: 'Invalid token subject.' };
  }

  const exp = typeof payload.exp === 'number' ? payload.exp : Number.NaN;
  const iat = typeof payload.iat === 'number' ? payload.iat : Number.NaN;
  const authTime = typeof payload.auth_time === 'number' ? payload.auth_time : iat;

  if (!Number.isFinite(exp) || exp <= nowSec - clockSkewSec) {
    return { ok: false, reason: 'Authentication token has expired. Please sign in again.' };
  }
  if (!Number.isFinite(iat) || iat > nowSec + clockSkewSec) {
    return { ok: false, reason: 'Token issued-at timestamp is invalid.' };
  }
  if (!Number.isFinite(authTime) || authTime > nowSec + clockSkewSec) {
    return { ok: false, reason: 'Token auth_time timestamp is invalid.' };
  }

  const googleId = googleIdOf(payload);
  if (!googleId) {
    return { ok: false, reason: 'Sign in with Google to use this feature.' };
  }

  const email = typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : '';
  const emailVerified = payload.email_verified === true;

  return {
    ok: true,
    user: {
      uid: sub,
      googleId,
      email,
      emailVerified,
    },
  };
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  limit: number;
  retryAfterSec: number;
}

/**
 * Bounded in-memory sliding-window rate limiter keyed by user UID or IP address.
 */
export class SlidingWindowRateLimiter {
  private readonly buckets = new Map<string, number[]>();
  private readonly maxKeys: number;

  constructor(maxKeys = 5000) {
    this.maxKeys = Math.max(100, maxKeys);
  }

  checkAndConsume(
    key: string,
    limit: number,
    windowMs: number,
    nowMs = Date.now(),
    /** How many places of the limit this request takes. */
    cost = 1
  ): RateLimitResult {
    const cleanKey = key.trim() || 'unknown';
    const cutoff = nowMs - windowMs;
    const existing = this.buckets.get(cleanKey) ?? [];
    const recent = existing.filter((ts) => ts > cutoff);

    if (recent.length + cost > limit) {
      const oldestInWindow = recent[0] ?? nowMs;
      const retryAfterMs = Math.max(1000, oldestInWindow + windowMs - nowMs);
      this.buckets.set(cleanKey, recent);
      return {
        allowed: false,
        remaining: 0,
        limit,
        retryAfterSec: Math.ceil(retryAfterMs / 1000),
      };
    }

    for (let i = 0; i < cost; i += 1) recent.push(nowMs);
    if (this.buckets.has(cleanKey)) {
      this.buckets.delete(cleanKey);
    } else if (this.buckets.size >= this.maxKeys) {
      const oldestKey = this.buckets.keys().next().value;
      if (oldestKey) this.buckets.delete(oldestKey);
    }
    this.buckets.set(cleanKey, recent);

    return {
      allowed: true,
      remaining: Math.max(0, limit - recent.length),
      limit,
      retryAfterSec: 0,
    };
  }
}

export function parseAdminEmails(envValue: string | undefined, defaultOwnerEmail?: string): Set<string> {
  const result = new Set<string>();
  if (defaultOwnerEmail && defaultOwnerEmail.trim()) {
    result.add(defaultOwnerEmail.trim().toLowerCase());
  }
  if (typeof envValue === 'string' && envValue.trim()) {
    for (const part of envValue.split(',')) {
      const clean = part.trim().toLowerCase();
      if (clean && clean.includes('@')) {
        result.add(clean);
      }
    }
  }
  return result;
}

export function isAdminUser(user: VerifiedFirebaseUser | null, adminEmails: Set<string>): boolean {
  if (!user || !user.email || !user.emailVerified) return false;
  return adminEmails.has(user.email.toLowerCase());
}

/**
 * Evaluates whether a cross-origin request Origin is explicitly permitted.
 * Never returns '*' (wildcard CORS is disallowed on authenticated routes).
 */
export function resolveAllowedCorsOrigin(
  requestOrigin: string | undefined,
  allowedOrigins: Set<string>
): string | null {
  if (!requestOrigin || typeof requestOrigin !== 'string') return null;
  const trimmed = requestOrigin.trim();
  if (!trimmed || trimmed === '*') return null;
  return allowedOrigins.has(trimmed) ? trimmed : null;
}

export function parseAllowedOrigins(envValue: string | undefined, appUrl?: string): Set<string> {
  const origins = new Set<string>([
    'https://localhost',
    'capacitor://localhost',
    'http://localhost:3000',
    'http://127.0.0.1:3000',
  ]);

  const addIfValid = (raw: string) => {
    const trimmed = raw.trim();
    if (!trimmed || trimmed === '*') return;
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:' || parsed.protocol === 'capacitor:') {
        origins.add(parsed.origin);
      }
    } catch {
      // Ignore malformed origins
    }
  };

  if (appUrl) addIfValid(appUrl);
  if (typeof envValue === 'string' && envValue.trim()) {
    for (const part of envValue.split(',')) {
      addIfValid(part);
    }
  }
  return origins;
}

const GOOGLE_SECURETOKEN_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

interface CertCacheState {
  certs: Record<string, string>;
  expiresAtMs: number;
  lastFetchMs: number;
}

let certCache: CertCacheState = {
  certs: {},
  expiresAtMs: 0,
  lastFetchMs: 0,
};

function parseMaxAgeMs(cacheControl: string | null): number {
  if (!cacheControl) return 60 * 60 * 1000; // 1 hour fallback
  const match = cacheControl.match(/max-age=(\d+)/i);
  if (!match) return 60 * 60 * 1000;
  const sec = Number.parseInt(match[1], 10);
  if (!Number.isFinite(sec) || sec <= 0) return 5 * 60 * 1000;
  return Math.min(24 * 60 * 60 * 1000, Math.max(60 * 1000, sec * 1000));
}

async function fetchGoogleFirebaseCerts(forceRefresh = false): Promise<Record<string, string>> {
  const now = Date.now();
  if (!forceRefresh && Object.keys(certCache.certs).length > 0 && now < certCache.expiresAtMs) {
    return certCache.certs;
  }
  // Avoid hammering Google's cert endpoint on rapid invalid-kid requests
  if (forceRefresh && now - certCache.lastFetchMs < 30_000 && Object.keys(certCache.certs).length > 0) {
    return certCache.certs;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(GOOGLE_SECURETOKEN_CERTS_URL, {
      method: 'GET',
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) {
      throw new Error(`Failed to fetch Firebase public keys (HTTP ${res.status})`);
    }
    const parsed = (await res.json()) as Record<string, string>;
    const maxAgeMs = parseMaxAgeMs(res.headers.get('cache-control'));
    certCache = {
      certs: parsed,
      expiresAtMs: now + maxAgeMs,
      lastFetchMs: now,
    };
    return certCache.certs;
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Verifies a Firebase Auth ID token from an Express Authorization header against
 * Google's live rotating public X.509 certificates.
 */
export async function verifyFirebaseIdTokenHeader(
  authorizationHeader: string | undefined,
  projectId: string
): Promise<VerifyTokenOutcome> {
  // The Firebase emulator used by `npm run test:signed-in` issues unsigned tokens.
  if (process.env.FIREBASE_AUTH_EMULATOR_HOST && process.env.NODE_ENV !== 'production') {
    const payload = decodeBase64UrlJson(/^Bearer [^.]+\.([^.]+)\.$/.exec(authorizationHeader ?? '')?.[1] ?? '');
    const googleId = payload && googleIdOf(payload);
    if (googleId && payload.aud === projectId && typeof payload.sub === 'string') {
      const email = typeof payload.email === 'string' ? payload.email.toLowerCase() : '';
      return { ok: true, user: { uid: payload.sub, googleId, email, emailVerified: true } };
    }
  }

  const token = extractBearerToken(authorizationHeader);
  if (!token) {
    return { ok: false, reason: 'Sign in with Google to use this feature.' };
  }

  try {
    const certs = await fetchGoogleFirebaseCerts(false);
    const firstTry = verifyFirebaseJwtWithCerts(token, { projectId, certs });
    if (firstTry.ok || firstTry.reason !== 'Unknown token signing key.') {
      return firstTry;
    }

    // Key rotation fallback: refresh certificates once and re-verify
    const refreshedCerts = await fetchGoogleFirebaseCerts(true);
    return verifyFirebaseJwtWithCerts(token, { projectId, certs: refreshedCerts });
  } catch {
    return { ok: false, unavailable: true, reason: 'Could not verify authentication right now. Please try again.' };
  }
}
