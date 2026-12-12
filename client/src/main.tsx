import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { QueryClientProvider } from '@tanstack/react-query';
import { HelmetProvider } from 'react-helmet-async';
import App from './App';
// Self-hosted so the Android app renders the right type offline, with no
// third-party font request on every page load.
import '@fontsource-variable/bricolage-grotesque/opsz.css';
import '@fontsource/jetbrains-mono/400.css';
import '@fontsource/jetbrains-mono/500.css';
import '@fontsource/jetbrains-mono/600.css';
import './index.css';
import { queryClient } from '@/lib/queryClient';
import { ensureCsrfToken, wakeServer } from '@/lib/api';
import { AuthProvider } from '@/hooks/useAuth';
import { ThemeProvider } from '@/hooks/useTheme';
import { NativeBridge } from '@/components/layout/NativeBridge';
import { isNativeApp, loadSession } from '@/lib/native';

const container = document.getElementById('root');
if (!container) throw new Error('Root container missing');

async function start() {
  if (isNativeApp) {
    // The app signs in with tokens from the device keystore, not cookies.
    await loadSession();
    // Start waking the API (it sleeps when idle) while the first screen renders.
    void wakeServer();
  } else {
    // Warm the CSRF double-submit cookie so the first mutating request is ready.
    // This also wakes the API if it has gone to sleep.
    void ensureCsrfToken().catch(() => undefined);
  }
  render();
}

function render() {
  createRoot(container!).render(
  <StrictMode>
    <HelmetProvider>
      <QueryClientProvider client={queryClient}>
        <ThemeProvider>
          <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
            <AuthProvider>
              <NativeBridge />
              <App />
            </AuthProvider>
          </BrowserRouter>
        </ThemeProvider>
      </QueryClientProvider>
    </HelmetProvider>
  </StrictMode>
  );
}

void start();
