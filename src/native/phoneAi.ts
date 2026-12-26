import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';

/** What the phone can do without the internet. `download` means it can after a download. */
export interface PhoneAiStatus {
  /** Gemini Nano, which some Pixel, Samsung and other phones have. */
  ai: 'ready' | 'download' | 'none';
  /** A small translator that works on every Android phone. */
  translator: 'ready' | 'download';
}

interface PhoneAiPlugin {
  status(): Promise<PhoneAiStatus>;
  downloadAi(): Promise<void>;
  downloadTranslator(): Promise<void>;
  ask(options: { prompt: string }): Promise<{ text: string }>;
  /** Asks the reader to let the app reach the home network. `changed` is true if they just did. */
  allowLocalNetwork(): Promise<{ changed: boolean }>;
  translate(options: { text: string }): Promise<{ text: string }>;
  addListener(event: 'progress', listener: (info: { percent: number }) => void): Promise<PluginListenerHandle>;
}

export const PhoneAi = registerPlugin<PhoneAiPlugin>('PhoneAi');

/** Android only for now: see `PhoneAiPlugin.java`. */
export const hasPhoneAi = Capacitor.getPlatform() === 'android';
