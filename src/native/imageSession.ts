import type { User } from 'firebase/auth';
import { getFirebaseAuthHeaders } from '../firebase';
import { resolveApiUrl } from '../utils/profileStorage';
import { setImageServer } from './devicePaths';

/** Saved as `uid:time:token`, so comics open at once the next time the app starts. */
const STORAGE_KEY = 'kanapanel.image_session.v1';
const TRUST_FOR_MS = 6 * 24 * 60 * 60 * 1000;
const RENEW_AFTER_MS = 12 * 60 * 60 * 1000;

const imageBase = () => resolveApiUrl('/').replace(/\/$/, '');

/** Lets the app load images of comics in this reader's account. Returns false when it cannot. */
export async function startImageSession(user: User): Promise<boolean> {
  const [uid, savedAt, saved] = (window.localStorage.getItem(STORAGE_KEY) ?? '').split(':');
  const age = uid === user.uid && saved ? Date.now() - Number(savedAt) : Infinity;
  if (age < TRUST_FOR_MS) setImageServer({ base: imageBase(), token: saved });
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
