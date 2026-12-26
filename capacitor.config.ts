import type { CapacitorConfig } from '@capacitor/cli';

/** Native Android and iOS shell around the store edition. See mobile/docs/BUILD.md. */
const config: CapacitorConfig = {
  appId: 'app.kanapanel.reader',
  appName: 'KanaPanel',
  webDir: 'dist-mobile',
  // The styles need Chrome 111. An older web view gets a page that says what to update.
  android: { minWebViewVersion: 111 },
  server: { errorPath: 'update-webview.html' },
  ios: { contentInset: 'never', allowsLinkPreview: false },
  experimental: {
    ios: {
      spm: {
        swiftToolsVersion: '6.1',
        packageTraits: { '@capacitor-firebase/authentication': ['Google'] },
      },
    },
  },
  plugins: {
    FirebaseAuthentication: { skipNativeAuth: true, providers: ['google.com'] },
  },
};

export default config;
