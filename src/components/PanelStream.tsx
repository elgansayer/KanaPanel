import React, { useRef } from 'react';
import { clampZoom, MAX_ZOOM, MIN_ZOOM } from '../utils/readerState';
import { usePinch } from '../utils/usePinch';

const PAGE_ZOOM_STORAGE_KEY = 'kanapanel.page_zoom.v1';

function savedPageZoom(): number {
  try {
    return clampZoom(Number(window.localStorage.getItem(PAGE_ZOOM_STORAGE_KEY)) || 1);
  } catch {
    return 1;
  }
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
export const PanelStream: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const firstZoom = useRef(savedPageZoom());
  const zoomRef = useRef(firstZoom.current);

  usePinch(rootRef, {
    onPinch: (factor, x, y, target) => {
      const root = rootRef.current;
      if (!root) return;
      zoomRef.current = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoomRef.current * factor));
      const slide = target.closest<HTMLElement>('[data-page-slide]');
      const page = slide?.firstElementChild;
      const before = page?.getBoundingClientRect();
      root.style.setProperty('--page-zoom', String(zoomRef.current));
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
      className="w-full space-y-8 sm:space-y-10"
      style={{ '--page-zoom': firstZoom.current } as React.CSSProperties}
    >
      {children}
    </div>
  );
};
