import React, { useEffect, useRef } from 'react';
import type { ReaderSettings } from '../types/reader';
import { pageFitZoom, type Size } from '../utils/panelFit';
import { pagePanStep } from '../utils/pageScroll';
import { clampZoom, MAX_ZOOM, MIN_ZOOM } from '../utils/readerState';
import { usePinch } from '../utils/usePinch';
import { t } from '../i18n/messages';
import { Button } from '../ui/components';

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

/** The first page in view, by the same rule the reader's progress uses. */
function firstPageInView(root: HTMLElement | null): string | null {
  if (!root) return null;
  const article = Array.from(root.querySelectorAll<HTMLElement>('article[data-panel-id]')).find(
    (el) => el.getBoundingClientRect().bottom > window.innerHeight / 3
  );
  return article?.dataset.panelId ?? null;
}

function pageArticle(root: HTMLElement, panelId: string): HTMLElement | null {
  const escaped =
    typeof CSS !== 'undefined' && typeof CSS.escape === 'function' ? CSS.escape(panelId) : panelId.replace(/"/g, '\\"');
  return root.querySelector<HTMLElement>(`article[data-panel-id="${escaped}"]`);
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
  const previousLayout = useRef(settings.pageLayout);
  const placeRef = useRef<string | null>(null);
  const restoreRef = useRef<string | null>(null);
  const restoreFrame = useRef<number | null>(null);

  // Before a layout or fit change reaches the pages, remember the one that is in view.
  const visible = firstPageInView(rootRef.current);
  if (visible) placeRef.current = visible;
  if (previousFit.current !== settings.pageFit || previousLayout.current !== settings.pageLayout) {
    restoreRef.current = visible ?? placeRef.current;
  }

  const applyZoom = () => {
    const root = rootRef.current;
    if (!root) return;
    root.style.setProperty('--page-zoom', String(fitZoom(root, fitRef.current) * zoomRef.current));
  };

  /** After the window turns or changes size, put the page being read back in view. */
  const scheduleRestore = (panelId: string) => {
    placeRef.current = panelId;
    if (restoreFrame.current !== null) window.cancelAnimationFrame(restoreFrame.current);
    restoreFrame.current = window.requestAnimationFrame(() => {
      restoreFrame.current = null;
      const root = rootRef.current;
      if (!root || firstPageInView(root) === panelId) return;
      pageArticle(root, panelId)?.scrollIntoView({ block: 'start', behavior: 'instant' });
    });
  };

  const refreshZoom = () => {
    const root = rootRef.current;
    if (!root) return;
    // The place from before the window changed: reading it now would use the new width with the old zoom.
    const keep = placeRef.current ?? firstPageInView(root);
    applyZoom();
    if (keep) scheduleRestore(keep);
  };

  useEffect(() => {
    const layoutChanged = previousLayout.current !== settings.pageLayout;
    const fitChanged = previousFit.current !== settings.pageFit;
    const keep = restoreRef.current;
    restoreRef.current = null;
    if (fitChanged) {
      previousFit.current = settings.pageFit;
      zoomRef.current = 1;
      clearSavedPageZoom();
    }
    previousLayout.current = settings.pageLayout;
    applyZoom();
    if ((!layoutChanged && !fitChanged) || !keep) return;
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        const root = rootRef.current;
        if (!root) return;
        placeRef.current = keep;
        pageArticle(root, keep)?.scrollIntoView({ block: 'start', behavior: 'instant' });
      });
    });
  });

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    placeRef.current = firstPageInView(root) ?? placeRef.current;
    const onLayout = () => refreshZoom();
    const onScroll = () => {
      const place = firstPageInView(rootRef.current);
      if (place) placeRef.current = place;
    };
    root.addEventListener('load', onLayout, true);
    window.addEventListener('resize', onLayout);
    window.addEventListener('orientationchange', onLayout);
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      root.removeEventListener('load', onLayout, true);
      window.removeEventListener('resize', onLayout);
      window.removeEventListener('orientationchange', onLayout);
      window.removeEventListener('scroll', onScroll);
      if (restoreFrame.current !== null) window.cancelAnimationFrame(restoreFrame.current);
    };
  }, []);

  // Page Down and Page Up pan across a zoomed page sideways before the document moves on.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
      if (event.key !== 'PageDown' && event.key !== 'PageUp') return;
      const target = event.target as HTMLElement | null;
      if (target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))) return;
      const root = rootRef.current;
      if (!root) return;
      const visible = firstPageInView(root);
      const article = visible ? pageArticle(root, visible) : null;
      if (!article) return;
      const row = article.closest<HTMLElement>('[data-testid="page-spread"]') ?? article;
      let moved = false;
      for (const slide of Array.from(row.querySelectorAll<HTMLElement>('[data-page-slide]'))) {
        const step = pagePanStep(
          {
            scrollLeft: slide.scrollLeft,
            clientWidth: slide.clientWidth,
            scrollWidth: slide.scrollWidth,
            direction: slide.getAttribute('dir') === 'rtl' ? 'rtl' : 'ltr',
          },
          event.key === 'PageDown'
        );
        if (step === null) continue;
        slide.scrollLeft += step;
        moved = true;
      }
      if (moved) event.preventDefault();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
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
            <Button variant="unstyled"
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
            </Button>
          );
        })}
        <Button type="button" aria-label={t('Reset')} onClick={resetZoom}>
          <span>{t('Reset')}</span>
        </Button>
      </div>
      {children}
    </div>
  );
};
