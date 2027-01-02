import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { currentAddress } from '@/config/pages';
import './index.css';

// Register offline PWA service worker in production builds
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    void navigator.serviceWorker.register('/sw.js').catch(() => {
      // Service worker registration optional if blocked
    });
  });
}

// Old links and home screen shortcuts keep working
const moved = currentAddress(window.location.pathname, window.location.search, window.location.hash);
if (moved) window.history.replaceState(null, '', moved);

const rootEl = document.getElementById('root');
if (!rootEl) {
  throw new Error('Root element #root not found.');
}

createRoot(rootEl).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
