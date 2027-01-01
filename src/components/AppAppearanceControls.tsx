import { useId, useState, type ReactNode } from 'react';
import { menuLanguage, t } from '../i18n/messages';
import { languageLabel, menuLanguageName } from '../i18n/languageNames';
import type { ThemeId } from '../types/reader';
import { Button, Select, Switch } from '../ui/components';
import {
  ACCENT_OPTIONS, APPEARANCE_PRESETS, APPEARANCE_RANGES, DENSITY_OPTIONS, DEFAULT_APPEARANCE, ICON_OPTIONS, SPACING_OPTIONS,
  THEME_PALETTES, appearancePreset, appearanceScaleKeys, applyPreset, type AppAppearance,
} from '../utils/appearanceModel';
import { saveDevicePreference } from '../utils/appAppearance';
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

export function ThemeControl({ theme, appearance, onChange }: {
  theme: ThemeId;
  appearance: AppAppearance;
  onChange: (appearance: AppAppearance, theme: ThemeId) => void;
}) {
  return (
    <Select label={t('High-Contrast Theme')} value={appearance.theme === 'default' ? theme : appearance.theme}
      onChange={event => {
        const value = event.currentTarget.value;
        const palette = THEME_PALETTES.find(({ id }) => id === value);
        if (palette) onChange({ ...appearance, theme: palette.id }, theme);
        else onChange({ ...appearance, theme: 'default' }, value as ThemeId);
      }} data-testid="setup-theme">
      {THEME_OPTIONS.map(({ id, label }) => <option key={id} value={id}>{t(label)}</option>)}
      {THEME_PALETTES.map(({ id, label }) => <option key={id} value={id}>{t(label)}</option>)}
    </Select>
  );
}

export function AccentControl({ appearance, onChange }: AppearanceControlProps) {
  const colourId = useId();
  return (
    <div className="space-y-2 min-w-0">
      <Select label={t('Accent colour')} value={appearance.accent} onChange={event => onChange({
        ...appearance, accent: event.currentTarget.value as AppAppearance['accent'],
      })} data-testid="app-accent">
        {ACCENT_OPTIONS.map(({ id, label }) => <option key={id} value={id}>{t(label)}</option>)}
      </Select>
      {appearance.accent === 'custom' && (
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor={colourId}>{t('Custom colour')}</label>
          <input id={colourId} type="color" value={appearance.customAccent} className="min-h-12 min-w-12"
            onChange={event => onChange({ ...appearance, customAccent: event.currentTarget.value })} />
        </div>
      )}
    </div>
  );
}

interface AppearanceControlProps {
  appearance: AppAppearance;
  onChange: (appearance: AppAppearance) => void;
}

export function DisplaySizeControls({ appearance, onChange }: AppearanceControlProps) {
  const percent = new Intl.NumberFormat(menuLanguage(), { style: 'percent' });
  const menuSizes = MENU_TEXT_SIZES.includes(appearance.menuScale) ? MENU_TEXT_SIZES
    : [...MENU_TEXT_SIZES, appearance.menuScale].sort((a, b) => a - b);
  return (
    <>
      <Select label={t('Menu text size')} value={appearance.menuScale}
        onChange={event => onChange({ ...appearance, menuScale: Number(event.currentTarget.value) })}
        data-testid="app-text-scale">
        {menuSizes.map(size => <option key={size} value={size}>{percent.format(size / 100)}</option>)}
      </Select>
      <Select label={t('Display size')} value={appearance.density}
        onChange={event => onChange({ ...appearance, density: event.currentTarget.value as AppAppearance['density'] })}
        data-testid="app-density">
        {DENSITY_OPTIONS.map(({ id, label }) => <option key={id} value={id}>{t(label)}</option>)}
      </Select>
    </>
  );
}

export function AppearanceDetails({ name, title, children }: { name: string; title: string; children: ReactNode }) {
  const key = `kanapanel.appearance.section.${name}`;
  const [open, setOpen] = useState(() => {
    try { return localStorage.getItem(key) === 'true'; } catch { return false; }
  });
  return (
    <details open={open} data-testid={`appearance-details-${name}`} onToggle={event => {
      const next = event.currentTarget.open;
      setOpen(next);
      saveDevicePreference(localStorage, key, String(next));
    }} className="rounded-xl border border-[var(--reader-border)] px-3">
      <summary className="min-h-12 py-3 cursor-pointer font-bold">{title}</summary>
      <div className="grid gap-3 pb-3">{children}</div>
    </details>
  );
}

export function AppearancePresets({ appearance, onChange }: AppearanceControlProps) {
  const preset = appearancePreset(appearance);
  const [editing, setEditing] = useState(false);
  return (
    <fieldset className="min-w-0">
      <legend className="mb-2 font-bold">{t('Display presets')}</legend>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,7rem),1fr))] gap-2">
        {APPEARANCE_PRESETS.map(({ id, label, values }) => (
          <Button key={id} type="button" aria-pressed={!editing && preset === id} data-testid={`appearance-preset-${id}`}
            className="min-w-0 flex-col" onPress={() => { setEditing(false); onChange(applyPreset(appearance, id)); }}>
            <span aria-hidden="true" className="w-12 rounded border p-1 flex flex-col items-start"
              style={{ gap: { tight: 2, normal: 4, relaxed: 6 }[values.cardSpacing] }}>
              <span className="w-full rounded bg-current opacity-70" style={{ height: 3 * values.studyScale / 100 }} />
              <span className="w-2/3 rounded bg-current opacity-60" style={{ height: 3 * values.studyScale / 100 }} />
              <span className="w-4/5 rounded bg-current opacity-40" style={{ height: 3 * values.studyScale / 100 }} />
            </span>
            <span className="min-w-0 break-words">{t(label)}</span>
          </Button>
        ))}
        <Button type="button" aria-pressed={editing || preset === 'custom'} aria-expanded={editing} data-testid="appearance-custom" onPress={() => setEditing(!editing)}>{t('Custom')}</Button>
      </div>
      {editing && <div className="mt-3 grid gap-3"><AppearanceSizing appearance={appearance} onChange={onChange} /></div>}
    </fieldset>
  );
}

