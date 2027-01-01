import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { DEVICE_PREFIX } from './devicePaths';

export function isBrowserComicFile(path: string): boolean {
  return !Capacitor.isNativePlatform() && path.startsWith(DEVICE_PREFIX);
}

let browserProfile = 'guest';

export function setBrowserComicProfile(profileId: string): void {
  browserProfile = profileId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80);
}

export async function readBrowserComicFile(url: string): Promise<Blob> {
  const path = url.slice(DEVICE_PREFIX.length).split('?')[0];
  if (!isBrowserComicFile(url) || !path.startsWith(`${browserProfile}/`) ||
      !/^[\w.-]+(?:\/[\w.-]+)+$/.test(path) || path.split('/').some((part) => part === '.' || part === '..')) {
    throw new Error('Invalid comic path');
  }
  const json = path.endsWith('.json');
  const { data } = await Filesystem.readFile({ directory: Directory.Data, path: `comics/${path}` });
  if (data instanceof Blob) return data;
  if (json) return new Blob([data], { type: 'application/json' });
  const encoded = data.includes(',') ? data.slice(data.indexOf(',') + 1) : data;
  const mime = path.endsWith('.webp') ? 'image/webp' : path.endsWith('.png') ? 'image/png' : 'image/jpeg';
  return new Blob([Uint8Array.from(atob(encoded), (ch) => ch.charCodeAt(0))], { type: mime });
}
