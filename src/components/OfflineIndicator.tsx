import React, { useEffect, useState } from 'react';
import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

/** Long enough to read at large text sizes, then out of the way of the reader controls. */
const VISIBLE_MS = 8000;

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();

  const [visible, setVisible] = useState(true);

  useEffect(() => {
    setVisible(true);
    const timer = window.setTimeout(() => setVisible(false), VISIBLE_MS);
    return () => window.clearTimeout(timer);
  }, [isOnline]);

  if (isOnline || !visible) {
    return null;
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-[calc(var(--tab-bar-height,56px)+1rem)] sm:bottom-4 left-4 right-4 sm:right-auto z-40 flex items-center gap-3 rounded-xl px-4 py-3 text-sm font-semibold border shadow-lg"
      style={{
        backgroundColor: 'var(--reader-accent)',
        color: 'var(--reader-accent-fg)',
        borderColor: 'var(--reader-border)',
      }}
    >
      <WifiOff className="w-4 h-4 shrink-0" aria-hidden="true" />
      <span>Offline. Saved comics still work.</span>
    </div>
  );
};
