> **Out of date.** This describes the earlier website wrapper (TWA). The store apps are now built as described in [mobile/docs/BUILD.md](mobile/docs/BUILD.md).

# KanaPanel — Google Play Store Release Checklist (TWA / Android)

Everything in the KanaPanel codebase is pre-configured for Google Play Store submission:
- Public crawler-friendly compliance pages are built in (`/privacy`, `/terms`, `/account-deletion`)
- Pre-filled Bubblewrap TWA config (`twa-manifest.json`) & one-command `.aab` build script (`scripts/build-play-store-aab.sh`)
- Play Store graphics (`public/pwa-512x512.png` + `public/play-store-feature-graphic.png`)
- Ready-to-paste Play Console text & Data Safety answers (`PLAY_STORE_LISTING_COPY.md`)

Because Google Play Console, Stripe, and Firebase Console require your personal login/billing accounts, complete these 5 quick steps to publish:

## 1. Set Production Secrets & Publish Live
Click **Publish** in AI Studio and set these Secrets in your deployment environment:
```env
PLAY_STORE_MODE=true
VITE_PLAY_STORE_MODE=true
ANDROID_TWA_PACKAGE_NAME=app.kanapanel.reader
```
*(Optional for web payments)*: Add `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET`, and set your Stripe Webhook URL to:
`https://ais-pre-qzdcmcztk52biyribsf3jj-286726243243.us-west2.run.app/api/billing/stripe-webhook` (`checkout.session.completed`).

## 2. Add Yourself as a Moderator Admin in Firestore
In **Firebase Console → Firestore Database** (`ai-studio-kanapanelaccessi-12955a9d-e5c5-4ce9-9b3b-7fd09ce32a99`):
- Collection: `admins`
- Document ID: `<your-firebase-auth-uid>` (copy from Firebase Console → Authentication → Users)
- Field: `role` = `"admin"`

Once added, you will see the **Admin Moderation Queue** inside Manga Gallery to review and remove reported uploads in one click.

## 3. Build the Signed Android App Bundle (`.aab`) in One Command
On your computer (or Google Cloud Shell), clone your GitHub repo and run:
```bash
bash scripts/build-play-store-aab.sh
```
*(Or pass a custom domain: `bash scripts/build-play-store-aab.sh reader.yourdomain.com`)*

This uses the pre-filled `twa-manifest.json` (with Play Billing enabled) to generate `android-twa/app-release-bundle.aab` and print your SHA-256 fingerprint. **Keep `android-twa/android.keystore` backed up safely — it is gitignored so it never leaks to GitHub.**

## 4. Upload to Google Play Console & Link Digital Asset Links
1. Upload `android-twa/app-release-bundle.aab` in Google Play Console.
2. Copy your **Google Play App Signing SHA-256 certificate fingerprint** from **Play Console → Setup → App signing**.
3. Set `ANDROID_TWA_SHA256_CERT_FINGERPRINTS=<YOUR_SHA256>` in AI Studio Secrets and click **Publish** again.
4. Confirm `https://ais-pre-qzdcmcztk52biyribsf3jj-286726243243.us-west2.run.app/.well-known/assetlinks.json` returns your package name and fingerprint (this hides the Chrome address bar inside the Android app).
5. Create the 4 one-time products (`kanapanel_credits_2`, `kanapanel_credits_5`, `kanapanel_credits_10`, `kanapanel_credits_20`) from **`PLAY_STORE_LISTING_COPY.md`** and set `GOOGLE_PLAY_PACKAGE_NAME=app.kanapanel.reader` + `GOOGLE_PLAY_ACCESS_TOKEN` in Secrets.
6. Paste your store listing, Privacy Policy (`/privacy`), Account Deletion (`/account-deletion`), graphics (`public/pwa-512x512.png`, `public/play-store-feature-graphic.png`), and Data Safety answers from **`PLAY_STORE_LISTING_COPY.md`**.

## 5. Optional: Enable Firebase Storage for Persistent Cloud Image Hosting
1. Open **Firebase Console → Storage → Get Started**.
2. Paste `/storage.rules` into **Storage → Rules** and click **Publish**.
3. Set `VITE_ENABLE_FIREBASE_STORAGE=true` in Secrets and re-publish.
