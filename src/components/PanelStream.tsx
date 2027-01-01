import React, { useEffect, useRef } from 'react';
import type { ReaderSettings } from '../types/reader';
import { pageFitZoom, type Size } from '../utils/panelFit';
import { clampZoom, MAX_ZOOM, MIN_ZOOM } from '../utils/readerState';
import { usePinch } from '../utils/usePinch';
import { t } from '../i18n/messages';

const PAGE_ZOOM_STORAGE_KEY = 'kanapanel.page_zoom.v1';

function savedPageZoom(): number {
  try {
    return clampZoom(Number(window.localStorage.getItem(PAGE_ZOOM_STORAGE_KEY)) || 1);
  } catch {
    return 1;
  }
}

function clearSavedPageZoom(): void {
  try {
    window.localStorage.removeItem(PAGE_ZOOM_STORAGE_KEY);
  } catch {
    // Storage is blocked: nothing was kept anyway
  }
}

/** The size of the first page image that has loaded, if any. */
function loadedPageSize(root: HTMLElement): Size | null {
  for (const img of root.querySelectorAll<HTMLImageElement>('[data-page-slide] img')) {
    if (img.complete && img.naturalWidth > 0 && img.naturalHeight > 0) {
      return { width: img.naturalWidth, height: img.naturalHeight };
    }
  }
  return null;
}

/** The zoom of the chosen fit, before any pinch the reader made. */
function fitZoom(root: HTMLElement, fit: ReaderSettings['pageFit']): number {
  if (fit === 'width') return 1;
  const image = loadedPageSize(root);
  if (!image) return 1;
  return pageFitZoom(image, { width: root.clientWidth, height: window.innerHeight }, fit);
}

/**
 * Two pages side by side. The rows are already in visual left-to-right order, so the grid does not
 * follow the direction of the menus; each page keeps its own direction inside.
 */
export const PanelSpreadRow: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div data-testid="page-spread" dir="ltr" className="grid grid-cols-2 gap-3 sm:gap-4 items-start">
    {children}
  </div>
);

/**
 * The scrolling pages. Two fingers enlarge every page at once, and the size is kept for the next
 * chapter. The size is a CSS variable, so that a pinch does not draw the whole app again.
 */
export const PanelStream: React.FC<{
  children: React.ReactNode;
  settings: ReaderSettings;
  onChange: (next: ReaderSettings) => void;
  onInteraction: () => void;
}> = ({ children, settings, onChange, onInteraction }) => {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const firstZoom = useRef(savedPageZoom());
  const zoomRef = useRef(firstZoom.current);
  const fitRef = useRef(settings.pageFit);
  fitRef.current = settings.pageFit;
  const previousFit = useRef(settings.pageFit);

  const applyZoom = () => {
    const root = rootRef.current;
    if (!root) return;
    root.style.setProperty('--page-zoom', String(fitZoom(root, fitRef.current) * zoomRef.current));
  };

  useEffect(() => {
    if (previousFit.current !== settings.pageFit) {
      previousFit.current = settings.pageFit;
      zoomRef.current = 1;
      clearSavedPageZoom();
    }
    applyZoom();
  });

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const onLayout = () => applyZoom();
    root.addEventListener('load', onLayout, true);
    window.addEventListener('resize', onLayout);
    window.addEventListener('orientationchange', onLayout);
    return () => {
      root.removeEventListener('load', onLayout, true);
      window.removeEventListener('resize', onLayout);
      window.removeEventListener('orientationchange', onLayout);
    };
  }, []);

  const chooseFit = (fit: ReaderSettings['pageFit']) => {
    zoomRef.current = 1;
    clearSavedPageZoom();
    const root = rootRef.current;
    if (root) root.style.setProperty('--page-zoom', String(fitZoom(root, fit)));
    if (fit !== settings.pageFit) onChange({ ...settings, pageFit: fit });
  };

  const resetZoom = () => {
    zoomRef.current = 1;
    clearSavedPageZoom();
    const root = rootRef.current;
    if (root) root.style.setProperty('--page-zoom', String(fitZoom(root, 'width')));
    if (settings.pageFit !== 'width') onChange({ ...settings, pageFit: 'width' });
  };

  usePinch(rootRef, {
    onPinch: (factor, x, y, target) => {
      const root = rootRef.current;
      if (!root) return;
      zoomRef.current = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoomRef.current * factor));
      const slide = target.closest<HTMLElement>('[data-page-slide]');
      const page = slide?.firstElementChild;
      const before = page?.getBoundingClientRect();
      root.style.setProperty('--page-zoom', String(fitZoom(root, fitRef.current) * zoomRef.current));
      if (!slide || !page || !before?.width) return;
      // Keep the same spot of the page under the fingers
      const after = page.getBoundingClientRect();
      slide.scrollLeft += after.left + ((x - before.left) / before.width) * after.width - x;
      window.scrollBy({ top: after.top + ((y - before.top) / before.height) * after.height - y, behavior: 'instant' });
    },
    onPinchEnd: () => {
      try {
        window.localStorage.setItem(PAGE_ZOOM_STORAGE_KEY, String(zoomRef.current));
      } catch {
        // Storage is blocked: the size is kept until the page closes
      }
    },
  });

  return (
    <div
      ref={rootRef}
      data-testid="panel-stream"
      onPointerDownCapture={onInteraction}
      onWheelCapture={onInteraction}
      onKeyDownCapture={onInteraction}
      className="w-full space-y-8 sm:space-y-10"
      style={{ '--page-zoom': firstZoom.current } as React.CSSProperties}
    >
      <div className="flex flex-wrap items-center gap-2" data-testid="page-fit-controls">
        {(['page', 'width'] as const).map((fit) => {
          const selected = settings.pageFit === fit;
          return (
            <button
              key={fit}
              type="button"
              aria-pressed={selected}
              data-testid={`page-fit-${fit}`}
              onClick={() => chooseFit(fit)}
              className="min-h-[48px] px-3 rounded-xl border text-sm font-bold"
              style={{
                borderColor: selected ? 'var(--reader-accent)' : 'var(--reader-border)',
                backgroundColor: selected ? 'var(--reader-accent)' : 'var(--reader-surface-elevated)',
                color: selected ? 'var(--reader-accent-fg)' : 'var(--reader-text)',
              }}
            >
              {fit === 'page' ? t('Whole picture') : t('Wide')}
            </button>
          );
        })}
        <button type="button" className="button" aria-label={t('Reset')} onClick={resetZoom}>
          <span>{t('Reset')}</span>
        </button>
      </div>
      {children}
    </div>
  );
};
