> **Out of date.** This describes the earlier website wrapper (TWA). The store apps are now built as described in [mobile/docs/BUILD.md](mobile/docs/BUILD.md).

# KanaPanel — App Store & Google Play Publishing Checklist

This repository is prepared for native iOS (App Store) and Android (Google Play) packaging with Capacitor, strict per-profile isolation, in-app account deletion, and in-app Privacy Policy & Terms.

## Already Implemented in Code
- **Strict Per-Profile Isolation**:
  - Cloud Firestore data is strictly scoped to `/users/{uid}/**` and enforced by owner-only `firestore.rules`.
  - Local device storage (`localStorage` preferences, progress, bookmarks, Language Island, custom manga, boot snapshots) and IndexedDB chapter/manifest caches are strictly isolated per profile (`guest` or `uid`), with zero bleed when switching accounts or signing out.
- **In-App Account & Cloud Data Deletion (Apple Guideline 5.1.1(v))**:
  - Accessible under **Display → Account, Privacy & Terms** or **Gallery → Profile & Privacy**.
  - Permanently deletes all user-owned Firestore documents (`/island`, `/progress`, `/bookmarks`, `/series`, `/chapters`, `/chapterPanels`, and `/users/{uid}`), clears device-local profile storage, and deletes the Firebase Auth account (with automatic re-authentication if the session is stale).
- **In-App Privacy Policy & Terms**:
  - Accessible from the Profile & Privacy dialog in Guest and signed-in modes.
- **Native WebView API Routing & Safe Areas**:
  - All `/api/*` and `/data/*` fetches route through `resolveApiUrl` using `VITE_API_BASE_URL` when packaged inside a native Capacitor app.
  - `index.html` includes `viewport-fit=cover`, and the sticky header & mobile bottom bar respect `env(safe-area-inset-top)` and `env(safe-area-inset-bottom)`.

---

## Required Before App Store Submission (External Steps)

### 1. Content & Copyright Compliance (Apple Guideline 5.2.2 — CRITICAL)
Apple and Google will reject apps that bundle copyrighted manga or scrape third-party publishers without written licensing:
- Remove any bundled copyrighted sample chapters or replace them with **public-domain / original / licensed** Japanese manga chapters.
- Disable or gate live third-party publisher scraping in the store build, positioning KanaPanel as a **Bring-Your-Own-Content (BYO) accessible manga & Japanese reader** (using the local JSON/folder import & upload workflow).

### 2. Sign in with Apple (Apple Guideline 4.8 — Required for iOS)
Because KanaPanel offers **Sign in with Google**, Apple requires offering **Sign in with Apple** as an equivalent login option on iOS:
- Enable **Apple** as a sign-in provider in the Firebase Console (`Authentication → Sign-in method`).
- For native iOS/Android Capacitor apps, replace `signInWithPopup` with a native Capacitor Firebase Auth plugin (e.g. `@capacitor-firebase/authentication`) so Google Sign-In and Sign in with Apple run through native OS sheets instead of WebView popups.

### 3. Deploy the Backend & Build Native Wrappers
1. Deploy `server.ts` (Express + Gemini API) to Cloud Run or your HTTPS host with `GEMINI_API_KEY` set as a server secret.
2. Build the frontend targeting your deployed backend:
   ```bash
   VITE_API_BASE_URL="https://your-backend.run.app" npm run build
   ```
3. Initialize Capacitor locally on macOS (Xcode required for iOS):
   ```bash
   npm install @capacitor/core @capacitor/cli @capacitor/ios @capacitor/android
   npx cap add ios
   npx cap add android
   npx cap sync
   npx cap open ios      # Archive & upload via Xcode to App Store Connect
   npx cap open android  # Generate signed AAB via Android Studio for Google Play
   ```
4. Host a public HTTPS Privacy Policy URL (matching the in-app Privacy Policy) to paste into App Store Connect & Google Play Console.
