import React from 'react';
import { languageLabel } from '../i18n/languageNames';
import { t } from '../i18n/messages';
import { Select } from '../ui/components';

interface LanguageFilterProps {
  id: string;
  languages: string[];
  /** Empty for every language. */
  value: string;
  onChange: (language: string) => void;
}

/** The phone's own list, which screen readers and magnifiers handle well however many languages there are. */
export const LanguageFilter: React.FC<LanguageFilterProps> = ({ id, languages, value, onChange }) => (
  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
    <label htmlFor={id} className="text-base font-bold">
      {t('Language')}
    </label>
    <Select
      id={id}
      data-testid={id}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="flex-1 min-w-0 basis-40 max-w-full min-h-[52px] px-3 rounded-xl border-2 text-base font-bold"
      style={{ backgroundColor: 'var(--reader-surface)', borderColor: 'var(--reader-text-muted)', color: 'var(--reader-text)' }}
    >
      <option value="">{t('All')}</option>
      {languages.map((code) => (
        <option key={code} value={code}>
          {languageLabel(code)}
        </option>
      ))}
    </Select>
  </div>
);
