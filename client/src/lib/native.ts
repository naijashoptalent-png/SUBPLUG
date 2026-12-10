import { Capacitor } from '@capacitor/core';

/**
 * Everything specific to running inside the SubPlug Android app (Capacitor).
 * On the website every function here is a no-op, so web behaviour is unchanged.
 */
export const isNativeApp = Capacitor.isNativePlatform();
export const nativePlatform = Capacitor.getPlatform(); // 'android' | 'ios' | 'web'

/** Public website address, for links people share (the app's own origin is not a real site). */
export function publicSiteUrl(): string {
  const configured = (import.meta.env.VITE_PUBLIC_SITE_URL ?? '').replace(/\/$/, '');
  return isNativeApp && configured ? configured : window.location.origin;
}

// ---------------------------------------------------------------------------
// Session tokens: kept in the Android Keystore, mirrored in memory for speed.
// ---------------------------------------------------------------------------

const ACCESS_KEY = 'session.access';
const REFRESH_KEY = 'session.refresh';
let accessToken: string | null = null;
let refreshToken: string | null = null;

async function storage() {
  const { SecureStorage } = await import('@aparajita/capacitor-secure-storage');
  await SecureStorage.setKeyPrefix('subplug.');
  return SecureStorage;
}

export interface SessionTokens {
  accessToken: string;
  refreshToken: string;
}

export function getAccessToken() {
  return accessToken;
}

export function getRefreshToken() {
  return refreshToken;
}

export async function loadSession() {
  if (!isNativeApp) return;
  try {
    const store = await storage();
    accessToken = await store.getItem(ACCESS_KEY);
    refreshToken = await store.getItem(REFRESH_KEY);
  } catch {
    // A corrupted or unavailable keystore entry just means "signed out".
    accessToken = null;
    refreshToken = null;
  }
}

export async function saveSession(tokens: SessionTokens) {
  accessToken = tokens.accessToken;
  refreshToken = tokens.refreshToken;
  if (!isNativeApp) return;
  const store = await storage();
  await store.setItem(ACCESS_KEY, tokens.accessToken);
  await store.setItem(REFRESH_KEY, tokens.refreshToken);
}

export async function clearSession() {
  accessToken = null;
  refreshToken = null;
  if (!isNativeApp) return;
  try {
    const store = await storage();
    await store.removeItem(ACCESS_KEY);
    await store.removeItem(REFRESH_KEY);
  } catch {
    // Nothing stored.
  }
}

// ---------------------------------------------------------------------------
// App shell: status bar, splash, Android back button, resume refresh.
// ---------------------------------------------------------------------------

export async function initNativeApp(options: { onResume: () => void; goBack: () => void; canGoBack: () => boolean }) {
  if (!isNativeApp) return;
  await loadSession();

  const [{ App }, { StatusBar, Style }, { SplashScreen }] = await Promise.all([
    import('@capacitor/app'),
    import('@capacitor/status-bar'),
    import('@capacitor/splash-screen'),
  ]);

  try {
    await StatusBar.setStyle({ style: Style.Dark });
    await StatusBar.setBackgroundColor({ color: '#263d0d' });
  } catch {
    // Not supported on every device.
  }

  // Back button: go back inside the app; leave the app only from the root screens.
  await App.addListener('backButton', () => {
    if (options.canGoBack()) options.goBack();
    else void App.exitApp();
  });

  // Coming back to the app (e.g. after paying in the browser tab): refresh data.
  await App.addListener('resume', () => options.onResume());

  // Hide the splash once the first screen has painted.
  requestAnimationFrame(() => void SplashScreen.hide({ fadeOutDuration: 200 }));
}

/**
 * Opens a payment checkout in a secure in-app browser tab. When the customer
 * closes the tab, `onClosed` runs so the app can check the payment status.
 */
export async function openCheckout(url: string, onClosed: () => void) {
  if (!isNativeApp) {
    window.location.assign(url);
    return;
  }
  const { Browser } = await import('@capacitor/browser');
  const listener = await Browser.addListener('browserFinished', () => {
    void listener.remove();
    onClosed();
  });
  await Browser.open({ url, presentationStyle: 'fullscreen', toolbarColor: '#263d0d' });
}
