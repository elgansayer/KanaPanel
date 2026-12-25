import React, { useEffect, useRef } from 'react';
import { X, type LucideIcon } from 'lucide-react';

export interface PanelLabMenuItem {
  icon: LucideIcon;
  label: string;
  /** Set for on/off choices, which stay open so the reader can change several. */
  on?: boolean;
  testId: string;
  disabled?: boolean;
  onSelect: () => void;
}

interface PanelLabMenuProps {
  items: PanelLabMenuItem[];
  fontSize: number;
  onFontSize: (step: number) => void;
  onClose: () => void;
}

/** Everything Panel Lab can do that is not needed on every panel. */
export const PanelLabMenu: React.FC<PanelLabMenuProps> = ({ items, fontSize, onFontSize, onClose }) => {
  const closeRef = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    const before = document.activeElement;
    closeRef.current?.focus({ preventScroll: true });
    return () => {
      if (before instanceof HTMLElement) before.focus({ preventScroll: true });
    };
  }, []);

  const box = { borderColor: 'var(--reader-border)', backgroundColor: 'var(--reader-surface)' };
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Panel Lab menu"
      data-testid="panel-lab-menu"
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
        <div className="flex items-center justify-between gap-3">
          <div role="group" aria-label="Text size" className="flex items-center gap-2">
            <button
              type="button"
              aria-label="Smaller text"
              onClick={() => onFontSize(-2)}
              className="min-h-[52px] min-w-[52px] rounded-xl border text-base font-bold"
              style={box}
            >
              A−
            </button>
            <span className="min-w-[60px] text-center text-base font-bold tabular-nums">{fontSize}px</span>
            <button
              type="button"
              aria-label="Larger text"
              onClick={() => onFontSize(2)}
              className="min-h-[52px] min-w-[52px] rounded-xl border text-2xl font-bold"
              style={box}
            >
              A+
            </button>
          </div>
          <button
            ref={closeRef}
            type="button"
            aria-label="Close menu"
            onClick={onClose}
            className="min-h-[52px] min-w-[52px] rounded-xl border flex items-center justify-center"
            style={box}
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>
        <div className="grid grid-cols-2 gap-2">
          {items.map(({ icon: Icon, label, on, testId, disabled, onSelect }) => (
            <button
              key={testId}
              type="button"
              data-testid={testId}
              disabled={disabled}
              aria-pressed={on}
              onClick={() => {
                onSelect();
                if (on === undefined) onClose();
              }}
              className="min-h-[60px] px-3 py-2 rounded-xl border text-left text-sm font-bold flex items-center gap-2.5 disabled:opacity-40"
              style={
                on
                  ? {
                      borderColor: 'var(--reader-accent)',
                      backgroundColor: 'var(--reader-accent)',
                      color: 'var(--reader-accent-fg)',
                    }
                  : box
              }
            >
              <Icon className="w-5 h-5 shrink-0" aria-hidden="true" />
              <span className="min-w-0">{label}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};
