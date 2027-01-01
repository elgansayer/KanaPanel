import React, { useState } from 'react';
import { Download, Share } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { Sheet } from './Sheet';
import { t } from '../i18n/messages';
import { Button } from '../ui/components';

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <Button
        type="button"
        onPress={() => {
          void install();
        }}
        variant="primary" className="w-full en:whitespace-nowrap"
      >
        <Download aria-hidden="true" />
        <span>{t('Install the reader')}</span>
      </Button>
    );
  }

  if (isIOS) {
    return (
      <>
        <Button
          type="button"
          onPress={() => setShowIOSGuide(true)}
          className="w-full en:whitespace-nowrap"
        >
          <Share aria-hidden="true" />
          <span>{t('Install on iOS')}</span>
        </Button>

        {showIOSGuide && (
          <Sheet bar label={t('Install on iPhone or iPad')} testId="ios-install" onClose={() => setShowIOSGuide(false)}>
              <ol className="space-y-3 text-base leading-relaxed">
                <li>{t('1. Tap the Share button in the Safari browser bar.')}</li>
                <li>{t('2. Scroll down and select Add to Home Screen.')}</li>
                <li>{t('3. Open KanaPanel from your Home Screen for full-screen offline reading.')}</li>
              </ol>
          </Sheet>
        )}
      </>
    );
  }

  return null;
};
