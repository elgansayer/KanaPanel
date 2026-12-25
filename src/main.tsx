import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import './index.css';
import { initNativeApp } from './native/platform';

// Saved comics need their folder URL before the first render. A failure only affects saved comics.
void initNativeApp()
  .catch((err) => console.error('Comic storage is unavailable:', err))
  .then(() => {
    createRoot(document.getElementById('root')!).render(
      <ErrorBoundary>
        <App />
      </ErrorBoundary>
    );
  });
