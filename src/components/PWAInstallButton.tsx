import React, { useState } from 'react';
import { Download, Share } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { Sheet } from './Sheet';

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
          <Sheet bar label="Install on iPhone or iPad" testId="ios-install" onClose={() => setShowIOSGuide(false)}>
              <ol className="space-y-3 text-base leading-relaxed">
                <li>1. Tap the Share button in the Safari browser bar.</li>
                <li>2. Scroll down and select Add to Home Screen.</li>
                <li>3. Open KanaPanel from your Home Screen for full-screen offline reading.</li>
              </ol>
          </Sheet>
        )}
      </>
    );
  }

  return null;
};
