# Play Console answers

What was entered in Play Console for KanaPanel on 25 December 2026, taken from an audit of the
code. Check it again whenever a network call, permission, SDK or online feature changes.

## App content

| Section | Answer |
|---|---|
| Privacy policy | <https://kanapanel.com/app/privacy/> (source: `docs/privacy/`) |
| Ads | No |
| Sign-in details | Saved by the owner with a test Google account. See below. |
| Target audience | 18 and over only. The Gemini API and ML Kit GenAI terms do not allow apps for younger people. |
| Content rating | All other app types. Online content: Yes (AI output). Educational: Yes. Everything else: No. |
| Data safety | Saved. Details below. |
| Government, financial features, health | No / none |
| Advertising ID | No |
| Category | Education |
| Contact | elgan.sayer@gmail.com, <https://kanapanel.com/> |

### Sign-in details

Reading bundled comics, adding your own comics, saved
words, device speech and display settings work without an account. New online episodes,
"Read with AI", sentence translation and cloud
audio need a Google sign-in. Google's reviewers cannot use their own accounts, so the form needs a
test Google account that has no two-step verification. Never write its password in this repository.

## Data safety

Collects data: **Yes**. Shares data: **No**. Encrypted in transit: **Yes**. Account creation: OAuth.
Deletion page: <https://kanapanel.com/app/account-deletion/>.

All rows are collected, not shared, not ephemeral and optional.

When you sign in, the reader requests the latest KanaPanel comics and their descriptions in your menu language from our server. It downloads covers and comic files as you browse and read. This uses the existing account session.

Opening Offline dictionaries in Options requests the available language packs from KanaPanel. Listing
and downloading dictionaries use the existing account session and send no comic text. Offline
dictionary lookups stay on the device, and readers can remove downloaded packs in Options. An online
word lookup with KanaPanel can use a server dictionary before sending the text to Gemini. Readers can
also save and remove device copies of chapter images and study text using the existing comic file
addresses. These options add no new data type.

The web reader offers optional microphone practice for recording and listening back. Recordings stay in
browser memory. The reader discards them on deletion, at the start of a new attempt, when the practice
guide closes or when the tab is hidden. The Android and iOS apps have no microphone permission, and
the feature adds no Play data safety category.

Opening a comic from the account can ask the server to cut its pages into panels. This sends the
addresses of pages that the server already has, so it adds no data type.

From version 1.3.0, a signed-in reader who switches on the translation under the comic sends the lines of the open
chapter, if the comic does not have them in the reader's language. That is "text sent for translation" below, so it adds
no data type either. The bundled KanaPanel comics are files of the app: opening them sends nothing.

| Data type | Purpose |
|---|---|
| Name, email address, user IDs | App functionality, account management |
| Photos (profile photo; comic pages sent for AI reading or cover identification) | App functionality, account management |
| Files and docs (comic files synced to an account or sent for AI reading) | App functionality |
| App interactions (reading progress, bookmarks, conversion count) | App functionality |
| Other user-generated content (saved words; text sent for translation or audio; reported translations) | App functionality |

Unfinished import files, metadata and references used to retry an upload stay in private app storage under the initiating profile. They expire after seven days and are removed the next time the importer opens. They are removed by cancelling the import or clearing that profile's local data. Checking for an already completed upload sends its operation reference to KanaPanel under the signed-in account. It does not upload another copy or use credits.

Catalogue search is a separate optional user-initiated transfer. After disclosure and consent, the device sends the search title directly to the selected provider (Wikidata or Open Library), which sees the IP address. Each requires a separate action. Results are cached separately in memory for up to 15 minutes. Checking catalogue artwork separately sends the catalogue image name to Wikimedia Commons and its image service, which also see the IP address. The device only offers artwork marked CC0 and saves a small copy with the comic if chosen. Review the user-initiated sharing exception for this transfer before release. Optional signed-in cover identification sends one reduced image via KanaPanel to Google Gemini for title recognition, processed in memory without saving the sample.

"Shared: No" relies on Google Cloud, Firebase and Gemini acting as service providers for the app.

Readers can request a direct HTTPS download of their own file without signing in. The device sends the request and its IP address to the chosen host. KanaPanel does not receive the download URL. Adding the downloaded file uses the existing file sync and AI choices below.

When a reader adds a comic while signed in, the app uploads the comic and its title to the KanaPanel server for account sync. The server keeps the account copy until the reader deletes it or deletes their account. The temporary AI conversion copy is removed after saving the finished pages.

Signed-in readers can also open the readable chapters saved to their own account on the website. The
app downloads those pages when they are opened. Signed-in readers can submit a free Tonari no Young Jump episode link.
KanaPanel sends the URL to its server to retrieve chapter information and pages from the publisher.
The first free chapter uses AI reading and the result syncs to the account. Review the submitted
data safety answers and publisher permissions before release.

### For version 1.6.0: the Administration screen

Administrators (the owner, and people the owner adds) get **Administration** in the account menu. It lists the comics that
readers uploaded, with the uploader's email address, to remove harmful or unlawful ones, and shows the reports. Only
administrators also see, in the app, the comics that they added to their own account from publishers' links, to check them.
Other readers can only add and open publisher episodes from Tonari no Young Jump.

Before sending that version for review:

