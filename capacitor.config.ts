import type { CapacitorConfig } from '@capacitor/cli';

/** Native Android shell around the store edition. See mobile/docs/BUILD.md. */
const config: CapacitorConfig = {
  appId: 'app.kanapanel.reader',
  appName: 'KanaPanel',
  webDir: 'dist-mobile',
  // The styles need Chrome 111. An older web view gets a page that says what to update.
  android: { minWebViewVersion: 111 },
  server: { errorPath: 'update-webview.html' },
  plugins: {
    FirebaseAuthentication: { skipNativeAuth: true, providers: ['google.com'] },
  },
};

export default config;
