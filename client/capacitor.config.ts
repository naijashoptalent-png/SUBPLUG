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
      // Hidden by the app itself once the first screen has painted.
      launchAutoHide: false,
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
