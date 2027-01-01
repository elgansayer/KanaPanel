import { useSyncExternalStore } from 'react';

const key = 'kanapanel.reduce_motion.v1';
const listeners = new Set<() => void>();
let reduced = false;
try {
  reduced = typeof window !== 'undefined' && window.localStorage.getItem(key) === '1';
} catch {
  // A blocked store still allows the preference for the current session.
}

function apply() {
  if (typeof document !== 'undefined') document.documentElement.toggleAttribute('data-reduce-motion', reduced);
  for (const listener of listeners) listener();
}

if (typeof window !== 'undefined') {
  apply();
  window.addEventListener('storage', (event) => {
    if (event.key !== key && event.key !== null) return;
    reduced = event.newValue === '1';
    apply();
  });
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** The app choice is local to this browser or app installation. The OS can always reduce motion. */
export function useReaderReduceMotion(): boolean {
  return useSyncExternalStore(subscribe, () => reduced, () => false);
}

export function setReaderReduceMotion(value: boolean): void {
  reduced = value;
  try {
    if (value) window.localStorage.setItem(key, '1');
    else window.localStorage.removeItem(key);
  } catch {
    // Apply in memory if storage is blocked.
  }
  apply();
}

export function readingScrollBehavior(): 'instant' | 'smooth' {
  const system = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  return reduced || system ? 'instant' : 'smooth';
}
