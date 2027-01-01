import type { ThemeId } from '../types/reader';
import {
  APPEARANCE_RANGES, appearanceScaleKeys, DENSITY_OPTIONS, ICON_OPTIONS, isAccentHex,
  SPACING_OPTIONS, THEME_PALETTES, type AppAppearance, type AppearanceTheme,
} from './appearanceModel';

export const PORTABLE_APPEARANCE_FORMAT = 'language-apps-appearance';
export const PORTABLE_APPEARANCE_VERSION = 1;
const legacyThemes: Record<ThemeId, AppearanceTheme> = {
  'dark-hc': 'dark', 'light-hc': 'light', sepia: 'paper', 'yellow-black': 'contrast',
};
const stockAccents = { blue: '#78DBFF', green: '#8CF1DC', purple: '#D5B4FF' } as const;

export function exportAppearance(appearance: AppAppearance, legacyTheme: ThemeId): string {
  const { theme, accent, customAccent, density, uiScale, menuScale, studyScale, translationScale, furiganaScale, lineSpacing, cardSpacing, icons } = appearance;
  return JSON.stringify({
    format: PORTABLE_APPEARANCE_FORMAT, version: PORTABLE_APPEARANCE_VERSION,
    theme: theme === 'default' ? legacyThemes[legacyTheme] : theme,
    accent: accent === 'custom' ? customAccent : accent === 'default' ? 'default' : stockAccents[accent],
    density, uiScale, menuScale, studyScale, translationScale, furiganaScale, lineSpacing, cardSpacing, icons,
  }, null, 2) + '\n';
}

/** One invalid recognized value rejects the whole import. Omitted settings retain their current values. */
export function importAppearance(text: string, current: AppAppearance): AppAppearance | null {
  try {
    const raw = JSON.parse(text) as Record<string, unknown> | null;
    if (!raw || raw.format !== PORTABLE_APPEARANCE_FORMAT || raw.version !== PORTABLE_APPEARANCE_VERSION) return null;
    if (![...appearanceScaleKeys, 'theme', 'accent', 'density', 'lineSpacing', 'cardSpacing', 'icons'].some(key => key in raw)) return null;
    const next = { ...current };
    const theme = THEME_PALETTES.find(({ id }) => id === raw.theme);
    const density = DENSITY_OPTIONS.find(({ id }) => id === raw.density);
    const lineSpacing = SPACING_OPTIONS.find(({ id }) => id === raw.lineSpacing);
    const cardSpacing = SPACING_OPTIONS.find(({ id }) => id === raw.cardSpacing);
    const icons = ICON_OPTIONS.find(({ id }) => id === raw.icons);
    if (('theme' in raw && !theme) || ('density' in raw && !density) || ('lineSpacing' in raw && !lineSpacing)
        || ('cardSpacing' in raw && !cardSpacing) || ('icons' in raw && !icons)) return null;
    if (theme) next.theme = theme.id;
    if (density) next.density = density.id;
    if (lineSpacing) next.lineSpacing = lineSpacing.id;
    if (cardSpacing) next.cardSpacing = cardSpacing.id;
    if (icons) next.icons = icons.id;
    if ('accent' in raw) {
      if (raw.accent === 'default') next.accent = 'default';
      else if (isAccentHex(raw.accent)) {
        next.accent = 'custom';
        next.customAccent = raw.accent;
      } else return null;
    }
    for (const key of appearanceScaleKeys) {
      if (!(key in raw)) continue;
      const value = raw[key];
      const { min, max } = APPEARANCE_RANGES[key];
      if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) return null;
      next[key] = value;
    }
    return next;
  } catch {
    return null;
  }
}
