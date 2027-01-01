import { menuLanguage, t } from '../i18n/messages';
import { languageLabel, menuLanguageName } from '../i18n/languageNames';
import type { ThemeId } from '../types/reader';
import { Select } from '../ui/components';
import { ACCENT_OPTIONS, DENSITY_OPTIONS, type AppAppearance } from '../utils/appAppearance';
import { THEME_OPTIONS } from '../utils/readerState';
import { readerLanguages } from '../utils/languages';

const MENU_TEXT_SIZES = Array.from({ length: 24 }, (_, index) => 85 + index * 5);

export function StudyLanguageControl({ languages, language, onChange }: {
  languages: readonly string[];
  language: string;
  onChange: (language: string) => void;
}) {
  const options = [...new Set(languages)].filter(Boolean)
    .sort((a, b) => menuLanguageName(a).localeCompare(menuLanguageName(b), menuLanguage()));
  const { mine, withMenus, withoutMenus } = readerLanguages(language, menuLanguageName, menuLanguage());
  const more = [...mine, ...withMenus, ...withoutMenus].filter(code => code && !options.includes(code));
  const option = (code: string) => <option key={code} value={code}>{languageLabel(code)}</option>;
  return (
    <Select label={t('What language do you want to learn?')} value={language} onChange={event => onChange(event.currentTarget.value)}
      data-testid="study-language">
      <option value="">{t('Default')}</option>
      {options.map(option)}
      <optgroup label={t('More languages')}>{more.map(option)}</optgroup>
    </Select>
  );
}

export function ThemeControl({ theme, onChange }: { theme: ThemeId; onChange: (theme: ThemeId) => void }) {
  return (
    <Select label={t('High-Contrast Theme')} value={theme}
      onChange={event => onChange(event.currentTarget.value as ThemeId)} data-testid="setup-theme">
      {THEME_OPTIONS.map(({ id, label }) => <option key={id} value={id}>{t(label)}</option>)}
    </Select>
  );
}

export function AccentControl({ accent, onChange }: {
  accent: AppAppearance['accent'];
  onChange: (accent: AppAppearance['accent']) => void;
}) {
  return (
    <Select label={t('Accent colour')} value={accent} onChange={event => onChange(event.currentTarget.value as AppAppearance['accent'])}
      data-testid="app-accent">
      {ACCENT_OPTIONS.map(({ id, label }) => <option key={id} value={id}>{t(label)}</option>)}
    </Select>
  );
}

export function DisplaySizeControls({ appearance, onChange }: {
  appearance: AppAppearance;
  onChange: (appearance: AppAppearance) => void;
}) {
  const percent = new Intl.NumberFormat(menuLanguage(), { style: 'percent' });
  return (
    <>
      <Select label={t('Menu text size')} value={appearance.menuScale}
        onChange={event => onChange({ ...appearance, menuScale: Number(event.currentTarget.value) as AppAppearance['menuScale'] })}
        data-testid="app-text-scale">
        {MENU_TEXT_SIZES.map(size => <option key={size} value={size}>{percent.format(size / 100)}</option>)}
      </Select>
      <Select label={t('Display size')} value={appearance.density}
        onChange={event => onChange({ ...appearance, density: event.currentTarget.value as AppAppearance['density'] })}
        data-testid="app-density">
        {DENSITY_OPTIONS.map(({ id, label }) => <option key={id} value={id}>{t(label)}</option>)}
      </Select>
    </>
  );
}
