import React, { useEffect, useRef, useState } from 'react';
import type { LucideIcon } from 'lucide-react';
import { t } from '../i18n/messages';

interface ConfirmButtonProps {
  icon: LucideIcon;
  label: string;
  /** A longer name for screen readers that starts with the label, where several stand on one page. */
  name?: string;
  /** What will be lost. */
  question: string;
  /** The word on the button that does it. */
  yes: string;
  testId: string;
  disabled?: boolean;
  onConfirm: () => void;
}

/** A button that asks before it does something that cannot be undone. */
export const ConfirmButton: React.FC<ConfirmButtonProps> = ({ icon: Icon, label, name, question, yes, testId, disabled, onConfirm }) => {
  const [asking, setAsking] = useState(false);
  const askedRef = useRef(false);
  const startRef = useRef<HTMLButtonElement | null>(null);
  const keepRef = useRef<HTMLButtonElement | null>(null);

  // The pressed button is gone, so the focus moves to the safe answer, and back afterwards
  useEffect(() => {
    if (asking) keepRef.current?.focus();
    else if (askedRef.current) startRef.current?.focus();
    askedRef.current = asking;
  }, [asking]);

  if (!asking) {
    return (
      <button
        ref={startRef}
        type="button"
        data-testid={testId}
        aria-label={name}
        disabled={disabled}
        onClick={() => setAsking(true)}
        className="button text-start"
      >
        <Icon aria-hidden="true" />
        {label}
      </button>
    );
  }
  return (
    <div role="group" aria-label={question} className="space-y-2.5">
      <p className="text-base font-bold">{question}</p>
      <div className="flex flex-wrap gap-2.5">
        <button
          type="button"
          data-testid={`${testId}-yes`}
          onClick={() => {
            setAsking(false);
            onConfirm();
          }}
          className="button button-main"
        >
          {yes}
        </button>
        <button
          ref={keepRef}
          type="button"
          onClick={() => setAsking(false)}
          className="button"
        >
          {t('Keep')}
        </button>
      </div>
    </div>
  );
};
