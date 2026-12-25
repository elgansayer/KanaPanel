import React from 'react';
import type { LucideIcon } from 'lucide-react';
import { Sheet } from './Sheet';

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
  const box = { borderColor: 'var(--reader-border)', backgroundColor: 'var(--reader-surface)' };
  return (
    <Sheet
      label="Panel Lab menu"
      closeLabel="Close menu"
      testId="panel-lab-menu"
      onClose={onClose}
      heading={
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
      }
    >
        {/* Two columns, or one when the text is very large. Android's text size changes ch but not em or rem. */}
        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,20ch),1fr))] gap-2 text-sm">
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
              <span className="min-w-0 break-words">{label}</span>
            </button>
          ))}
        </div>
    </Sheet>
  );
};
