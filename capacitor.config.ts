/**
 * Capacitor configuration for packaging KanaPanel for the Apple App Store (iOS)
 * and Google Play Store (Android).
 *
 * Before running `npx cap sync`:
 * 1. Set `VITE_API_BASE_URL=https://<your-deployed-backend-domain>` in your build env.
 * 2. Run `npm run build` so `dist/` contains the production bundle.
 * 3. Install `@capacitor/core`, `@capacitor/cli`, `@capacitor/ios`, `@capacitor/android` locally.
 */
const config = {
  appId: 'com.kanapanel.reader',
  appName: 'KanaPanel',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
    iosScheme: 'capacitor',
  },
  ios: {
    contentInset: 'automatic',
    allowsLinkPreview: false,
    scrollEnabled: true,
  },
  android: {
    allowMixedContent: false,
    captureInput: true,
    webContentsDebuggingEnabled: false,
  },
};

export default config;
