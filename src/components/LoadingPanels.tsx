import React, { useEffect, useState } from 'react';
import { t } from '../i18n/messages';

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
      <div role="status" className="space-y-3" style={{ color: 'var(--reader-text-muted)' }}>
        <p className="text-lg font-semibold">{label}</p>
        {slow && (
          <p className="text-base leading-relaxed">
            {t("This takes longer than usual. The publisher's site or your connection may be slow.")}
          </p>
        )}
      </div>
      {slow && (
        <button type="button" onClick={() => window.location.reload()} className="button">
          {t('Load the page again')}
        </button>
      )}
    </div>
  );
};
