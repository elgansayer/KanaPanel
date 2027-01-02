import { useCallback, useEffect, useRef, useState } from 'react';
import { STORE_BUILD } from '../native/storeBuild';
import { goToAddress, leaveOwnEntry, onPageChange } from './backButton';

export type AppView = 'reader' | 'gallery' | 'library' | 'island' | 'pipeline' | 'admin';

/** Every address here must also be in `navigateFallbackAllowlist` in vite.config.ts, and outside /app also in server.ts. */
export const VIEW_PATHS: Record<AppView, string> = {
  reader: '/app',
  gallery: '/app/comics',
  library: '/app/library',
  island: '/app/island',
  pipeline: '/app/guide',
  admin: '/admin',
};

export function viewFromPath(pathname: string): AppView {
  const path = pathname.replace(/\/+$/, '');
  return (Object.keys(VIEW_PATHS) as AppView[]).find((view) => VIEW_PATHS[view] === path) ?? 'reader';
}

/**
 * The screen that is shown. On the website each has its own address, so Back, Forward, reloading and
 * bookmarks work. The phone app has no addresses; its back button is handled by `onNativeBack`.
 */
export function useAppView(): [AppView, (view: AppView) => void] {
  const [view, setView] = useState<AppView>(() => (STORE_BUILD ? 'reader' : viewFromPath(window.location.pathname)));
  const shown = useRef(view);

  const show = useCallback((next: AppView) => {
    if (next === shown.current) return;
    shown.current = next;
    // Keeps the query, because a return from paying is handled only after the sign-in is known
    if (!STORE_BUILD) goToAddress(VIEW_PATHS[next] + window.location.search);
    setView(next);
  }, []);

  useEffect(() => {
    if (STORE_BUILD) return;
    leaveOwnEntry();
    return onPageChange(() => {
      shown.current = viewFromPath(window.location.pathname);
      setView(shown.current);
    });
  }, []);

  return [view, show];
}
