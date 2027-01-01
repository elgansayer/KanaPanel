import { msg } from '../i18n/messages';

export const THEME_PALETTES = [
  { id: 'system', label: msg('System') }, { id: 'light', label: msg('Light High-Contrast') },
  { id: 'dark', label: msg('Dark High-Contrast') }, { id: 'paper', label: msg('Paper') },
  { id: 'midnight', label: msg('Midnight') }, { id: 'oled', label: 'OLED' },
  { id: 'matcha', label: msg('Matcha') }, { id: 'sakura', label: msg('Sakura') },
  { id: 'ocean', label: msg('Ocean') }, { id: 'contrast', label: msg('High Contrast') },
] as const;

export const APPEARANCE_RANGES = {
  uiScale: { min: 80, max: 140, label: msg('Interface size') },
  menuScale: { min: 85, max: 200, label: msg('Menu text size') },
  studyScale: { min: 80, max: 250, label: msg('Study text size') },
  translationScale: { min: 80, max: 200, label: msg('Translation size') },
  furiganaScale: { min: 75, max: 200, label: msg('Furigana size') },
} as const;

export const SPACING_OPTIONS = [
  { id: 'tight', label: msg('Compact') }, { id: 'normal', label: msg('Normal') },
  { id: 'relaxed', label: msg('Relaxed') },
] as const;
export const ICON_OPTIONS = [
  { id: 'small', label: msg('Small') }, { id: 'medium', label: msg('Medium') }, { id: 'large', label: msg('Large') },
] as const;
export const DENSITY_OPTIONS = [
  { id: 'compact', label: msg('Compact') }, { id: 'standard', label: msg('Standard') }, { id: 'large', label: msg('Large') },
] as const;
export const ACCENT_OPTIONS = [
  { id: 'default', label: msg('Default') }, { id: 'blue', label: msg('Blue') }, { id: 'green', label: msg('Green') },
  { id: 'purple', label: msg('Purple') }, { id: 'custom', label: msg('Custom') },
] as const;

export type AppearanceScale = keyof typeof APPEARANCE_RANGES;
export const appearanceScaleKeys = Object.keys(APPEARANCE_RANGES) as AppearanceScale[];
export type AppearanceTheme = typeof THEME_PALETTES[number]['id'];

export interface AppAppearance extends Record<AppearanceScale, number> {
  density: typeof DENSITY_OPTIONS[number]['id'];
  accent: typeof ACCENT_OPTIONS[number]['id'];
  customAccent: string;
  theme: AppearanceTheme | 'default';
  lineSpacing: typeof SPACING_OPTIONS[number]['id'];
  cardSpacing: typeof SPACING_OPTIONS[number]['id'];
  icons: typeof ICON_OPTIONS[number]['id'];
  libraryLayout: 'auto' | 'grid' | 'list';
  tabletSplit: boolean;
  desktopSidebar: boolean;
  readerWidth: number;
  sidebarWidth: number;
  keepSettingsExpanded: boolean;
}

type PresetValues = Pick<AppAppearance, AppearanceScale | 'density' | 'lineSpacing' | 'cardSpacing' | 'icons'>;
const sizingDefaults: PresetValues = {
  density: 'standard', uiScale: 100, menuScale: 100, studyScale: 100, translationScale: 100,
  furiganaScale: 100, lineSpacing: 'normal', cardSpacing: 'normal', icons: 'medium',
};

export const DEFAULT_APPEARANCE: AppAppearance = {
  ...sizingDefaults,
  accent: 'default', customAccent: '#4275ba', theme: 'default',
  libraryLayout: 'auto', tabletSplit: false, desktopSidebar: true,
  readerWidth: 100, sidebarWidth: 340, keepSettingsExpanded: false,
};

export const APPEARANCE_PRESETS = [
  { id: 'compact', label: msg('Compact'), values: { ...sizingDefaults, density: 'compact', uiScale: 90, cardSpacing: 'tight', icons: 'small' } },
  { id: 'comfortable', label: msg('Comfortable'), values: sizingDefaults },
  { id: 'spacious', label: msg('Spacious'), values: { ...sizingDefaults, density: 'large', uiScale: 110, cardSpacing: 'relaxed', lineSpacing: 'relaxed', icons: 'large' } },
  { id: 'easy-reading', label: msg('Easy Reading'), values: { ...sizingDefaults, density: 'large', menuScale: 120, studyScale: 150, furiganaScale: 130, translationScale: 130, lineSpacing: 'relaxed', icons: 'large' } },
] as const satisfies readonly { id: string; label: string; values: PresetValues }[];

export type PresetId = typeof APPEARANCE_PRESETS[number]['id'];
export function applyPreset(appearance: AppAppearance, id: PresetId): AppAppearance {
  return { ...appearance, ...APPEARANCE_PRESETS.find(preset => preset.id === id)!.values };
}

export function appearancePreset(appearance: AppAppearance): PresetId | 'custom' {
  return APPEARANCE_PRESETS.find(({ values }) =>
    (Object.keys(values) as (keyof PresetValues)[]).every(key => values[key] === appearance[key]),
  )?.id ?? 'custom';
}

export function boundedAppearanceValue(value: unknown, min: number, max: number, fallback: number): number {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max ? value : fallback;
}

export function isAccentHex(value: unknown): value is string {
  return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);
}

export function sanitizeAppearance(raw: unknown): AppAppearance {
  const saved = raw && typeof raw === 'object' ? raw as Partial<AppAppearance> & { textScale?: unknown } : {};
  const result: AppAppearance = {
    ...DEFAULT_APPEARANCE,
    density: DENSITY_OPTIONS.find(({ id }) => id === saved.density)?.id ?? 'standard',
    accent: ACCENT_OPTIONS.find(({ id }) => id === saved.accent)?.id ?? 'default',
    customAccent: isAccentHex(saved.customAccent) ? saved.customAccent : DEFAULT_APPEARANCE.customAccent,
    theme: THEME_PALETTES.find(({ id }) => id === saved.theme)?.id ?? 'default',
    lineSpacing: SPACING_OPTIONS.find(({ id }) => id === saved.lineSpacing)?.id ?? 'normal',
    cardSpacing: SPACING_OPTIONS.find(({ id }) => id === saved.cardSpacing)?.id ?? 'normal',
    icons: ICON_OPTIONS.find(({ id }) => id === saved.icons)?.id ?? 'medium',
    libraryLayout: saved.libraryLayout === 'grid' || saved.libraryLayout === 'list' ? saved.libraryLayout : 'auto',
    tabletSplit: saved.tabletSplit === true,
    desktopSidebar: saved.desktopSidebar !== false,
    readerWidth: boundedAppearanceValue(saved.readerWidth, 60, 140, DEFAULT_APPEARANCE.readerWidth),
    sidebarWidth: boundedAppearanceValue(saved.sidebarWidth, 260, 480, DEFAULT_APPEARANCE.sidebarWidth),
    keepSettingsExpanded: saved.keepSettingsExpanded === true,
  };
  for (const key of appearanceScaleKeys) {
    const { min, max } = APPEARANCE_RANGES[key];
    result[key] = boundedAppearanceValue(saved[key] ?? (key === 'menuScale' ? saved.textScale : undefined), min, max, 100);
  }
  return result;
}

export function accentForeground(accent: string): string {
  const [r, g, b] = [1, 3, 5].map(start => {
    const value = parseInt(accent.slice(start, start + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.179 ? '#000000' : '#ffffff';
}
