import type { ThemeId } from '../types/reader';
import { accentForeground, type AppAppearance } from './appearanceModel';

const spacingRatio = { tight: 0.85, normal: 1, relaxed: 1.2 };
const iconRatio = { small: 0.85, medium: 1, large: 1.2 };
const lightThemes = new Set(['light-hc', 'sepia', 'paper', 'matcha', 'sakura', 'ocean']);

export function applyAppearanceToDocument(appearance: AppAppearance, legacyTheme: ThemeId, systemDark: boolean): boolean {
  const root = document.documentElement;
  const theme = appearance.theme === 'default' ? legacyTheme : appearance.theme;
  root.dataset.theme = {
    system: systemDark ? 'dark-hc' : 'light-hc',
    light: 'light-hc',
    dark: 'dark-hc',
    contrast: 'yellow-black',
  }[theme as 'system' | 'light' | 'dark' | 'contrast'] ?? theme;
  const isLight = lightThemes.has(root.dataset.theme);
  root.dataset.paletteBase = isLight ? 'light' : 'dark';
  root.dataset.density = appearance.density;
  root.dataset.accent = appearance.accent;
  const setScale = (name: string, value: number, percentage = false) => {
    if (value === 1) root.style.removeProperty(name);
    else root.style.setProperty(name, percentage ? `${Math.round(value * 100)}%` : String(value));
  };
  setScale('--app-text-scale', appearance.menuScale / 100, true);
  setScale('--app-ui-scale', appearance.uiScale / 100);
  setScale('--app-study-scale', appearance.studyScale / 100);
  setScale('--app-translation-scale', appearance.translationScale / 100);
  setScale('--app-furigana-scale', appearance.furiganaScale / 100);
  setScale('--app-line-spacing', spacingRatio[appearance.lineSpacing]);
  setScale('--app-card-spacing', spacingRatio[appearance.cardSpacing]);
  setScale('--app-icon-scale', iconRatio[appearance.icons]);
  root.style.setProperty('--app-reader-width', `${72 * appearance.readerWidth / 100}rem`);
  root.style.setProperty('--app-sidebar-width', `${appearance.sidebarWidth}px`);
  root.style.setProperty('--app-accent', appearance.customAccent);
  root.style.setProperty('--app-accent-foreground', accentForeground(appearance.customAccent));
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', getComputedStyle(root).getPropertyValue('--reader-bg').trim());
  return isLight;
}
