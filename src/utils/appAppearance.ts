import { msg } from '../i18n/messages';
import { cleanLanguage } from './languages';
import { readScopedStorage, type StorageLike } from './profileStorage';
import { SETTINGS_STORAGE_KEY } from './readerState';

export const APPEARANCE_KEY = 'kanapanel.appearance.v1';
export const SETUP_KEY = 'kanapanel.setup.v1';
export const SETUP_THEME_KEY = 'kanapanel.setup_theme.v1';
export const STUDY_LANGUAGE_KEY = 'kanapanel.study_language.v1';

export const DENSITY_OPTIONS = [
  { id: 'compact', label: msg('Compact') },
  { id: 'standard', label: msg('Standard') },
  { id: 'large', label: msg('Large') },
] as const;

export const ACCENT_OPTIONS = [
  { id: 'default', label: msg('Default') },
  { id: 'blue', label: msg('Blue') },
  { id: 'green', label: msg('Green') },
  { id: 'purple', label: msg('Purple') },
] as const;

export const MENU_TEXT_SIZES = [100, 115, 135, 160, 200] as const;

export interface AppAppearance {
  density: typeof DENSITY_OPTIONS[number]['id'];
  accent: typeof ACCENT_OPTIONS[number]['id'];
  textScale: typeof MENU_TEXT_SIZES[number];
}

export const DEFAULT_APPEARANCE: AppAppearance = {
  density: 'standard',
  accent: 'default',
  textScale: 100,
};

export function loadAppearance(storage: StorageLike): AppAppearance {
  try {
    const saved = JSON.parse(storage.getItem(APPEARANCE_KEY) ?? 'null') as Partial<AppAppearance> | null;
    return {
      density: DENSITY_OPTIONS.find(({ id }) => id === saved?.density)?.id ?? DEFAULT_APPEARANCE.density,
      accent: ACCENT_OPTIONS.find(({ id }) => id === saved?.accent)?.id ?? DEFAULT_APPEARANCE.accent,
      textScale: MENU_TEXT_SIZES.find(size => size === saved?.textScale) ?? DEFAULT_APPEARANCE.textScale,
    };
  } catch {
    return DEFAULT_APPEARANCE;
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
