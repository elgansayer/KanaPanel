import { STORE_BUILD } from '../native/storeBuild';

/**
 * Closes what is on top, as the Escape key does. It is sent to the document, because an event that is sent to the
 * window itself does not call the capturing listeners first, and then a window closes before the page inside it.
 */
export const pressEscape = (): void => void document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));

/**
 * Lets the browser's Back button close what lies over the page: a window, or Panel Lab in full screen.
 * While something is open there is one more entry in the history, with the same address. Without it,
 * Back would leave the page behind the window, or the whole website. The phone app uses `onNativeBack`.
 */
let open = 0;
/** This module went back by itself, to remove its entry. */
let leaving = false;

const atOwnEntry = () => Boolean((window.history.state as { over?: boolean } | null)?.over);
const enter = () => {
  if (atOwnEntry()) return;
  // Coming back to the page's entry must not scroll: a chapter chosen in a window starts at its top.
  // `y` is for coming back to it later from another page.
  window.history.replaceState({ ...window.history.state, y: window.scrollY }, '');
  window.history.scrollRestoration = 'manual';
  window.history.pushState({ over: true }, '');
};

/** Removes the entry once nothing is open. Also after a reload, which closes every window. */
export function leaveOwnEntry(): void {
  if (STORE_BUILD || open > 0 || leaving || !atOwnEntry()) return;
  leaving = true;
  window.history.back();
}

/** Call when something opens over the page. Returns what to call when it closes. */
export function holdBack(): () => void {
  if (STORE_BUILD) return () => {};
  open += 1;
  if (!leaving) enter();
  return () => {
    open -= 1;
    // Later, because one window may open as another closes, or a new page may take the entry's place
    window.setTimeout(leaveOwnEntry);
  };
}

/** Goes to another address. The entry of a window that closes with it is replaced. */
export function goToAddress(address: string): void {
  if (atOwnEntry()) window.history.replaceState(null, '', address);
  else window.history.pushState(null, '', address);
  window.history.scrollRestoration = 'auto';
}

/** True if Back was about something over the page, so the page itself must stay. */
function wasForWindow(): boolean {
  if (leaving) {
    leaving = false;
    if (open > 0) enter();
    return true;
  }
  if (open === 0) return false;
  if (!atOwnEntry()) {
    pressEscape();
    // What is still open, such as a second window or an upload that must finish, waits for the next Back
    window.setTimeout(() => {
      if (open > 0 && !leaving) enter();
    }, 50);
  }
  return true;
}

let showPage: (() => void) | null = null;

/** Calls `show` when Back or Forward leads to another page. */
export function onPageChange(show: () => void): () => void {
  showPage = show;
  return () => {
    showPage = null;
  };
}

// Always, also while the sign-in page is shown, or `leaving` could stay set
if (!STORE_BUILD && typeof window !== 'undefined') {
  window.addEventListener('popstate', () => {
    const forWindow = wasForWindow();
    if (atOwnEntry() || window.history.scrollRestoration === 'auto') {
      if (!forWindow) showPage?.();
      return;
    }
    window.history.scrollRestoration = 'auto';
    if (forWindow) return;
    showPage?.();
    const y = (window.history.state as { y?: number } | null)?.y ?? 0;
    // After the page is drawn
    window.requestAnimationFrame(() => window.scrollTo({ top: y, behavior: 'instant' }));
  });
}
