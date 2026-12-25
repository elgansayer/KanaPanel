# Play Console answers

What was entered in Play Console for KanaPanel on 25 December 2026, taken from an audit of the
code. Check it again whenever a network call, permission, SDK or online feature changes.

## App content

| Section | Answer |
|---|---|
| Privacy policy | <https://elgansayer.github.io/KanaPanel/privacy/> (source: `docs/privacy/`) |
| Ads | No |
| Sign-in details | **Not saved.** Needs a test Google account from the owner. See below. |
| Target audience | **Locked until sign-in details are saved.** Planned: 13–15, 16–17, 18 and over. Not for children. |
| Content rating | All other app types. Online content: Yes (AI output). Educational: Yes. Everything else: No. |
| Data safety | Filled in and saved as a draft. The final Save is locked until target audience is done. |
| Government, financial features, health | No / none |
| Advertising ID | No |
| Category | Education |
| Contact | elgan.sayer@gmail.com, <https://elgansayer.github.io/KanaPanel/> |

### Sign-in details

Everything except three online features works without an account: reading, adding comics, saved
words, device speech and display settings. "Read the text with AI", sentence translation and cloud
audio need a Google sign-in. Google's reviewers cannot use their own accounts, so the form needs a
test Google account that has no two-step verification. Never write its password in this repository.

## Data safety

Collects data: **Yes**. Shares data: **No**. Encrypted in transit: **Yes**. Account creation: OAuth.
Deletion page: <https://elgansayer.github.io/KanaPanel/account-deletion/>.

All rows are collected, not shared, not ephemeral and optional.

| Data type | Purpose |
|---|---|
| Name, email address, user IDs | App functionality, account management |
| Photos (profile photo; comic pages sent for AI reading) | App functionality, account management |
| Files and docs (comic files sent for AI reading) | App functionality |
| App interactions (reading progress, bookmarks, conversion count) | App functionality |
| Other user-generated content (saved words; text sent for translation or audio) | App functionality |

"Shared: No" relies on Google Cloud, Firebase and Gemini acting as service providers for the app.

Pages sent for AI reading stay in the server's temporary storage, at unpublished addresses, until
the server restarts. The privacy policy says so. A delete endpoint would let it promise more.

## AI

- Every AI result has a **Report** button that opens a prefilled email to the contact address.
- Labelled as AI-made in the store listing: the icon, the feature graphic, and the four screenshots
  that show the sample comic (`1_read`, `2_panel-lab`, `3_word`, `5_my-comics`).
