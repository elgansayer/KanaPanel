import React, { useEffect, useRef, useState } from 'react';
import type { LucideIcon } from 'lucide-react';
import { t } from '../i18n/messages';
import { Button } from '../ui/components';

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
      <Button
        ref={startRef}
        type="button"
        data-testid={testId}
        aria-label={name}
        disabled={disabled}
        onPress={() => setAsking(true)}
        className="text-start"
      >
        <Icon aria-hidden="true" />
        {label}
      </Button>
    );
  }
  return (
    <div role="group" aria-label={question} className="space-y-2.5">
      <p className="text-base font-bold">{question}</p>
      <div className="flex flex-wrap gap-2.5">
        <Button
          type="button"
          data-testid={`${testId}-yes`}
          onPress={() => {
            setAsking(false);
            onConfirm();
          }}
          variant="primary"
        >
          {yes}
        </Button>
        <Button
          ref={keepRef}
          type="button"
          onPress={() => setAsking(false)}
        >
          {t('Keep')}
        </Button>
      </div>
    </div>
  );
};
