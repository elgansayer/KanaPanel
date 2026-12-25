/**
 * Comics added in the native app are stored in the app's private files. Their URLs are saved as
 * `/device/...`, not as absolute paths, because iOS moves the app container on every update.
 */
export const DEVICE_PREFIX = '/device/';
/** Files shipped inside the app bundle; never requested from the backend. */
export const BUNDLED_PREFIX = '/bundled/';

let deviceBase = '';

/** Called once at start-up with the web view URL of the app's `comics` folder. */
export function setDeviceBase(base: string): void {
  deviceBase = base.replace(/\/+$/, '');
}

/** Resolves `/device/` and `/bundled/` URLs. Returns null for every other URL. */
export function resolveAppFileUrl(url: string): string | null {
  if (url.startsWith(BUNDLED_PREFIX)) return url;
  if (!url.startsWith(DEVICE_PREFIX)) return null;
  const rest = url.slice(DEVICE_PREFIX.length);
  if (!deviceBase || rest.split('/').includes('..')) return '';
  return `${deviceBase}/${rest}`;
}

/** Image source for a panel or cover: maps app files, leaves every other URL unchanged. */
export function resolveMediaUrl(url: string): string {
  return resolveAppFileUrl(url) ?? url;
}
