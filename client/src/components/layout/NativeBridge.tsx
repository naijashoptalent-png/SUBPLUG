import { useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { initNativeApp, isNativeApp } from '@/lib/native';

/** Pages that are only marketing on the website: the app skips them. */
const WEBSITE_ONLY = new Set(['/', '/services', '/how-it-works', '/about']);

/**
 * App-only behaviour, mounted once inside the router. Renders nothing and does
 * nothing on the website.
 */
export function NativeBridge() {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const queryClient = useQueryClient();

  useEffect(() => {
    if (!isNativeApp) return;
    void initNativeApp({
      // React Router stores the history index; 0 means this is the first screen.
      canGoBack: () => ((window.history.state as { idx?: number } | null)?.idx ?? 0) > 0,
      goBack: () => navigate(-1),
      onResume: () => {
        // Balances and orders may have changed while the app was in the background.
        void queryClient.invalidateQueries({ queryKey: ['wallet'] });
        void queryClient.invalidateQueries({ queryKey: ['purchases'] });
        void queryClient.invalidateQueries({ queryKey: ['notifications'] });
      },
    });
    // Run once: listeners live for the app's lifetime.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    // The app opens on the dashboard (which sends signed-out users to login).
    if (isNativeApp && WEBSITE_ONLY.has(pathname)) navigate('/dashboard', { replace: true });
  }, [pathname, navigate]);

  return null;
}
