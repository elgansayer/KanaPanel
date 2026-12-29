import { resolveAppFileUrl } from '../native/devicePaths';
/**
 * Per-profile client storage isolation and native/web API URL resolution.
 * Ensures Guest and each signed-in user UID have completely isolated local
 * preferences, reading progress, bookmarks, Language Island, custom series,
 * and cached chapter/manifest records on shared devices.
 */

export const COMIC_LANGUAGE_STORAGE_KEY = 'kanapanel.comic_language.v1';
export const GUEST_PROFILE_ID = 'guest';
export const LAST_ACTIVE_PROFILE_KEY = 'kanapanel.active_profile.v1';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/**
 * Sanitizes a Firebase UID or returns `'guest'` when signed out or invalid.
 */
export function normalizeProfileId(uid?: string | null): string {
  if (!uid || typeof uid !== 'string') return GUEST_PROFILE_ID;
  const trimmed = uid.trim();
  if (!trimmed || trimmed === GUEST_PROFILE_ID) return GUEST_PROFILE_ID;
  const cleaned = trimmed.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
  return cleaned || GUEST_PROFILE_ID;
}

/**
 * Builds a profile-scoped localStorage or cache key.
 */
export function scopedStorageKey(baseKey: string, profileId: string): string {
  const safeProfile = normalizeProfileId(profileId);
  return `${baseKey}::${safeProfile}`;
}

/**
 * Reads a profile-scoped value from storage.
 * For `'guest'` only, transparently falls back to a legacy unscoped key once
 * so existing local readers retain their progress on upgrade without ever
 * leaking guest data into a signed-in user's profile.
 */
export function readScopedStorage(
  storage: StorageLike | null | undefined,
  baseKey: string,
  profileId: string
): string | null {
  if (!storage) return null;
  const safeProfile = normalizeProfileId(profileId);
  const scopedKey = scopedStorageKey(baseKey, safeProfile);
  try {
    const scopedValue = storage.getItem(scopedKey);
    if (scopedValue !== null) return scopedValue;

    if (safeProfile === GUEST_PROFILE_ID) {
      const legacyValue = storage.getItem(baseKey);
      if (legacyValue !== null) {
        try {
          storage.setItem(scopedKey, legacyValue);
        } catch {
          // Ignore quota errors during migration
        }
        return legacyValue;
      }
    }
    return null;
  } catch {
    return null;
  }
}

export function writeScopedStorage(
  storage: StorageLike | null | undefined,
  baseKey: string,
  profileId: string,
  value: string
): void {
  if (!storage) return;
  try {
    storage.setItem(scopedStorageKey(baseKey, profileId), value);
  } catch {
    // Ignore storage quota errors
  }
}

export function removeScopedStorage(
  storage: StorageLike | null | undefined,
  baseKey: string,
  profileId: string
): void {
  if (!storage) return;
  try {
    storage.removeItem(scopedStorageKey(baseKey, profileId));
  } catch {
    // Ignore storage errors
  }
}

/**
 * Deletes every listed baseKey scoped to `profileId`.
 * For `'guest'`, also removes legacy unscoped keys so "Clear Local Data" is thorough.
 */
export function clearProfileStorage(
  storage: StorageLike | null | undefined,
  profileId: string,
  baseKeys: readonly string[]
): void {
  if (!storage) return;
  const safeProfile = normalizeProfileId(profileId);
  for (const baseKey of baseKeys) {
    try {
      storage.removeItem(scopedStorageKey(baseKey, safeProfile));
      if (safeProfile === GUEST_PROFILE_ID) {
        storage.removeItem(baseKey);
      }
    } catch {
      // Ignore storage errors
    }
  }
}

export function getLastActiveProfileId(storage: StorageLike | null | undefined): string {
  if (!storage) return GUEST_PROFILE_ID;
  try {
    return normalizeProfileId(storage.getItem(LAST_ACTIVE_PROFILE_KEY));
  } catch {
    return GUEST_PROFILE_ID;
  }
}

export function setLastActiveProfileId(
  storage: StorageLike | null | undefined,
  profileId: string
): void {
  if (!storage) return;
  try {
    storage.setItem(LAST_ACTIVE_PROFILE_KEY, normalizeProfileId(profileId));
  } catch {
    // Ignore storage errors
  }
}

/**
 * Validates an optional backend origin (`VITE_API_BASE_URL`) used when running
 * inside a native iOS/Android Capacitor WebView where `/api/*` requests must
 * target the deployed HTTPS backend server.
 */
export function sanitizeApiBaseUrl(rawBase?: string | null): string {
  const trimmed = (rawBase ?? '').trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase();
    const isLocalDev = host === 'localhost' || host === '127.0.0.1';
    if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && isLocalDev)) {
      return '';
    }
    return parsed.origin + parsed.pathname.replace(/\/+$/, '');
  } catch {
    return '';
  }
}

/**
 * Resolves an internal relative `/api/...` or `/data/...` path against the
 * configured `VITE_API_BASE_URL` (empty on web -> stays same-origin relative).
 * Already-absolute `https://` URLs are returned unchanged; unsafe schemes are rejected.
 */
export function resolveApiUrl(path: string, explicitBase?: string): string {
  const trimmed = path.trim();
  if (!trimmed) return '';

  const appFile = resolveAppFileUrl(trimmed);
  if (appFile !== null) return appFile;

  // Reject protocol-relative URLs like //evil.com
  if (trimmed.startsWith('//')) {
    return '';
  }

  // Already absolute http(s) URL
  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }

  // Reject javascript:, data:, vbscript:, file:, etc.
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)) {
    return '';
  }

  const normalizedPath = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  const rawBase =
    explicitBase !== undefined
      ? explicitBase
      : typeof import.meta !== 'undefined' &&
        (import.meta as unknown as { env?: Record<string, string | undefined> }).env
      ? (import.meta as unknown as { env: Record<string, string | undefined> }).env.VITE_API_BASE_URL
      : '';
  const safeBase = sanitizeApiBaseUrl(rawBase);
  return safeBase ? `${safeBase}${normalizedPath}` : normalizedPath;
}
