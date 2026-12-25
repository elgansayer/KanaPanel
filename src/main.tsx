import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { SignInGate } from './components/SignInGate.tsx';
import './index.css';
import { initNativeApp } from './native/platform';
import { STORE_BUILD } from './native/storeBuild';

// Saved comics need their folder URL before the first render. A failure only affects saved comics.
void initNativeApp()
  .catch((err) => console.error('Comic storage is unavailable:', err))
  .then(() => {
    createRoot(document.getElementById('root')!).render(
      <ErrorBoundary>
        {/* The app keeps comics on the device and opens them without an account. */}
        {STORE_BUILD ? <App /> : <SignInGate><App /></SignInGate>}
      </ErrorBoundary>
    );
  });
