# Play Console answers

What was entered in Play Console for KanaPanel on 25 December 2026, taken from an audit of the
code. Check it again whenever a network call, permission, SDK or online feature changes.

## App content

| Section | Answer |
|---|---|
| Privacy policy | <https://kanapanel.com/app/privacy/> (source: `docs/privacy/`) |
| Ads | No |
| Sign-in details | Saved by the owner with a test Google account. See below. |
| Target audience | 13–15, 16–17, 18 and over. Not for children. |
| Content rating | All other app types. Online content: Yes (AI output). Educational: Yes. Everything else: No. |
| Data safety | Saved. Details below. |
| Government, financial features, health | No / none |
| Advertising ID | No |
| Category | Education |
| Contact | elgan.sayer@gmail.com, <https://elgansayer.github.io/KanaPanel/> (same pages as <https://kanapanel.com/app/>) |

### Sign-in details

Everything except three online features works without an account: reading, adding comics, saved
words, device speech and display settings. "Read the text with AI", sentence translation and cloud
audio need a Google sign-in. Google's reviewers cannot use their own accounts, so the form needs a
test Google account that has no two-step verification. Never write its password in this repository.

## Data safety

Collects data: **Yes**. Shares data: **No**. Encrypted in transit: **Yes**. Account creation: OAuth.
Deletion page: <https://kanapanel.com/app/account-deletion/>.

All rows are collected, not shared, not ephemeral and optional.

Opening a comic from the account can ask the server to cut its pages into panels. This sends the
addresses of pages that the server already has, so it adds no data type.

| Data type | Purpose |
|---|---|
| Name, email address, user IDs | App functionality, account management |
| Photos (profile photo; comic pages sent for AI reading) | App functionality, account management |
| Files and docs (comic files sent for AI reading) | App functionality |
| App interactions (reading progress, bookmarks, conversion count) | App functionality |
| Other user-generated content (saved words; text sent for translation or audio) | App functionality |

"Shared: No" relies on Google Cloud, Firebase and Gemini acting as service providers for the app.

Version 1.0.1 and later delete the server copy of AI-read pages once they are saved on the device, and
account deletion removes anything left. Version 1.0.0 used temporary server storage instead.

Signed-in readers can also open the readable chapters saved to their own account on the website. The
app downloads those pages and sends nothing extra, so no data type is added. The app still cannot add
a comic from a publisher link.

### From version 1.0.2: before uploading it, add these to the Data safety form

`com.google.mlkit:translate` and `com.google.mlkit:genai-prompt` send Google diagnostics, never the
text. Google lists them at <https://developers.google.com/ml-kit/android-data-disclosure>.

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

## AI

- A translation has a **Report** button (a flag) that opens a prefilled email to the contact address.
  It is hidden when the reader chose their phone, their own key or their own server to translate, because
  we do not make those results.
- Labelled as AI-made in the store listing: the icon, the feature graphic, and the four screenshots
  that show the example comic (`1_read`, `2_panel-lab`, `3_word`, `5_my-comics`).
