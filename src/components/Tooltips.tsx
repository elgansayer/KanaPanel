import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

const HOVER_MS = 400;
const PRESS_MS = 500;
const AFTER_PRESS_MS = 2500;
const MOVED_PX = 10;
const GAP = 8;

/** The button's name, if it shows only a picture. */
function pictureButton(target: EventTarget | null): { el: HTMLElement; label: string } | null {
  const el = target instanceof Element ? target.closest<HTMLElement>('button, a[href]') : null;
  if (!el || el.innerText.trim() || !el.querySelector('svg')) return null;
  const label = (el.getAttribute('aria-label') || el.textContent || '').trim();
  return label ? { el, label } : null;
}

/**
 * Names every picture-only button in large text: hold a finger on it, point at it or reach it with
 * Tab. The words are the button's own accessible name, so a new button needs nothing extra.
 */
export const Tooltips: React.FC = () => {
  const [shown, setShown] = useState<{ el: HTMLElement; label: string } | null>(null);
  const [place, setPlace] = useState<{ left: number; top: number } | null>(null);
  const tipRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let timer = 0;
    let start: { x: number; y: number } | null = null;
    // The finger that asked for the name must not also press the button
    let swallowClick = false;
    const later = (ms: number, run: () => void) => {
      window.clearTimeout(timer);
      timer = window.setTimeout(run, ms);
    };
    const hide = () => {
      window.clearTimeout(timer);
      setShown(null);
    };

    const onOver = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      if (tipRef.current?.contains(e.target as Node)) return window.clearTimeout(timer);
      const found = pictureButton(e.target);
      if (found) later(HOVER_MS, () => setShown(found));
      else later(150, () => setShown(null));
    };
    const onDown = (e: PointerEvent) => {
      swallowClick = false;
      hide();
      if (e.pointerType === 'mouse' || !e.isPrimary) return;
      const found = pictureButton(e.target);
      if (!found) return;
      start = { x: e.clientX, y: e.clientY };
      later(PRESS_MS, () => {
        swallowClick = true;
        setShown(found);
      });
    };
    const onMove = (e: PointerEvent) => {
      if (!start || swallowClick || Math.hypot(e.clientX - start.x, e.clientY - start.y) < MOVED_PX) return;
      start = null;
      window.clearTimeout(timer);
    };
    const onEnd = () => {
      if (!start) return;
      start = null;
      if (swallowClick) later(AFTER_PRESS_MS, () => setShown(null));
      else window.clearTimeout(timer);
    };
    const onClick = (e: MouseEvent) => {
      if (swallowClick) {
        swallowClick = false;
        e.preventDefault();
        e.stopPropagation();
      } else hide();
    };
    // Otherwise the phone opens its own menu for a link
    const onContextMenu = (e: Event) => {
      if ((start || swallowClick) && pictureButton(e.target)) e.preventDefault();
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'Tab') setShown(pictureButton(document.activeElement));
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Tab') hide();
    };

    document.addEventListener('pointerover', onOver);
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('pointermove', onMove, true);
    document.addEventListener('pointerup', onEnd, true);
    document.addEventListener('pointercancel', onEnd, true);
    document.addEventListener('click', onClick, true);
    document.addEventListener('contextmenu', onContextMenu, true);
    document.addEventListener('keyup', onKeyUp, true);
    document.addEventListener('keydown', onKeyDown, true);
    document.addEventListener('scroll', hide, true);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('pointerover', onOver);
      document.removeEventListener('pointerdown', onDown, true);
      document.removeEventListener('pointermove', onMove, true);
      document.removeEventListener('pointerup', onEnd, true);
      document.removeEventListener('pointercancel', onEnd, true);
      document.removeEventListener('click', onClick, true);
      document.removeEventListener('contextmenu', onContextMenu, true);
      document.removeEventListener('keyup', onKeyUp, true);
      document.removeEventListener('keydown', onKeyDown, true);
      document.removeEventListener('scroll', hide, true);
    };
  }, []);

  useLayoutEffect(() => {
    const tip = tipRef.current;
    if (!shown || !tip) return setPlace(null);
    const button = shown.el.getBoundingClientRect();
    const { width, height } = tip.getBoundingClientRect();
    const left = button.left + button.width / 2 - width / 2;
    const above = button.top - GAP - height;
    setPlace({
      left: Math.max(GAP, Math.min(left, window.innerWidth - width - GAP)),
      top: above >= GAP ? above : button.bottom + GAP,
    });
  }, [shown]);

  if (!shown) return null;
  // Outside the page, which is inert while a window is open
  return createPortal(
    <div
      ref={tipRef}
      // Screen readers already read the button's name
      aria-hidden="true"
      data-testid="tooltip"
      className="fixed z-[100] w-max max-w-[calc(100vw-16px)] px-3 py-2 rounded-xl border-2 text-base font-bold leading-snug shadow-lg select-none"
      style={{
        left: place?.left ?? 0,
        top: place?.top ?? 0,
        visibility: place ? 'visible' : 'hidden',
        backgroundColor: 'var(--reader-bg)',
        color: 'var(--reader-text)',
        borderColor: 'var(--reader-text)',
      }}
    >
      {shown.label}
    </div>,
    document.body
  );
};
