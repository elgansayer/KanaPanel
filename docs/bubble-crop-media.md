# Bubble crop media

[#76](https://github.com/elgansayer/KanaPanel/issues/76) added a device-only Panel Lab preview. Its toggle defaults to off. This decision keeps account sync and export of crop media disabled until a later issue enables either. Saving, syncing and exporting the sentence works without an image.

## Local storage

Panel Lab crops the image around the dialogue box on the device and makes a JPEG up to 512 pixels on its longest edge. The existing preview and toggle live under the profile-scoped `kanapanel.bubble_crop.v1` key in `localStorage`, separate from the Language Island list. Each profile keeps at most one preview. A new preview replaces the previous one. Turning the toggle off or clearing that profile on the device removes the preview. Signing in does not upload it.

For a later media release, keep the one-preview limit and cap the encoded JPEG at 128 KiB (131,072 bytes), measured before base64 encoding. Base64 expands that to about 171 KiB, plus the data URL prefix and record fields. Today the preview has the dimension and count limits only. Enforce the byte cap on load and save in the later release. If the crop exceeds the cap or device storage is full, omit it and keep the dialogue text available. Fetch account crops on demand and keep those copies in memory for the current profile only.

## Account sync

A later release should attach a crop only when a verified, signed-in reader separately chooses to sync it on a saved sentence and has permission to store that artwork online. The local preview toggle and existing text sync do not grant that permission. Exclude publisher-linked comics and keep existing local previews local. Upload only the selected crop stripped of embedded metadata. Full pages and panels, source image URLs and local paths stay out of the media record.

| Limit | Proposed value |
| --- | --- |
| Image | JPEG, 512 pixels on the longest edge and 128 KiB per crop |
| Per saved sentence | One crop |
| Per account | 100 crops, up to 12.5 MiB of crop bytes |

At the limit, ask the reader to remove a crop before adding another. Keep the saved sentence even if an upload fails or is over quota. Use a trusted upload service to verify ownership, consent and the expected saved sentence. Check source eligibility against trusted account or catalogue records when available. For local artwork, require the reader to affirm that they may store it online. Client-written card fields alone cannot establish eligibility. Decode and re-encode the image and check its dimensions and byte size. The service reserves one slot per sentence in a Firestore transaction so concurrent uploads cannot exceed the count. Pending uploads and deletions count until their objects are cleaned up. Retry interrupted work under the same reservation.

- `firestore.rules` currently allows only the approved text and source fields on `/users/{uid}/island/{itemId}`. Keep that allowlist intact. Store crop metadata in `/users/{uid}/bubbleCrops/{itemId}` with the owner and item IDs, size, dimensions and status. Allow a verified owner to fetch an exact ready record for an existing sentence. Deny client writes and collection listing. The trusted service validates records, changes their status and manages the private quota. Firestore stores no image bytes, data URLs or download links.
- `storage.rules` currently denies all access. Keep that default and add an exact-object read rule for `users/{uid}/bubble-crops/{itemId}/image.jpg` in private Cloud Storage for Firebase. Require the verified owner's UID, a ready crop record and its matching saved sentence in Firestore. Check the stored JPEG type and byte size as well. Use authenticated reads without public or bearer-token download URLs. Keep client writes, listing and other paths denied. The trusted service alone uploads and deletes objects with bucket IAM permissions. Enable and test the rules' Firestore access before rollout. [Firebase Storage Rules conditions](https://firebase.google.com/docs/storage/security/rules-conditions)

Publish the metadata as ready only after the object is stored. Removing a crop hides it from reads while the service deletes its bytes. Removing the saved sentence, deleting its source comic from the account or turning off account crop sync also removes the corresponding account copies. Account deletion includes all crop objects, metadata and quota records before removing the Firebase account. Retry failed deletion and clean up abandoned uploads. Clearing this device removes local data only. The sentence stays usable across devices when its crop is missing or unavailable.

## Privacy policies

Before enabling sync, update both [`docs/privacy/index.html`](privacy/index.html) and [`src/utils/legalPages.ts`](../src/utils/legalPages.ts). Describe the local preview and separate upload choice. Name the synced data and its use for private cross-device study. Google would host the cropped comic pixels in Cloud Storage for Firebase and the linked card metadata in Firestore. Explain who can access crop data, including any operational access. Describe how to remove individual crops, turn off media sync, clear this device and delete the account. State the actual retention and deletion timing, including any backup or soft-delete period configured for the bucket. Explain how a reader can request a copy of their media separately from the text study exports. Keep crop bytes and media references out of AI requests, analytics, problem reports and the Community Gallery.

## Export

Island Pack, Anki and CSV export zero crops and zero media bytes. Existing text fields and source context continue to export. Omit image bytes, base64, object keys, download links and image markup.

- `toIslandPack` follows the external Island Pack v1 study format. It defines no interoperable media attachment or file bundle. Its `extra` field is app-specific and other apps can ignore it, so putting images there would increase file size without making the crop portable. [Island Pack v1 specification](https://github.com/elgansayer/shima-sanpo/blob/main/spec/island-pack/README.md)
- `toAnki` follows the same specification's exact five-column text format, including the GUID and the rendered Front and Back. Images or links would change the specified output and a text file cannot carry an Anki media bundle. [Anki export specification](https://github.com/elgansayer/shima-sanpo/blob/main/spec/island-pack/README.md#anki-export)
- `exportLanguageIslandCsv` uses fixed spreadsheet columns and produces a single text file. A media column would change those columns, and a sidecar would turn one download into a set of files. A private link would require the account, while a public link could expose comic content.

Any future media export needs a separate, explicit format and action with its own size, consent and rights checks. Account sync consent does not authorize an export.
