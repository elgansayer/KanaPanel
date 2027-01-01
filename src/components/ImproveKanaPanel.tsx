import React, { useState } from 'react';
import { STORE_BUILD, HOSTED_PRIVACY_URL } from '../native/storeBuild';
import { CAN_REPORT, saveConsent, saysNoToAll, useConsent, type Consent } from '../utils/improve';
import { msg, t } from '../i18n/messages';
import { rich } from '../i18n/rich';
import { Button, Switch } from '../ui/components';

const privacyLink = (inner: string) => (
  <a href={STORE_BUILD ? HOSTED_PRIVACY_URL : '/privacy'} target="_blank" rel="noopener noreferrer" className="underline font-bold">
    {inner}
  </a>
);

/** For a text that replaces the button that was just pressed. */
export const takeFocus = (el: HTMLElement | null): void => el?.focus();

/**
 * Asks once whether KanaPanel may send error reports and usage counts. Yes and No look the same and take one press
 * each, and reading goes on without an answer, because otherwise a yes does not count in the EU.
 */
export const ImproveQuestion: React.FC<{ onChoose: () => void }> = ({ onChoose }) => {
  const consent = useConsent();
  const [answered, setAnswered] = useState<'yes' | 'no' | null>(null);
  const answer = (yes: boolean) => () => {
    saveConsent({ errors: yes, usage: yes });
    setAnswered(yes ? 'yes' : 'no');
  };
  if (answered) {
    return (
      // Takes the focus, because the button that was pressed is gone, and so that a screen reader says it
      <p ref={takeFocus} tabIndex={-1} data-testid="improve-answered" className="max-w-2xl mx-4 sm:mx-auto mt-4 text-base font-bold leading-relaxed">
        {answered === 'yes'
          ? t('Thank you. You can change this in the options.')
          : t('Nothing will be sent. You can change this in the options.')}
      </p>
    );
  }
  if (!CAN_REPORT || consent || saysNoToAll()) return null;
  return (
    <section
      aria-labelledby="improve-heading"
      data-testid="improve-question"
      className="max-w-2xl mx-4 sm:mx-auto mt-4 p-4 rounded-2xl border-2 space-y-3"
      style={{ borderColor: 'var(--reader-border)', backgroundColor: 'var(--reader-surface)' }}
    >
      <h2 id="improve-heading" className="text-lg font-bold">
        {t('Help to make KanaPanel better?')}
      </h2>
      <p className="text-base leading-relaxed">
        {rich(
          'May KanaPanel send us its errors, and count which languages, settings and features are used? Never your comics, searches or name. You can change this in the options. <a>Privacy policy</a>',
          { a: privacyLink }
        )}
      </p>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,8rem),1fr))] gap-2">
        <Button type="button" data-testid="improve-yes" onClick={answer(true)} className="w-full">
          {t('Yes')}
        </Button>
        <Button type="button" data-testid="improve-no" onClick={answer(false)} className="w-full">
          {t('No')}
        </Button>
        <Button type="button" data-testid="improve-choose" onClick={onChoose} className="w-full">
          {t('Choose')}
        </Button>
      </div>
    </section>
  );
};

const CHOICES: { id: keyof Consent; label: string; about: string }[] = [
  {
    id: 'errors',
    label: msg('Error reports'),
    about: msg('What broke, and in which version of KanaPanel. Without your comics, their words or your account.'),
  },
  {
    id: 'usage',
    label: msg('Usage counts'),
    about: msg('Which languages, settings and features are used, and whether comics open. Without your account.'),
  },
];

/** The same two choices, one by one, in the options. */
export const ImproveChoices: React.FC = () => {
  const consent = useConsent() ?? { errors: false, usage: false };
  return (
    <section className="space-y-4" aria-label={t('Help improve KanaPanel')}>
      {CHOICES.map(({ id, label, about }) => (
        <div key={id} className="space-y-2">
          <Switch
            indicator={false}
            checked={consent[id]}
            aria-describedby={`improve-${id}-about`}
            data-testid={`improve-${id}`}
            onChange={(checked) => saveConsent({ ...consent, [id]: checked })}
            className="w-full min-h-[52px] px-4 py-2.5 rounded-xl border flex items-center justify-between gap-3 text-start text-base font-bold"
            style={{
              borderColor: 'var(--reader-border)',
              backgroundColor: 'var(--reader-surface-elevated)',
              color: 'var(--reader-text)',
            }}
          >
            <span>{t(label)}</span>
            <span aria-hidden="true">{consent[id] ? t('On') : t('Off')}</span>
          </Switch>
          <p id={`improve-${id}-about`} className="text-sm leading-relaxed" style={{ color: 'var(--reader-text-muted)' }}>
            {t(about)}
          </p>
        </div>
      ))}
      <p className="text-sm leading-relaxed" style={{ color: 'var(--reader-text-muted)' }}>
        {rich('PostHog, a company, keeps them for us in the EU for up to one year. <a>Privacy policy</a>', { a: privacyLink })}
      </p>
    </section>
  );
};

/** What the options menu says about the two choices. */
export function improveNow(consent: Consent | null): string {
  if (consent?.errors && consent.usage) return t('On');
  if (consent?.errors) return t('Error reports');
  if (consent?.usage) return t('Usage counts');
  return t('Off');
}
