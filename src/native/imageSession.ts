import type { User } from 'firebase/auth';
import { getFirebaseAuthHeaders } from '../firebase';
import { resolveApiUrl } from '../utils/profileStorage';
import { setImageServer } from './devicePaths';

/** Saved as `uid:time:token`, so comics open at once the next time the app starts. */
const STORAGE_KEY = 'kanapanel.image_session.v1';
const TRUST_FOR_MS = 6 * 24 * 60 * 60 * 1000;
/** Not sooner: the token is in the image addresses, so a new one makes the phone load every image again. */
const RENEW_AFTER_MS = 3 * 24 * 60 * 60 * 1000;

const imageBase = () => resolveApiUrl('/').replace(/\/$/, '');

/** Uses the token of an earlier start. Returns its age, or Infinity when there is none to use. */
export function restoreImageSession(readerUid: string): number {
  const [uid, savedAt, token] = (window.localStorage.getItem(STORAGE_KEY) ?? '').split(':');
  const age = uid === readerUid && token ? Date.now() - Number(savedAt) : Infinity;
  if (!(age < TRUST_FOR_MS)) return Infinity;
  setImageServer({ base: imageBase(), token });
  return age;
}

/** Lets the app load images of comics in this reader's account. Returns false when it cannot. */
export async function startImageSession(user: User): Promise<boolean> {
  const age = restoreImageSession(user.uid);
  if (age < RENEW_AFTER_MS) return true;
  try {
    const res = await fetch(resolveApiUrl('/api/session'), { method: 'POST', headers: await getFirebaseAuthHeaders() });
    const { imageToken } = (await res.json()) as { imageToken?: string };
    if (!res.ok || !imageToken) return age < TRUST_FOR_MS;
    window.localStorage.setItem(STORAGE_KEY, `${user.uid}:${Date.now()}:${imageToken}`);
    setImageServer({ base: imageBase(), token: imageToken });
    return true;
  } catch {
    return age < TRUST_FOR_MS;
  }
}

export function endImageSession(): void {
  window.localStorage.removeItem(STORAGE_KEY);
  setImageServer(null);
}
