# Building the Android and iOS apps

The apps are the same React code as the website, inside a [Capacitor](https://capacitorjs.com) shell.
The application ID on both stores is `app.kanapanel.reader`.

`vite build --mode mobile` makes the **store edition**. It reads the public settings in
`.env.mobile` and differs from the website in these ways:

- It leaves out the community gallery, the
  pipeline guide and card payments. Vite replaces those components with stubs, so their code is
  not in the bundle.
- Signed-in readers can paste a free Tonari no Young Jump episode at **Add a comic → Add from a link**.
  The app uses the website's lookup and AI conversion, and shows these comics in the account on both platforms.
  Other publishers' link comics remain visible only to administrators in the app.
- Like the website, it contains only KanaPanel's own free comics: short stories in ten languages, in
  `public/gallery/`. `npm run gallery` draws them from `mobile/art/gallery-stories.mjs` and writes their list,
  `src/gallery.json`. They open without an account and without a connection. Never add somebody else's comic.
- `mobile/store/sample-comic.mjs` makes the ink version of the first story for the store pictures, the front page
  and tests. The same script makes `examples/rainy-day-cat.pdf`, its printed pages, to try the conversion with.
- **Add from a link** downloads a PDF, PNG, JPG, WebP or processed .kanapanel.zip directly on the device.
  Host the file at a direct HTTPS URL (no redirects, up to 30 MB). For a public file, serve it with
  `Access-Control-Allow-Origin: *` so the app can read it. Signed URLs work without cookies.
- Comics a reader adds are copied to the app's private storage (`src/native/comicStore.ts`).
- It sells nothing, and packs bought on the website work in it. Google Play lets such an app say in words that the
  website sells packs, but never link to a page where they can be bought. With anything for sale in the app, Google
  would show the owner's postal address to everyone.
- Google sign-in uses the system account picker, and speech can use the device's own voice.
- Fonts are inside the app; it makes no request to Google Fonts.
- On an Android System WebView older than version 111 it shows `src/native/update-webview.html`, which says
  what to update. `minWebViewVersion` in `capacitor.config.ts` sets the version.

## Android

Needs Node, JDK 21 and the Android SDK (platform 37). Put `sdk.dir=...` in `android/local.properties`.

```bash
npm install --legacy-peer-deps --no-package-lock
npm run sync:mobile
cd android && ./gradlew bundleRelease lintVitalRelease
```

The result is `android/app/build/outputs/bundle/release/app-release.aab`. It is signed with the
upload key described by `~/.config/kanapanel/upload-key.properties`. **Never commit that folder, and
keep a backup of it.**

To install that exact bundle on an emulator or phone:

```bash
bash mobile/tools/install-bundle.sh SERIAL
```

The version comes from `package.json`. The version code is `major*10000 + minor*100 + patch`, so
1.0.0 is 10000. Raise the version before every upload; Google Play refuses a code it has seen.
Uploading is described in [PLAY-STORE.md](PLAY-STORE.md).

## iOS

Needs a Mac with Xcode. The project uses Swift Package Manager.

```bash
npm install --legacy-peer-deps --no-package-lock
npm run sync:mobile
npx cap open ios
```

`.github/workflows/ios.yml` compiles the app for the simulator, without signing, on every pull
request that touches it. Before an App Store release you still need:

1. An Apple Developer Program membership, a signing team and an App Store Connect record.
2. **Sign in with Apple** beside Google sign-in, or no sign-in at all (App Review guideline 4.8).
3. A test on a real iPhone. The app has not been run on iOS yet.
4. A privacy manifest (`PrivacyInfo.xcprivacy`) and the App Store privacy answers. For the error reports and usage counts
   that a reader says yes to: crash data, other diagnostic data and product interaction, for analytics and app
   functionality, not linked to the reader and not used for tracking. The data for an account is the same as in
   [the Play answers](PLAY-CONSOLE-ANSWERS.md).
