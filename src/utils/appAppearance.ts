import { sanitizeAppearance, type AppAppearance } from './appearanceModel';
export { ACCENT_OPTIONS, DEFAULT_APPEARANCE, DENSITY_OPTIONS, type AppAppearance } from './appearanceModel';
import { cleanLanguage } from './languages';
import { readScopedStorage, type StorageLike } from './profileStorage';
import { SETTINGS_STORAGE_KEY } from './readerState';

export const APPEARANCE_KEY = 'kanapanel.appearance.v1';
export const SETUP_KEY = 'kanapanel.setup.v1';
export const SETUP_THEME_KEY = 'kanapanel.setup_theme.v1';
export const STUDY_LANGUAGE_KEY = 'kanapanel.study_language.v1';

export function loadAppearance(storage: StorageLike): AppAppearance {
  try {
    return sanitizeAppearance(JSON.parse(storage.getItem(APPEARANCE_KEY) ?? 'null'));
  } catch {
    return sanitizeAppearance(null);
  }
}

export function needsSetup(storage: StorageLike, profileId: string): boolean {
  try {
    const status = storage.getItem(SETUP_KEY);
    if (status === 'done') return false;
    if (status === 'pending') return true;
    return readScopedStorage(storage, SETTINGS_STORAGE_KEY, profileId) === null;
  } catch {
    return true;
  }
}

export function saveDevicePreference(storage: StorageLike, key: string, value: string) {
  try {
    storage.setItem(key, value);
  } catch {
    // The current session can still use the choice when device storage is unavailable.
  }
}

export function loadStudyLanguage(storage: StorageLike, profileId: string): string {
  return cleanLanguage(readScopedStorage(storage, STUDY_LANGUAGE_KEY, profileId)) ?? '';
}
