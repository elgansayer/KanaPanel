/**
 * Comics added in the native app are stored in the app's private files. Their URLs are saved as
 * `/device/...`, not as absolute paths, because iOS moves the app container on every update.
 */
export const DEVICE_PREFIX = '/device/';

let deviceBase = '';

/** Called once at start-up with the web view URL of the app's `comics` folder. */
export function setDeviceBase(base: string): void {
  deviceBase = base.replace(/\/+$/, '');
}

/** Resolves `/device/` URLs. Returns null for every other URL. */
export function resolveAppFileUrl(url: string): string | null {
  if (!url.startsWith(DEVICE_PREFIX)) return null;
  const rest = url.slice(DEVICE_PREFIX.length);
  if (!deviceBase || rest.split('/').includes('..')) return '';
  return `${deviceBase}/${rest}`;
}

let imageServer: { base: string; token: string } | null = null;

/** Lets the phone app load images of comics in the reader's account. Null after signing out. */
export function setImageServer(server: { base: string; token: string } | null): void {
  imageServer = server;
}

/** Image source for a panel or cover: maps app files and, in the phone app, images in the account. */
export function resolveMediaUrl(url: string): string {
  const appFile = resolveAppFileUrl(url);
  if (appFile !== null) return appFile;
  if (!imageServer || !/^\/(data|api\/gigaviewer\/page)[/?]/.test(url)) return url;
  return `${imageServer.base}${url}${url.includes('?') ? '&' : '?'}session=${imageServer.token}`;
}
