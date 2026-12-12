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

/**
 * The keystore plugin, wrapped in a plain object. Never return a Capacitor
 * plugin directly from an async function: the plugin proxy claims to have a
 * `then` method, so the promise tries to call SecureStorage.then() and never
 * settles. That froze app start-up on the splash screen.
 */
let storagePromise: Promise<{ store: (typeof import('@aparajita/capacitor-secure-storage'))['SecureStorage'] }> | null =
  null;
function storage() {
  storagePromise ??= import('@aparajita/capacitor-secure-storage').then(async ({ SecureStorage }) => {
    await SecureStorage.setKeyPrefix('subplug.');
    return { store: SecureStorage };
  });
  return storagePromise;
}

/** Resolves `fallback` if `promise` takes longer than `ms`, so storage can never block start-up. */
function withTimeout<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  return Promise.race([promise, new Promise<T>((resolve) => setTimeout(() => resolve(fallback), ms))]);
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
  const read = async () => {
    const { store } = await storage();
    return { access: await store.getItem(ACCESS_KEY), refresh: await store.getItem(REFRESH_KEY) };
  };
  try {
    // A slow or broken keystore means "signed out", never a frozen app.
    const tokens = await withTimeout(read(), 4000, { access: null, refresh: null });
    accessToken = tokens.access;
    refreshToken = tokens.refresh;
  } catch {
    accessToken = null;
    refreshToken = null;
  }
}

export async function saveSession(tokens: SessionTokens) {
  accessToken = tokens.accessToken;
  refreshToken = tokens.refreshToken;
  if (!isNativeApp) return;
  try {
    const { store } = await storage();
    await store.setItem(ACCESS_KEY, tokens.accessToken);
    await store.setItem(REFRESH_KEY, tokens.refreshToken);
  } catch {
    // Still signed in for this session; the user signs in again next launch.
  }
}

export async function clearSession() {
  accessToken = null;
  refreshToken = null;
  if (!isNativeApp) return;
  try {
    const { store } = await storage();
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
  // The session was already loaded in main.tsx before the first render.

  const [{ App }, { StatusBar, Style }, { SplashScreen }] = await Promise.all([
    import('@capacitor/app'),
    import('@capacitor/status-bar'),
    import('@capacitor/splash-screen'),
  ]);

  // First: the screen is painted, so take the splash away. Nothing below may delay this.
  requestAnimationFrame(() => void SplashScreen.hide({ fadeOutDuration: 200 }).catch(() => undefined));

  try {
    await StatusBar.setStyle({ style: Style.Dark });
    await StatusBar.setBackgroundColor({ color: '#263d0d' });
  } catch {
    // Not supported on every device.
  }

  try {
    // Back button: go back inside the app; leave the app only from the root screens.
    await App.addListener('backButton', () => {
      if (options.canGoBack()) options.goBack();
      else void App.exitApp();
    });
    // Coming back to the app (e.g. after paying in the browser tab): refresh data.
    await App.addListener('resume', () => options.onResume());
  } catch {
    // The app still works without these conveniences.
  }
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
