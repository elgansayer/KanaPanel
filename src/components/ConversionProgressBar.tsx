import React from 'react';
import type { ConversionProgress } from '../utils/conversionClient';
import { t } from '../i18n/messages';

/**
 * Pages read so far. Before the first page is counted, the bar only says that work has started.
 * `canLeave` is for work that goes on and is kept when the page is closed.
 */
export const ConversionProgressBar: React.FC<{ progress: ConversionProgress; startingLabel?: string; canLeave?: boolean }> = ({
  progress: { done, total },
  startingLabel = t('Preparing pages...'),
  canLeave = false,
}) => {
  const label =
    total === 0 ? startingLabel : done < total ? t('Pages read: {done} of {total}', { done, total }) : t('Cutting panels...');
  return (
    <div className="space-y-2" data-testid="conversion-progress">
      <p role="status" className="text-sm font-bold tabular-nums">
        {label}
        {total > 0 && <bdi className="ms-2 tabular-nums">{Math.floor(100 * done / total)}%</bdi>}
      </p>
      <div
        role="progressbar"
        aria-label={t('Pages read')}
        aria-valuemin={0}
        aria-valuemax={total || 1}
        aria-valuenow={total ? done : undefined}
        className="h-3 rounded-full border overflow-hidden"
        style={{ borderColor: 'var(--reader-text-muted)', backgroundColor: 'var(--reader-bg)' }}
      >
        <div
          className={total ? 'h-full transition-[width] duration-300 motion-reduce:transition-none' : 'h-full motion-safe:animate-pulse'}
          style={{ width: `${total ? (done / total) * 100 : 100}%`, backgroundColor: 'var(--reader-accent)' }}
        />
      </div>
      {canLeave && (
        <p className="text-sm" style={{ color: 'var(--reader-text-muted)' }}>
          {t('A long chapter can take several minutes. You can use another tab, and KanaPanel can notify you when it is ready.')}{' '}
          {t('You can also close this page and come back later.')}
        </p>
      )}
    </div>
  );
};
