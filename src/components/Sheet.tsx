import React, { useEffect, useRef } from 'react';
import { X } from 'lucide-react';

interface SheetProps {
  label: string;
  closeLabel: string;
  testId: string;
  /** Shown beside the close button. Without it, the first lines of `children` flow around the button. */
  heading?: React.ReactNode;
  /** Buttons that stay at the bottom while the rest scrolls. */
  footer?: React.ReactNode;
  panelRef?: React.Ref<HTMLDivElement>;
  onClose: () => void;
  children: React.ReactNode;
}

/** A window that rises from the bottom on a phone and sits in the middle on larger screens. */
export const Sheet: React.FC<SheetProps> = ({
  label,
  closeLabel,
  testId,
  heading,
  footer,
  panelRef,
  onClose,
  children,
}) => {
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
        ref={panelRef}
        className="relative w-full sm:max-w-lg max-h-[88dvh] flex flex-col overflow-hidden rounded-t-3xl sm:rounded-2xl border"
        style={{
          backgroundColor: 'var(--reader-bg)',
          color: 'var(--reader-text)',
          borderColor: 'var(--reader-border)',
          paddingBottom: 'env(safe-area-inset-bottom, 0px)',
        }}
      >
        <button
          ref={closeRef}
          type="button"
          aria-label={closeLabel}
          onClick={onClose}
          className="absolute top-4 right-4 z-10 min-h-[52px] min-w-[52px] rounded-xl border flex items-center justify-center"
          style={{ borderColor: 'var(--reader-border)', backgroundColor: 'var(--reader-surface)' }}
        >
          <X className="w-6 h-6" aria-hidden="true" />
        </button>
        <div className="min-h-0 overflow-y-auto p-4 space-y-3">
          {heading ? (
            <div className="min-h-[52px] pr-16">{heading}</div>
          ) : (
            <div aria-hidden="true" className="float-right w-16 h-12" />
          )}
          {children}
        </div>
        {footer}
      </div>
    </div>
  );
};
