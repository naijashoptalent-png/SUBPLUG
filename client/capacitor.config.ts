import type { CapacitorConfig } from '@capacitor/cli';

/**
 * SubPlug Android app: the customer dashboard and sign-in, packaged with
 * Capacitor. Build with `npm run app:sync -w client` (see docs/MOBILE_APP.md).
 */
const config: CapacitorConfig = {
  // Play Store package name. It can never change after the first release.
  appId: 'ng.com.subplug.app',
  appName: 'SubPlug',
  webDir: 'dist',
  server: {
    // The web view's origin. The API allows it through MOBILE_APP_ORIGINS
    // (server/src/config/env.ts); keep the two in step.
    androidScheme: 'https',
    hostname: 'app.subplug.local',
  },
  android: {
    allowMixedContent: false,
    // Release builds must not be debuggable from Chrome DevTools.
    webContentsDebuggingEnabled: false,
  },
  plugins: {
    SplashScreen: {
      // The app hides the splash as soon as its first screen paints. Android
      // also hides it after 3 seconds regardless, so a start-up problem can
      // never leave customers stuck on the splash.
      launchAutoHide: true,
      launchShowDuration: 3000,
      backgroundColor: '#263d0d',
      showSpinner: false,
      androidScaleType: 'CENTER_CROP',
    },
    StatusBar: {
      style: 'DARK',
      backgroundColor: '#263d0d',
    },
  },
};

export default config;
