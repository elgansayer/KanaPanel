import { useSyncExternalStore } from 'react';
import { announceMakerChange, subscribeToMakers } from './makers';
import type { KeyId } from './services';

/**
 * The reader's own keys. They stay on this device and go straight to the company they belong to.
 * KanaPanel's server gets only the Gemini key, and only with the requests that convert a comic. Keys are
 * not saved to the account, and signing out removes them.
 */
const GEMINI_STORAGE_KEY = 'kanapanel.own_gemini_key.v1';
const STORAGE_KEY = 'kanapanel.own_keys.v1';
/** The server accepts a Gemini key only in this shape. */
const GEMINI_KEY_RE = /^[A-Za-z0-9._-]{20,200}$/;
const KEY_RE = /^[\x21-\x7e]{20,500}$/;
const SERVER_KEY_RE = /^[\x21-\x7e]{1,500}$/;

export function isKeyShape(id: KeyId, key: string): boolean {
  return (id === 'gemini' ? GEMINI_KEY_RE : id === 'server' ? SERVER_KEY_RE : KEY_RE).test(key.trim());
}

function loadOthers(): Record<string, unknown> {
  const parsed: unknown = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? '{}');
  return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
}

export function loadOwnKey(id: KeyId): string {
  try {
    const key = id === 'gemini' ? window.localStorage.getItem(GEMINI_STORAGE_KEY) : loadOthers()[id];
    return typeof key === 'string' && isKeyShape(id, key) ? key : '';
  } catch {
    return '';
  }
}

export function saveOwnKey(id: KeyId, key: string): void {
  try {
    if (id !== 'gemini') {
      const { [id]: _, ...others } = loadOthers();
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(key ? { ...others, [id]: key.trim() } : others));
    } else if (key) window.localStorage.setItem(GEMINI_STORAGE_KEY, key.trim());
    else window.localStorage.removeItem(GEMINI_STORAGE_KEY);
  } catch {
    // Storage is blocked: the key cannot be kept
  }
  announceMakerChange();
}

export function clearOwnKeys(): void {
  try {
    window.localStorage.removeItem(GEMINI_STORAGE_KEY);
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Storage is blocked: there is nothing to remove
  }
  announceMakerChange();
}

export function useOwnKey(id: KeyId): string {
  return useSyncExternalStore(subscribeToMakers, () => loadOwnKey(id));
}

export function ownKeyHeaders(): Record<string, string> {
  const key = loadOwnKey('gemini');
  return key ? { 'X-Gemini-Key': key } : {};
}
