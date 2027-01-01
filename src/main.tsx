import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { SignInGate } from './components/SignInGate.tsx';
import './index.css';
import { initNativeApp } from './native/platform';
import { showMenusIn } from './i18n/menus';
import { STORE_BUILD } from './native/storeBuild';
import { getLastActiveProfileId } from './utils/profileStorage';
import { watchForErrors } from './utils/improve';
import { menusOf } from './utils/readerState';
import { loadInitialSettings } from './utils/startSettings';

watchForErrors();
// Saved comics need their folder URL before the first render. A failure only affects saved comics.
const storage = initNativeApp().catch((err) => console.error('Comic storage is unavailable:', err));
// The first screen should not be read out in English and then change. A slow network does not hold it back for long.
const menus = Promise.race([
  showMenusIn(menusOf(loadInitialSettings(getLastActiveProfileId(window.localStorage)))),
  new Promise((resolve) => window.setTimeout(resolve, 2000)),
]);
void Promise.all([storage, menus]).then(() => {
  createRoot(document.getElementById('root')!).render(
    <ErrorBoundary>
      {/* The app keeps comics on the device and opens them without an account. */}
      {STORE_BUILD ? <App /> : <SignInGate><App /></SignInGate>}
    </ErrorBoundary>
  );
});

if (import.meta.env.DEV && import.meta.env.VITE_UI_FEEDBACK === 'true' &&
    ['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname)) {
  void import('agentation').then(({ Agentation }) => {
    const toolbar = document.createElement('div');
    document.body.append(toolbar);
    createRoot(toolbar).render(<Agentation appName="KanaPanel" enableKeyboardShortcuts={false} />);
  }).catch((error) => console.warn('Could not load the UI feedback toolbar:', error));
}
