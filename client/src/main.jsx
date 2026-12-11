import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App';
import { AuthProvider } from './context/AuthContext';
import { ToastProvider } from './context/ToastContext';
import { UploadsProvider } from './context/UploadsContext';
import './styles/edura.css';

// Apply the saved theme before React renders, so pages outside Layout
// (admin, full-screen viewers) don't flash or ignore dark mode.
document.documentElement.setAttribute('data-theme', localStorage.getItem('edura-theme') === 'dark' ? 'dark' : 'light');

// Production only: the dev server's modules must never be served from a cache.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <BrowserRouter>
      <AuthProvider>
        <ToastProvider>
          <UploadsProvider>
            <App />
          </UploadsProvider>
        </ToastProvider>
      </AuthProvider>
    </BrowserRouter>
  </React.StrictMode>
);
