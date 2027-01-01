import React, { useEffect, useState } from 'react';
import { t } from '../i18n/messages';
import { Button, Status } from '../ui/components';

const SLOW_MS = 10_000;

/** Shown while a chapter opens. When that takes long, it says so and offers a way out. */
export const LoadingPanels: React.FC<{ label: string }> = ({ label }) => {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    setSlow(false);
    const timer = window.setTimeout(() => setSlow(true), SLOW_MS);
    return () => window.clearTimeout(timer);
  }, [label]);
  return (
    <div className="px-6 py-16 text-center space-y-4">
      <Status className="space-y-3" style={{ color: 'var(--reader-text-muted)' }}>
        <p className="text-lg font-semibold">{label}</p>
        {slow && (
          <p className="text-base leading-relaxed">
            {t("This takes longer than usual. The publisher's site or your connection may be slow.")}
          </p>
        )}
      </Status>
      {slow && (
        <Button type="button" onPress={() => window.location.reload()}>
          {t('Load the page again')}
        </Button>
      )}
    </div>
  );
};
