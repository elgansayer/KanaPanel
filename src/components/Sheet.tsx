import React, { useEffect, useRef } from 'react';
import { X } from 'lucide-react';

interface SheetProps {
  label: string;
  closeLabel: string;
  testId: string;
  /** Shown beside the close button. */
  heading: React.ReactNode;
  onClose: () => void;
  children: React.ReactNode;
}

/** A window that rises from the bottom on a phone and sits in the middle on larger screens. */
export const Sheet: React.FC<SheetProps> = ({ label, closeLabel, testId, heading, onClose, children }) => {
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    const before = document.activeElement;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeRef.current?.focus({ preventScroll: true });
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = overflow;
      if (before instanceof HTMLElement) before.focus({ preventScroll: true });
    };
  }, []);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={label}
      data-testid={testId}
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="w-full sm:max-w-lg max-h-[88dvh] overflow-y-auto rounded-t-3xl sm:rounded-2xl border p-4 space-y-3"
        style={{
          backgroundColor: 'var(--reader-bg)',
          color: 'var(--reader-text)',
          borderColor: 'var(--reader-border)',
          paddingBottom: 'calc(1rem + env(safe-area-inset-bottom, 0px))',
        }}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">{heading}</div>
          <button
            ref={closeRef}
            type="button"
            aria-label={closeLabel}
            onClick={onClose}
            className="min-h-[52px] min-w-[52px] shrink-0 rounded-xl border flex items-center justify-center"
            style={{ borderColor: 'var(--reader-border)', backgroundColor: 'var(--reader-surface)' }}
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
};
