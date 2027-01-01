import { App as NativeApp } from '@capacitor/app';
import { Capacitor, SystemBars, SystemBarsStyle } from '@capacitor/core';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import type { ThemeId } from '../types/reader';
import { pressEscape } from '../utils/backButton';
import { initComicStore } from './comicStore';

export const isNativeApp = Capacitor.isNativePlatform();

/** Runs before the first render. */
export async function initNativeApp(): Promise<void> {
  if (!isNativeApp) return;
  await initComicStore();
}

/** Android back: close the open dialog or menu, then return to the reader, then leave the app. */
export function onNativeBack(goBack: () => boolean): () => void {
  if (!isNativeApp) return () => {};
  const handle = NativeApp.addListener('backButton', () => {
    if (document.querySelector('[role="dialog"], [role="menu"]')) {
      pressEscape();
      return;
    }
    if (!goBack()) void NativeApp.minimizeApp();
  });
  return () => void handle.then((h) => h.remove());
}

export function applySystemBars(theme: ThemeId): void {
  if (!isNativeApp) return;
  const dark = theme === 'dark-hc' || theme === 'yellow-black';
  // `Dark` means light icons on a dark background.
  void SystemBars.setStyle({ style: dark ? SystemBarsStyle.Dark : SystemBarsStyle.Light }).catch(() => {});
}

/** Web views cannot download files, so exports go through the share sheet. */
export async function shareTextFile(fileName: string, content: string): Promise<void> {
  const { uri } = await Filesystem.writeFile({
    directory: Directory.Cache,
    path: fileName,
    data: content,
    encoding: Encoding.UTF8,
  });
  try {
    await Share.share({ title: fileName, files: [uri] });
  } catch (err) {
    if (!/cancel/i.test(err instanceof Error ? err.message : String(err))) throw err;
  }
}
