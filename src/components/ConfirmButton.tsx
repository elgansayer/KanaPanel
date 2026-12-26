import React, { useEffect, useRef, useState } from 'react';
import type { LucideIcon } from 'lucide-react';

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

  const outline = {
    borderColor: 'var(--reader-text-muted)',
    backgroundColor: 'var(--reader-bg)',
    color: 'var(--reader-text)',
  };

  if (!asking) {
    return (
      <button
        ref={startRef}
        type="button"
        data-testid={testId}
        aria-label={name}
        disabled={disabled}
        onClick={() => setAsking(true)}
        className="min-h-[48px] px-4 py-2 rounded-xl border text-base font-bold inline-flex items-center gap-2 text-left disabled:opacity-50"
        style={outline}
      >
        <Icon className="w-5 h-5 shrink-0" aria-hidden="true" />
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
          className="min-h-[48px] px-5 rounded-xl text-base font-bold"
          style={{ backgroundColor: 'var(--reader-accent)', color: 'var(--reader-accent-fg)' }}
        >
          {yes}
        </button>
        <button
          ref={keepRef}
          type="button"
          onClick={() => setAsking(false)}
          className="min-h-[48px] px-5 rounded-xl border text-base font-bold"
          style={outline}
        >
          Keep
        </button>
      </div>
    </div>
  );
};
