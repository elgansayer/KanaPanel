import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';

/** Languages as in `languages.ts`. */
export interface LanguagePair {
  source: string;
  target: string;
}

/** What the phone can do without the internet. `download` means it can after a download. */
export interface PhoneAiStatus {
  /** Gemini Nano, which some Pixel, Samsung and other phones have. */
  ai: 'ready' | 'download' | 'none';
  /** A small translator that works on every Android phone, for about 60 languages. */
  translator: 'ready' | 'download' | 'none';
}

interface PhoneAiPlugin {
  status(pair: LanguagePair): Promise<PhoneAiStatus>;
  downloadAi(): Promise<void>;
  downloadTranslator(pair: LanguagePair): Promise<void>;
  ask(options: { prompt: string }): Promise<{ text: string }>;
  /** Asks the reader to let the app reach the home network. `changed` is true if they just did. */
  allowLocalNetwork(): Promise<{ changed: boolean }>;
  translate(options: LanguagePair & { text: string }): Promise<{ text: string }>;
  addListener(event: 'progress', listener: (info: { percent: number }) => void): Promise<PluginListenerHandle>;
}

export const PhoneAi = registerPlugin<PhoneAiPlugin>('PhoneAi');

/** Android only for now: see `PhoneAiPlugin.java`. */
/** Sent to the window when a translator was downloaded. */
export const TRANSLATOR_READY = 'kanapanel-translator-ready';

export const hasPhoneAi = Capacitor.getPlatform() === 'android';
