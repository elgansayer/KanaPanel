import { useSyncExternalStore } from 'react';
import { ENGLISH, textDirection } from '../utils/languages';
import { menuLanguage, onMessagesChange, setMessages, type Messages } from './messages';

let wanted = ENGLISH;

/**
 * Shows the menus in a language, or in English while its texts cannot be loaded. The website keeps the texts
 * that were used for offline reading (`vite.config.ts`), and the phone app has all of them.
 */
export async function showMenusIn(code: string): Promise<void> {
  wanted = code;
  if (code === menuLanguage()) return;
  let messages: Messages | null = null;
  if (code !== ENGLISH) {
    try {
      const res = await fetch(`/menus/${code}.json`);
      if (res.ok) messages = (await res.json()) as Messages;
    } catch (err) {
      console.warn(`The menus could not be loaded in ${code}:`, err);
    }
  }
  if (wanted !== code) return; // Another language was chosen in the meantime
  const shown = messages ? code : ENGLISH;
  document.documentElement.lang = shown;
  document.documentElement.dir = textDirection(shown);
  setMessages(shown, messages ?? {});
}

if (typeof window !== 'undefined') window.addEventListener('online', () => void showMenusIn(wanted));

/** Draws a component again when the language of the menus changes. */
export const useMenuLanguage = (): string => useSyncExternalStore(onMessagesChange, menuLanguage);
