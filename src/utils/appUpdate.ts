import { useSyncExternalStore } from 'react';

let newVersions = 0;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

/** How many newer versions of the website arrived since this page was loaded. */
export const useNewVersions = () => useSyncExternalStore(subscribe, () => newVersions);

let optional = 0;

/** Loads a part that a reader can do without. If a release took it away, the page is not loaded again because of it. */
export async function loadOptional<T>(load: () => Promise<T>): Promise<T> {
  optional += 1;
  try {
    return await load();
  } finally {
    optional -= 1;
  }
}

const RELOADED_KEY = 'kanapanel_reloaded_for_update';

/** Registers the service worker, and notices when it brings a new version while the page is open. */
export function keepWebsiteUpToDate(): void {
  // After a release, this page may ask for a part of the old version that is gone
  window.addEventListener('vite:preloadError', (event) => {
    if (optional > 0) return;
    const last = Number(sessionStorage.getItem(RELOADED_KEY));
    if (Date.now() - last < 60_000) return;
    sessionStorage.setItem(RELOADED_KEY, String(Date.now()));
    event.preventDefault();
    window.location.reload();
  });

  const workers = navigator.serviceWorker;
  if (!import.meta.env.PROD || !workers) return;
  // On the first visit the worker takes over a page that is already new
  let hadWorker = Boolean(workers.controller);
  workers.addEventListener('controllerchange', () => {
    if (hadWorker) {
      newVersions += 1;
      listeners.forEach((listener) => listener());
    }
    hadWorker = true;
  });
  const register = () =>
    void workers
      .register('/sw.js', { scope: '/', updateViaCache: 'none' })
      .then((registration) => {
        // An open page never asks by itself
        document.addEventListener('visibilitychange', () => {
          if (!document.hidden) void registration.update().catch(() => {});
        });
      })
      .catch((err) => console.warn('The website will not open offline:', err));
  // After everything the page itself needs
  if (document.readyState === 'complete') register();
  else window.addEventListener('load', register, { once: true });
}
