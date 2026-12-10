# SubPlug Android app

The Android app is the customer dashboard and sign-in, packaged with
[Capacitor](https://capacitorjs.com). It runs the same React code as the
website (`client/`), so every dashboard feature (wallet, airtime, data, bills,
bulk purchase, coupons, agents, referrals, support) works in the app and stays
in step with the website. There is no second codebase to maintain.

| | |
| --- | --- |
| Package name | `ng.com.subplug.app` (permanent once published on Google Play) |
| App name | SubPlug |
| Minimum Android | 7.0 (API 24) |
| Project | `client/android` (open in Android Studio) |
| Config | `client/capacitor.config.ts` |

## How the app differs from the website

| | Website | App |
| --- | --- | --- |
| Opens on | Marketing home page | Dashboard (or sign-in when signed out) |
| Session | httpOnly cookies + CSRF token | Tokens in the Android Keystore, sent as `Authorization: Bearer` |
| Card payments | Redirects to the gateway | Opens the gateway in a secure in-app browser tab; closing it shows the payment status |
| Back button | Browser back | Goes back in the app; exits from the first screen |
| Returning to the app | — | Wallet, orders and notifications refresh |
| Shared links (referrals) | Website address | Website address (from `VITE_PUBLIC_SITE_URL`) |

The app identifies itself with the `X-SubPlug-Client: android` header. Only
then does the API return session tokens in the response body instead of
cookies. Website sign-in is unchanged. A browser page on another site cannot
send that header without passing CORS, so it also protects app requests the way
the CSRF token protects the website.

## Server settings

The API must accept requests from the app's web view origin. This is on by
default:

```
MOBILE_APP_ORIGINS=https://app.subplug.local,capacitor://app.subplug.local
```

Keep it in step with `server.hostname` in `client/capacitor.config.ts`. Deploy
the API before releasing the app, since older API versions do not support app
sign-in.

## One-time setup

1. Install **Android Studio** (it includes the Android SDK and a Java 21 JDK).
2. Copy `client/.env.app.example` to `client/.env.app` and set your live
   addresses (both must be `https://`):

   ```
   VITE_API_URL=https://api.your-domain.ng
   VITE_PUBLIC_SITE_URL=https://your-domain.ng
   ```

   The app build stops with a clear message if either is missing.

## Build and run

From the project root:

```bash
npm run app:sync -w client   # build the app's web code and copy it into the Android project
npm run app:open -w client   # open client/android in Android Studio
```

In Android Studio, pick a phone or emulator and press **Run**. Run
`app:sync` again after every change to the web code.

Icons and splash screens are generated from `client/assets/*.png`. After you
change them:

```bash
npm run app:assets -w client
```

## Releasing on Google Play

1. In `client/android/app/build.gradle`, raise `versionCode` (an integer that
   must increase with every upload) and set `versionName` (for example `1.1`).
2. In Android Studio: **Build → Generate Signed App Bundle / APK → Android App
   Bundle**, and create or choose your upload key.
   **Back up the keystore file and its passwords.** You need them for every
   future update.
3. Upload the `.aab` file in the Google Play Console.

For a quick install outside the Play Store, build an APK instead (**Build →
Build APK(s)**) and share the file. Phones must allow installs from unknown
sources.

## iPhone (later)

The same project can produce an iPhone app (`npx cap add ios` in `client/`),
but building and publishing it needs a Mac with Xcode. The secure-storage and
app plugins already support iOS.
