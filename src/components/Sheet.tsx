import React, { useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { holdBack } from '../utils/backButton';
import { t } from '../i18n/messages';
import { IconButton } from '../ui/components';

/** The app's messages lie above every window, so Tab must reach them from inside a window too. */
export const NOTICE_ID = 'app-notice';

/** Open windows, the newest last. Only the newest can be used; everything behind it is inert. */
const openWindows: HTMLElement[] = [];

function updateBackground() {
  const root = document.getElementById('root');
  if (root) root.inert = openWindows.length > 0;
  openWindows.forEach((el, i) => {
    el.inert = i < openWindows.length - 1;
  });
}

let scrollLocks = 0;
/** Keeps the page behind from scrolling. Counted, because windows and Panel Lab overlap in any order. */
export function lockScroll(): () => void {
  scrollLocks += 1;
  // On the page itself: with it on `body`, the top bar no longer sticks and scrolls out of view
  document.documentElement.style.overflow = 'hidden';
  return () => {
    scrollLocks -= 1;
    if (scrollLocks === 0) document.documentElement.style.overflow = '';
  };
}

const tabStops = (el: HTMLElement | null) =>
  [...(el?.querySelectorAll<HTMLElement>('a[href], button, input, select, textarea, summary, [tabindex]') ?? [])].filter(
    (stop) => stop.tabIndex >= 0 && !stop.matches(':disabled') && stop.getClientRects().length > 0
  );

/** Tab goes round inside the window and the message above it. Between the ends the browser moves it. */
function keepTabInside(e: KeyboardEvent, el: HTMLElement) {
  const groups = [tabStops(el), tabStops(document.getElementById(NOTICE_ID))].filter((stops) => stops.length > 0);
  if (groups.length === 0) return e.preventDefault();
  const at = groups.findIndex((stops) => stops.includes(document.activeElement as HTMLElement));
  const end = e.shiftKey ? 0 : -1;
  if (at >= 0 && groups[at].at(end) !== document.activeElement) return;
  e.preventDefault();
  const next = groups[(at + (e.shiftKey ? -1 : 1) + groups.length) % groups.length] ?? groups[0];
  next.at(e.shiftKey ? -1 : 0)?.focus();
}

/**
 * What every window needs: it takes the focus and gives it back, keeps Tab and scrolling inside, and
 * closes with Escape, which the phone's and the browser's Back also send (`onNativeBack`, `holdBack`). The window must
 * be drawn with a portal into `document.body`, because the page behind it becomes inert.
 */
export function useWindow({
  onClose,
  onKey,
  busy = false,
}: {
  onClose: () => void;
  /** Other keys, while this is the newest window. */
  onKey?: (e: KeyboardEvent) => void;
  /** Work is going on that closing would lose. */
  busy?: boolean;
}) {
  const windowRef = useRef<HTMLDivElement | null>(null);
  const closeRef = useRef<HTMLButtonElement | null>(null);
  // The callbacks are new on every render, and running the effect again would move the focus
  const latest = useRef({ onClose, onKey, busy });
  latest.current = { onClose, onKey, busy };

  useLayoutEffect(() => {
    const el = windowRef.current;
    if (!el) return;
    const before = document.activeElement;
    openWindows.push(el);
    updateBackground();
    const unlockScroll = lockScroll();
    const releaseBack = holdBack();
    closeRef.current?.focus({ preventScroll: true });

    const onKeyDown = (e: KeyboardEvent) => {
      // Escape also ends the typing of Japanese, and must not close the form then
      if (openWindows.at(-1) !== el || e.isComposing) return;
      if (e.key === 'Tab') keepTabInside(e, el);
      else if (e.key !== 'Escape') latest.current.onKey?.(e);
      else {
        // One press closes one window
        e.stopImmediatePropagation();
        if (!latest.current.busy) latest.current.onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      openWindows.splice(openWindows.indexOf(el), 1);
      updateBackground();
      unlockScroll();
      releaseBack();
      if (before instanceof HTMLElement) before.focus({ preventScroll: true });
    };
  }, []);

  return { windowRef, closeRef };
}

interface SheetProps {
  /** The name of the window. */
  label: string;
  /** Shows the name in a bar that stays at the top while the rest scrolls. */
  bar?: boolean;
  /** Custom header content alongside the close button. */
  header?: React.ReactNode;
  closeLabel?: string;
  testId: string;
  /** Scrolls with the rest, beside the close button. Without it, the first lines of `children` flow around the button. */
  heading?: React.ReactNode;
  /** Buttons that stay at the bottom while the rest scrolls. */
  footer?: React.ReactNode;
  panelRef?: React.Ref<HTMLDivElement>;
  /** Gives wide reading content more space on desktop. */
  wide?: boolean;
  /** On larger screens: at the right side, so that the comic stays in view. */
  side?: boolean;
  /** On larger screens: a menu under the last button of the top bar. */
  menu?: boolean;
  /** Work is going on that closing would lose. */
  busy?: boolean;
  /** A form: a touch beside the window must not throw away what was typed. */
  form?: boolean;
  onClose: () => void;
  children: React.ReactNode;
}

/**
 * A window that rises from the bottom on a phone and sits in the middle on larger screens. Its widths are in rem, so
 * that they grow with the text size set in the browser.
 */
export const Sheet: React.FC<SheetProps> = ({
  label,
  bar,
  header,
  closeLabel = t('Close'),
  testId,
  heading,
  footer,
  panelRef,
  wide,
  side,
  menu,
  busy,
  form,
  onClose,
  children,
}) => {
  const { windowRef, closeRef } = useWindow({ onClose, busy });
  const closeButton = (
    <IconButton variant="unstyled"
      ref={closeRef}
      type="button"
      aria-label={closeLabel}
      disabled={busy}
      onClick={onClose}
      className={`min-h-[52px] min-w-[52px] rounded-xl border flex items-center justify-center disabled:opacity-40 ${
        header ? '' : `absolute end-4 z-10 ${bar ? 'top-2' : 'top-4'}`
      }`}
      style={{ borderColor: 'var(--reader-border)', backgroundColor: 'var(--reader-surface)' }}
    >
      <X className="w-6 h-6" aria-hidden="true" />
    </IconButton>
  );

  return createPortal(
    <div
      ref={windowRef}
      role="dialog"
      aria-modal="true"
      aria-label={label}
      data-testid={testId}
      className={`fixed inset-0 z-50 flex items-end bg-black/60 ${
        menu ? 'sm:items-start sm:justify-end sm:bg-transparent' : side ? 'sm:items-center sm:justify-end' : 'sm:items-center justify-center'
      }`}
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy && !form) onClose();
      }}
    >
      <div
        ref={panelRef}
        className={`relative w-full max-h-[88dvh] flex flex-col overflow-hidden rounded-t-3xl border ${
          menu
            ? 'sm:w-[22rem] sm:mt-[calc(3.75rem+env(safe-area-inset-top,0px))] sm:me-6 sm:max-h-[calc(100dvh-4.75rem-env(safe-area-inset-top,0px))] sm:rounded-2xl'
            : side
              ? 'sm:w-[25rem] sm:h-full sm:max-h-full sm:rounded-none sm:rounded-s-2xl'
              : wide ? 'sm:max-w-[min(52rem,calc(100%_-_2rem))] sm:rounded-2xl' : 'sm:max-w-xl sm:rounded-2xl'
        }`}
        style={{
          backgroundColor: 'var(--reader-bg)',
          color: 'var(--reader-text)',
          borderColor: 'var(--reader-border)',
          paddingBottom: 'env(safe-area-inset-bottom, 0px)',
        }}
      >
        {header ? (
          <header
            className="flex shrink-0 items-center gap-2 border-b px-4 py-2"
            style={{ borderColor: 'var(--reader-border)', backgroundColor: 'var(--reader-surface)' }}
          >
            {header}
            {closeButton}
          </header>
        ) : closeButton}
        {bar && !header && (
          <div
            className="shrink-0 min-h-[68px] ps-4 pe-20 py-2 border-b flex items-center"
            style={{ borderColor: 'var(--reader-border)' }}
          >
            <h2 className="text-xl font-bold leading-tight line-clamp-2 break-words">{label}</h2>
          </div>
        )}
        <div className="min-h-0 overflow-y-auto p-4 space-y-3">
          {heading ? (
            <div className="min-h-[52px] pe-16">{heading}</div>
          ) : (
            !bar && !header && <div aria-hidden="true" className="float-end w-16 h-12" />
          )}
          {children}
        </div>
        {footer}
      </div>
    </div>,
    document.body
  );
};