export function AppearanceSizing({ appearance, onChange, readerOnly = false, onReset }: AppearanceControlProps & { readerOnly?: boolean; onReset?: () => void }) {
  const id = useId();
  const percent = new Intl.NumberFormat(menuLanguage(), { style: 'percent' });
  const keys = readerOnly ? appearanceScaleKeys.filter(key => key === 'studyScale' || key === 'translationScale' || key === 'furiganaScale') : appearanceScaleKeys;
  return (
    <>
      {keys.map(key => {
        const { min, max, label } = APPEARANCE_RANGES[key];
        return (
          <div key={key} className="grid gap-1 min-w-0">
            <div className="flex flex-wrap justify-between gap-x-2">
              <label htmlFor={`${id}-${key}`} className="font-semibold">{t(label)}</label>
              <output htmlFor={`${id}-${key}`}>{percent.format(appearance[key] / 100)}</output>
            </div>
            <input id={`${id}-${key}`} type="range" min={min} max={max} step={1} value={appearance[key]} className="w-full min-w-0 h-12"
              aria-valuetext={percent.format(appearance[key] / 100)} data-testid={`appearance-${key}`}
              onChange={event => onChange({ ...appearance, [key]: Number(event.currentTarget.value) })} />
          </div>
        );
      })}
      <Select label={t('Line spacing')} value={appearance.lineSpacing}
        onChange={event => onChange({ ...appearance, lineSpacing: event.currentTarget.value as AppAppearance['lineSpacing'] })}>
        {SPACING_OPTIONS.map(({ id, label }) => <option key={id} value={id}>{t(label)}</option>)}
      </Select>
      {!readerOnly && (
        <>
          <Select label={t('Card spacing')} value={appearance.cardSpacing}
            onChange={event => onChange({ ...appearance, cardSpacing: event.currentTarget.value as AppAppearance['cardSpacing'] })}>
            {SPACING_OPTIONS.map(({ id, label }) => <option key={id} value={id}>{t(label)}</option>)}
          </Select>
          <Select label={t('Icon size')} value={appearance.icons}
            onChange={event => onChange({ ...appearance, icons: event.currentTarget.value as AppAppearance['icons'] })}>
            {ICON_OPTIONS.map(({ id, label }) => <option key={id} value={id}>{t(label)}</option>)}
          </Select>
        </>
      )}
      <div>
        <Button type="button" data-testid="reset-appearance-text" onPress={() => {
          onChange(readerOnly ? {
            ...appearance, studyScale: 100, translationScale: 100, furiganaScale: 100, lineSpacing: 'normal',
          } : { ...appearance, ...APPEARANCE_PRESETS[1].values });
          onReset?.();
        }}>{t('Reset text size')}</Button>
      </div>
    </>
  );
}

export function LayoutControls({ appearance, onChange }: AppearanceControlProps) {
  const id = useId();
  return (
    <>
      <Select label={t('Library layout')} data-testid="appearance-library-layout" value={appearance.libraryLayout}
        onChange={event => onChange({ ...appearance, libraryLayout: event.currentTarget.value as AppAppearance['libraryLayout'] })}>
        <option value="auto">{t('Default')}</option>
        <option value="grid">{t('Grid')}</option>
        <option value="list">{t('List')}</option>
      </Select>
      <Switch data-testid="appearance-tablet-split" checked={appearance.tabletSplit} onChange={checked => onChange({ ...appearance, tabletSplit: checked })}>
        {t('Tablet split view')}
      </Switch>
      <Switch data-testid="appearance-desktop-sidebar" checked={appearance.desktopSidebar} onChange={checked => onChange({ ...appearance, desktopSidebar: checked })}>
        {t('Options beside the comic')}
      </Switch>
      <label htmlFor={`${id}-width`}>{t('Reader width')} · {appearance.readerWidth}%</label>
      <input type="range" id={`${id}-width`} min={60} max={140} value={appearance.readerWidth} className="w-full h-12"
        onChange={event => onChange({ ...appearance, readerWidth: Number(event.currentTarget.value) })} />
      <label htmlFor={`${id}-sidebar`}>{t('Sidebar width')} · {appearance.sidebarWidth}px</label>
      <input type="range" id={`${id}-sidebar`} min={260} max={480} value={appearance.sidebarWidth} className="w-full h-12"
        onChange={event => onChange({ ...appearance, sidebarWidth: Number(event.currentTarget.value) })} />
      <Button type="button" onPress={() => onChange({
        ...appearance, libraryLayout: DEFAULT_APPEARANCE.libraryLayout, tabletSplit: DEFAULT_APPEARANCE.tabletSplit,
        desktopSidebar: DEFAULT_APPEARANCE.desktopSidebar, readerWidth: DEFAULT_APPEARANCE.readerWidth, sidebarWidth: DEFAULT_APPEARANCE.sidebarWidth,
      })}>{t('Reset layout')}</Button>
    </>
  );
}
