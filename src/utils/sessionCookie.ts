import crypto from 'node:crypto';

/**
 * Images are loaded by <img>, which cannot send an Authorization header. After sign-in the browser
 * swaps its Firebase token for this signed cookie. It only ever allows reading: every request that
 * changes something still needs the Firebase token.
 *
 * The phone app runs on its own origin, where browsers block this cookie, so it puts the same token
 * in the address of each image instead.
 */
export const SESSION_COOKIE = 'kanapanel_session';
export const SESSION_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

const sign = (body: string, secret: Buffer) =>
  crypto.createHmac('sha256', secret).update(`session:${body}`).digest('base64url');

export function createSessionToken(uid: string, secret: Buffer, now = Date.now()): string {
  const body = `${Buffer.from(uid).toString('base64url')}.${now + SESSION_MAX_AGE_MS}`;
  return `${body}.${sign(body, secret)}`;
}

/** The cookie header without the session, for requests that are passed on to another server. */
export function withoutSessionCookie(cookieHeader: string): string {
  return cookieHeader
    .split(';')
    .map((part) => part.trim())
    .filter((part) => part && part.split('=')[0].trim() !== SESSION_COOKIE)
    .join('; ');
}

/** Returns the signed-in user's ID, or null for a missing, expired or altered cookie. */
export function readSessionCookie(
  cookieHeader: string | undefined,
  secret: Buffer,
  now = Date.now()
): string | null {
  const token = (cookieHeader ?? '')
    .split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${SESSION_COOKIE}=`))
    ?.slice(SESSION_COOKIE.length + 1);
  return readSessionToken(token, secret, now);
}

/** Returns the signed-in user's ID, or null for a missing, expired or altered token. */
export function readSessionToken(token: unknown, secret: Buffer, now = Date.now()): string | null {
  if (typeof token !== 'string') return null;
  const [uid, expires, signature, ...rest] = token.split('.');
  if (!uid || !expires || !signature || rest.length > 0) return null;
  const expected = Buffer.from(sign(`${uid}.${expires}`, secret));
  const given = Buffer.from(signature);
  if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) return null;
  return Number(expires) > now ? Buffer.from(uid, 'base64url').toString() : null;
}
