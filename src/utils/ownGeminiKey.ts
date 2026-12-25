import { useSyncExternalStore } from 'react';
import { announceMakerChange, subscribeToMakers } from './makers';

/**
 * The reader's own Gemini key. It stays in this browser. KanaPanel's server gets it only with the
 * requests that convert a comic; voices and translations send it straight to Google. It is not saved
 * to the account, and signing out removes it.
 */
const STORAGE_KEY = 'kanapanel.own_gemini_key.v1';
const KEY_RE = /^[A-Za-z0-9._-]{20,200}$/;

export function isGeminiKeyShape(key: string): boolean {
  return KEY_RE.test(key.trim());
}

export function loadOwnGeminiKey(): string {
  try {
    const key = window.localStorage.getItem(STORAGE_KEY) ?? '';
    return isGeminiKeyShape(key) ? key : '';
  } catch {
    return '';
  }
}

export function saveOwnGeminiKey(key: string): void {
  try {
    if (key) window.localStorage.setItem(STORAGE_KEY, key.trim());
    else window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Storage is blocked: the key cannot be kept
  }
  announceMakerChange();
}

export function useOwnGeminiKey(): string {
  return useSyncExternalStore(subscribeToMakers, loadOwnGeminiKey);
}

export function ownKeyHeaders(): Record<string, string> {
  const key = loadOwnGeminiKey();
  return key ? { 'X-Gemini-Key': key } : {};
}
