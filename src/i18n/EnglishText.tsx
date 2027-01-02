import type { FC, ReactNode } from 'react';
import { ENGLISH } from '../utils/languages';
import { menuLanguage, t } from './messages';

/** Legal text. A wrong machine translation could promise something else, so it stays in English. */
export const EnglishText: FC<{ label?: string; children: ReactNode }> = ({ label, children }) => (
  <div className="space-y-4" role={label ? 'tabpanel' : undefined} aria-label={label}>
    {menuLanguage() !== ENGLISH && <p className="text-base font-bold">{t('This text is only in English.')}</p>}
    <div lang="en" dir="ltr" className="space-y-4">
      {children}
    </div>
  </div>
);
