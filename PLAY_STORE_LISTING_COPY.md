> **Out of date.** This describes the earlier website wrapper (TWA). The store apps are now built as described in [mobile/docs/BUILD.md](mobile/docs/BUILD.md).

# Google Play Console — Ready-to-Paste Store Listing & Compliance Answers

Copy and paste these exact values into **Google Play Console** when creating the **KanaPanel** app listing.

---

## 1. App Details
- **App Name (max 30 chars):** `KanaPanel: Kana Manga Reader`
- **Package Name:** `app.kanapanel.reader`
- **Category:** `Education` (or `Books & Reference`)
- **Free or Paid:** `Free` (contains optional in-app purchases for Cloud AI server-cost packs)
- **Contains Ads:** `No`

## 2. Store Listing Copy
- **Short Description (78 / 80 chars):**
  `Accessible Japanese manga & PDF reader with spaced kana, audio, and study tools.`

- **Full Description:**
  ```text
  KanaPanel is an open-source, high-contrast vertical Japanese manga and PDF reader built for Japanese learners and low-vision readers.

  READ JAPANESE AT YOUR OWN PACE
  • Spaced Kana Mode: Read dialogue cleanly in pure spaced kana without tiny furigana clutter, or toggle full kanji anytime.
  • High-Contrast Accessibility: Switch between Dark High-Contrast, Yellow on Black, Light High-Contrast, and Sepia themes with customizable text size (18px–56px), line height, letter spacing, and UD Gothic fonts.
  • Tap-to-Translate & Native Audio: Sign in with Google to tap any word or sentence for contextual English explanations and natural Japanese voice pronunciation at 0.75×, 1×, or 1.2× speed.
  • Language Island Study Deck: Save words and manga sentences straight from panels and export them to Anki or Renshuu.

  BRING YOUR OWN COMICS & OPEN-SOURCE PIPELINE
  • Upload Unlimited Pre-Processed Python Comics for Free: Run our free open-source Python pipeline on your computer and upload unlimited processed comics.
  • Cloud AI PDF & Image Processing: Every account includes 2 free Cloud AI comic conversions (automatically refunded if processing fails). Optional one-time top-up packs (+2, +5, +10, or +20 comics) are available strictly to cover out-of-pocket cloud server and AI OCR bills.
  • Community Safety & Attribution: Credit original creators and report or delete community uploads directly in-app.

  KanaPanel is open-source, ad-free, and built for accessible Japanese study.
  ```

## 3. Store Graphics (Already Generated in `/public/`)
- **App Icon (512 × 512 PNG):** `public/pwa-512x512.png`
- **Feature Graphic (1024 × 500 PNG):** `public/play-store-feature-graphic.png`

## 4. Required Compliance URLs (Already Live on Your Server)
Replace the host if you attach a custom domain:
- **Privacy Policy URL:**
  `https://ais-pre-qzdcmcztk52biyribsf3jj-286726243243.us-west2.run.app/privacy`
- **Terms of Use URL:**
  `https://ais-pre-qzdcmcztk52biyribsf3jj-286726243243.us-west2.run.app/terms`
- **Account & Data Deletion URL:**
  `https://ais-pre-qzdcmcztk52biyribsf3jj-286726243243.us-west2.run.app/account-deletion`

## 5. Google Play Billing — One-Time In-App Products
Create these 4 **One-time products** in **Play Console → Monetize → Products → One-time products**:

| Product ID (Exact) | Name | Description | Suggested Price (USD) |
|---|---|---|---|
| `kanapanel_credits_2` | +2 Cloud AI Comics | Covers server & AI OCR costs for 2 additional comic uploads. | `$1.99` |
| `kanapanel_credits_5` | +5 Cloud AI Comics | Covers server & AI OCR costs for 5 additional comic uploads. | `$4.49` |
| `kanapanel_credits_10` | +10 Cloud AI Comics | Covers server & AI OCR costs for 10 additional comic uploads. | `$7.99` |
| `kanapanel_credits_20` | +20 Cloud AI Comics | Covers server & AI OCR costs for 20 additional comic uploads. | `$14.99` |

## 6. Play Console Data Safety Form Answers
- **Does your app collect or share any of the required user data types?** `Yes`
- **Is all of the user data collected by your app encrypted in transit?** `Yes` (HTTPS / TLS)
- **Do you provide a way for users to request that their data is deleted?** `Yes` (link `/account-deletion`; self-service deletion built into Profile & Privacy → Delete My Account)
- **Data types collected (App functionality & Account management, NOT sold, NOT used for ads):**
  - **Personal info → Name & Email address** (collected via Google Sign-In; optional if browsing; email never shown publicly)
  - **Personal info → User IDs** (Firebase Auth UID for syncing progress/bookmarks/credits)
  - **Photos and videos / Files and docs** (optional user-uploaded PDFs or comic pages)
  - **Financial info → Purchase history** (optional Cloud AI credit pack transaction IDs via Google Play Billing)
  - **App activity → User-generated content** (saved vocabulary cards, bookmarks, optional community gallery uploads)

## 7. Play Console App Content Declarations
- **App Access:** Some functionality requires Google Sign-In (translations, audio playback, cloud sync, comic uploads). Provide a demo Google test account in Play Console → App access instructions so reviewers can test all signed-in features smoothly.
- **User-Generated Content (UGC) Policy:** Check `Yes` — users can report/flag inappropriate or copyrighted uploads via **Report / DMCA**, delete their own uploads, and admins moderate reports via the **Admin Moderation Queue**.
- **Target Audience:** `13+` (recommended for apps supporting community uploads and in-app purchases).
