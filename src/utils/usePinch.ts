import { useEffect, useRef, type RefObject } from 'react';

interface PinchHandlers {
  /** `factor` is the change since the last call. `x` and `y` are the middle of the fingers on screen. */
  onPinch: (factor: number, x: number, y: number, target: Element) => void;
  onPinchEnd?: () => void;
}

const middle = (a: Touch, b: Touch) => ({
  x: (a.clientX + b.clientX) / 2,
  y: (a.clientY + b.clientY) / 2,
  distance: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY),
});

/**
 * Two fingers anywhere on the element, or a trackpad pinch. Listens directly, because React listens
 * passively and the browser would then scroll or tap with the same fingers. `isShown` tells whether
 * the element is on the page, for components that sometimes leave it out.
 */
export function usePinch(ref: RefObject<HTMLElement | null>, handlers: PinchHandlers, isShown = true): void {
  const latest = useRef(handlers);
  latest.current = handlers;

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let last = 0;
    let wheelTimer = 0;
    const end = () => {
      last = 0;
      latest.current.onPinchEnd?.();
    };
    const onStart = (e: TouchEvent) => {
      if (e.touches.length !== 2) return;
      // Without this the fingers would also tap a bubble or start a scroll
      if (e.cancelable) e.preventDefault();
      last = middle(e.touches[0], e.touches[1]).distance;
    };
    const onMove = (e: TouchEvent) => {
      if (!last || e.touches.length < 2) return;
      if (e.cancelable) e.preventDefault();
      const { x, y, distance } = middle(e.touches[0], e.touches[1]);
      if (distance > 0) latest.current.onPinch(distance / last, x, y, e.target as Element);
      last = distance || last;
    };
    const onEnd = (e: TouchEvent) => {
      if (last && e.touches.length < 2) end();
    };
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      latest.current.onPinch(Math.exp(-e.deltaY / 200), e.clientX, e.clientY, e.target as Element);
      window.clearTimeout(wheelTimer);
      wheelTimer = window.setTimeout(end, 200);
    };
    el.addEventListener('touchstart', onStart, { passive: false });
    el.addEventListener('touchmove', onMove, { passive: false });
    el.addEventListener('touchend', onEnd);
    el.addEventListener('touchcancel', onEnd);
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      window.clearTimeout(wheelTimer);
      el.removeEventListener('touchstart', onStart);
      el.removeEventListener('touchmove', onMove);
      el.removeEventListener('touchend', onEnd);
      el.removeEventListener('touchcancel', onEnd);
      el.removeEventListener('wheel', onWheel);
    };
  }, [ref, isShown]);
}
