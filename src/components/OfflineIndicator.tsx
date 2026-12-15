import React from 'react';
import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();

  if (isOnline) {
    return null;
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-4 left-4 right-4 sm:right-auto z-40 flex items-center gap-3 rounded-xl px-4 py-3 text-sm font-semibold border shadow-lg"
      style={{
        backgroundColor: 'var(--reader-accent)',
        color: 'var(--reader-accent-fg)',
        borderColor: 'var(--reader-border)',
      }}
    >
      <WifiOff className="w-4 h-4 shrink-0" aria-hidden="true" />
      <span>Offline Mode — Reading cached chapters</span>
    </div>
  );
};
