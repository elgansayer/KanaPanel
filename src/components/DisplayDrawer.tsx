import React, { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import type { ReaderSettings, VoiceId } from '../types/reader';
import { AccessibilityControls, type OptionsPage } from './AccessibilityControls';

interface DisplayDrawerProps {
  isOpen: boolean;
  startPage?: OptionsPage;
  settings: ReaderSettings;
  onChange: (next: ReaderSettings) => void;
  onPreviewVoice?: (voice: VoiceId, rate: number) => void;
  voiceNotice?: string;
  onOpenAccountLegal?: (tab?: 'account' | 'privacy' | 'terms') => void;
  onClose: () => void;
}

export const DisplayDrawer: React.FC<DisplayDrawerProps> = ({
  isOpen,
  startPage,
  settings,
  onChange,
  onPreviewVoice,
  voiceNotice,
  onOpenAccountLegal,
  onClose,
}) => {
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    closeBtnRef.current?.focus();

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="display-drawer-title"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-end bg-black/75"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="w-full sm:w-[400px] max-h-[88vh] sm:h-full sm:max-h-full rounded-t-3xl sm:rounded-none sm:rounded-l-2xl border-t sm:border-t-0 sm:border-l flex flex-col overflow-hidden"
        style={{
          backgroundColor: 'var(--reader-bg)',
          color: 'var(--reader-text)',
          borderColor: 'var(--reader-border)',
        }}
      >
        {/* Drag handle affordance on mobile */}
        <div className="sm:hidden pt-3 pb-1 flex justify-center shrink-0" aria-hidden="true">
          <div
            className="w-10 h-1.5 rounded-full opacity-40"
            style={{ backgroundColor: 'var(--reader-text)' }}
          />
        </div>

        <div
          className="flex items-center justify-between gap-4 px-5 py-3.5 border-b shrink-0"
          style={{ borderColor: 'var(--reader-border)' }}
        >
          <h2 id="display-drawer-title" className="text-lg font-bold">
            Options
          </h2>
          <button
            ref={closeBtnRef}
            type="button"
            onClick={onClose}
            aria-label="Close options"
            className="min-h-[48px] min-w-[48px] rounded-xl border flex items-center justify-center shrink-0"
            style={{ borderColor: 'var(--reader-border)' }}
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-5">
          <AccessibilityControls
            inWindow
            startPage={startPage}
            settings={settings}
            onChange={onChange}
            onPreviewVoice={onPreviewVoice}
            voiceNotice={voiceNotice}
            onOpenAccountLegal={
              onOpenAccountLegal
                ? (tab) => {
                    onClose();
                    onOpenAccountLegal(tab);
                  }
                : undefined
            }
          />
        </div>
      </div>
    </div>
  );
};
