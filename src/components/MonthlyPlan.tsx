import React, { useRef, useState } from 'react';
import { getFirebaseAuthHeaders } from '../firebase';
import { menuLanguage, t } from '../i18n/messages';
import { resolveApiUrl } from '../utils/profileStorage';
import type { MonthlyPlanTerm } from '../types/reader';
import { Button } from '../ui/components';

interface MonthlyPlanProps {
  plan: MonthlyPlanTerm;
  credits: number;
  onChange: (plan: MonthlyPlanTerm | null) => void;
}

/** The monthly plan that a reader has, with the button that stops it. Only on the website. */
export const MonthlyPlan: React.FC<MonthlyPlanProps> = ({ plan, credits, onChange }) => {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const textRef = useRef<HTMLParagraphElement | null>(null);
  const date = new Date(plan.until).toLocaleDateString(menuLanguage(), { dateStyle: 'long' });

  const change = async () => {
    setBusy(true);
    setError('');
    try {
      const res = await fetch(resolveApiUrl('/api/billing/plan'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(await getFirebaseAuthHeaders()) },
        body: JSON.stringify({ stopping: !plan.stopping }),
      });
      const data = (await res.json()) as { current?: MonthlyPlanTerm | null; error?: string };
      if (!res.ok || data.current === undefined) throw new Error(data.error);
      onChange(data.current);
      // The button has changed its name. Screen readers go on at what is true now.
      requestAnimationFrame(() => textRef.current?.focus());
    } catch (err) {
      setError((err instanceof Error && err.message) || t('Your monthly plan could not be changed now. Please try again.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div data-testid="monthly-plan" className="space-y-2">
      <h4 className="text-base font-bold">{t('Monthly plan')}</h4>
      <p ref={textRef} tabIndex={-1} role="status" className="text-base leading-relaxed">
        {plan.stopping
          ? t('Your plan ends on {date}. You pay nothing more, and you keep the conversions you have.', { date })
          : t('You get {count} more AI conversions on {date}. Those you have not used stay yours.', { count: credits, date })}
      </p>
      <Button type="button" disabled={busy} onPress={() => void change()} data-testid="change-monthly-plan">
        {plan.stopping ? t('Keep the monthly plan') : t('Stop the monthly plan')}
      </Button>
      {error && (
        <p role="alert" className="text-base font-bold">
          {t(error)}
        </p>
      )}
    </div>
  );
};