- Data safety: add the purpose **Fraud prevention, security, and compliance** to email address, photos, and files and docs.
- App access: say in the sign-in details that an Administration screen exists for the people who run KanaPanel, and that it
  shows only moderation of uploaded comics. The test account for reviewers is not an administrator. Do not make it one
  unless Google asks, because it would show reviewers other people's email addresses.

### Added on 26 December 2026 for version 1.1.0

`com.google.mlkit:translate` and `com.google.mlkit:genai-prompt` send Google diagnostics, never the
text. Google lists them at <https://developers.google.com/ml-kit/android-data-disclosure>.

`com.google.mlkit:text-recognition` and its script models recognize comic text on-device. The page
and recognized words are not sent to Google. Confirm the SDK's current diagnostics disclosure before
publishing an Android build. Apple Vision performs the same task on-device on iOS.

Smart mode has a separate unchecked option to send unclear OCR lines and up to two nearby clear lines
from the same page as text to Google Gemini for correction. It does not send page images; image fallback
has its own separate unchecked choice. This transfer happens only after the reader selects the option.

| Data type | Purpose |
|---|---|
| Diagnostics, and other app performance data | Analytics |
| Device or other IDs (an installation number) | Analytics |

They are collected, not shared, and encrypted in transit. They cannot be turned off, so answer
"required".

Readers can choose who makes the voice and the translation: KanaPanel, the phone itself, a company
with the reader's own key (Google, OpenAI, Anthropic, OpenRouter, Mistral, DeepSeek, Groq, xAI,
ElevenLabs, Microsoft), or a server at an address they enter. With the last two, the app sends the
looked-up text straight there and not to KanaPanel. The reader chooses this and the options say where
the text goes, so it is a user-initiated transfer and "Shared: No" stays correct. Keys and addresses
stay on the device and are never collected. Only a Gemini key reaches our server, only with "Read the
text with AI", which passes it to Google and does not keep it.

### For version 1.2.0, submitted for review on 27 December 2026

These went with the first version that could sell packs. Version 1.5.0 takes them back, see below.

| Section | Answer | State on 27 December 2026 |
|---|---|---|
| Data safety: Purchase history | Collected, not shared, not ephemeral, optional. App functionality. | Submitted |
| Content rating: users can buy digital goods | Yes. Random items: No. All other answers as before. | Submitted. The owner accepted the IARC terms. The ratings did not change; they now say "In-app purchases". |
| Store listing | The text in `fastlane/metadata/android/en-GB/full_description.txt`, which no longer says "no purchases" | Submitted |

When enabled, the optional background conversion sends selected page images to Google Gemini in a batch. Staged images wait in private server storage for up to two days and are removed when conversion ends or the account is deleted. Reviewed comic details, cover and file fingerprint stay in private job storage and are saved to the account with the comic. Finished comics are kept like other uploads.

The app gives Google Play a code made from the account ID (`setObfuscatedAccountId`). It is a user ID, which is
declared already. `com.android.billingclient:billing` adds the `com.android.vending.BILLING` permission.

### For version 1.5.0, which sells nothing

| Section | Answer | State on 28 December 2026 |
|---|---|---|
| Data safety: Purchase history | Not collected. The app shows how many conversions are left, which is declared under app interactions. | Submitted |
| Content rating: users can buy digital goods | No. All other answers as before. | Submitted. The owner agreed to the IARC terms again. The ratings did not change, and "In-app purchases" is gone. |
| Store listing | The text in `fastlane/metadata/android/en-GB/full_description.txt`, which no longer mentions packs | Submitted |
| One-time products `kanapanel_credits_2`, `_5`, `_10` and `_20` | Inactive | Done |
| Trader status, under *Manage account > Account details > About you* | Non-trader, chosen by the owner. Existing accounts must declare it by 1 February 2027. | Was set already |

The owner's postal address and phone number must not be shown to the public. Google shows the address of every personal account that
earns money on Google Play, and from 1 March 2027 the address and phone number of every trader. So never put anything
for sale, or adverts, in the app without asking the owner first.

### For the first version with a PostHog key: error reports, usage counts and problem reports

Without `VITE_POSTHOG_KEY` in `.env.mobile` the app has none of this and sends nothing.

Change these answers in the console before that version is sent for review. All rows are collected, not shared (PostHog
handles them for us in the EU), encrypted in transit and **optional**: nothing is sent until the reader says yes, or sends a
problem report themselves.

| Data type | Purpose |
|---|---|
| Crash logs | Analytics, app functionality |
| Diagnostics | Analytics, app functionality. Declared already for ML Kit, as required. |
| App interactions (which languages, settings and features are used; whether comics open and conversions work) | Analytics, added to app functionality |
| Other user-generated content (what a reader writes in a problem report) | App functionality. Declared already. |

`src/utils/improveRules.ts` decides what can be in an error report or a usage count. There is no account ID, device ID or
advertising ID in them, and nothing is stored on the device by PostHog.

## AI

- Every AI translation the app shows has a **Report** button (a flag), whoever's AI made it. Google Play asks
  for reporting inside the app. A signed-in reader sends the report with one tap (Firestore collection
  `aiReports`, shown to administrators on their Administration screen). Without an account, the app offers to sign in or to
  write an email.
- Labelled as AI-made in the store listing: the icon, the feature graphic, and every screenshot that shows the
  example comic.

## Local network

Android 17 asks before an app may reach devices on the home network (`ACCESS_LOCAL_NETWORK`). The app
asks only when a reader connects to their own voice or AI server at such an address.
