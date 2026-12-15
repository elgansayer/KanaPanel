import React, { useState } from 'react';
import { Download, Share, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => {
          void install();
        }}
        className="w-full min-h-[48px] px-4 py-3 rounded-xl font-semibold text-base flex items-center justify-center gap-2 transition-opacity hover:opacity-90 whitespace-nowrap"
        style={{
          backgroundColor: 'var(--reader-accent)',
          color: 'var(--reader-accent-fg)',
        }}
      >
        <Download className="w-5 h-5 shrink-0" aria-hidden="true" />
        <span>Install Reader App</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className="w-full min-h-[48px] px-4 py-3 rounded-xl font-semibold text-base flex items-center justify-center gap-2 border transition-opacity hover:opacity-90 whitespace-nowrap"
          style={{
            borderColor: 'var(--reader-border)',
            backgroundColor: 'var(--reader-surface-elevated)',
            color: 'var(--reader-text)',
          }}
        >
          <Share className="w-5 h-5 shrink-0" aria-hidden="true" />
          <span>Install on iOS</span>
        </button>

        {showIOSGuide && (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="ios-install-title"
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80"
          >
            <div
              className="w-full max-w-sm rounded-2xl p-6 border"
              style={{
                backgroundColor: 'var(--reader-bg)',
                color: 'var(--reader-text)',
                borderColor: 'var(--reader-border)',
              }}
            >
              <div className="flex items-center justify-between gap-4">
                <h3 id="ios-install-title" className="text-lg font-bold">
                  Install on iPhone or iPad
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="Close iOS install instructions"
                  className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl border"
                  style={{ borderColor: 'var(--reader-border)' }}
                >
                  <X className="w-5 h-5" aria-hidden="true" />
                </button>
              </div>
              <ol className="mt-4 space-y-3 text-base leading-relaxed">
                <li>1. Tap the Share button in the Safari browser bar.</li>
                <li>2. Scroll down and select Add to Home Screen.</li>
                <li>3. Open KanaPanel from your Home Screen for full-screen offline reading.</li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-6 w-full min-h-[48px] rounded-xl font-semibold text-base"
                style={{
                  backgroundColor: 'var(--reader-accent)',
                  color: 'var(--reader-accent-fg)',
                }}
              >
                Got it
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};
