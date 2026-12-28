import type { ReaderSettings } from '../types/reader';
import { readScopedStorage } from './profileStorage';
import { DEFAULT_SETTINGS, sanitizeSettings, SETTINGS_STORAGE_KEY } from './readerState';

/** The settings that a profile has on this device. */
export function loadInitialSettings(profileId: string): ReaderSettings {
  try {
    const raw = readScopedStorage(window.localStorage, SETTINGS_STORAGE_KEY, profileId);
    if (!raw) return { ...DEFAULT_SETTINGS };
    return sanitizeSettings(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}
