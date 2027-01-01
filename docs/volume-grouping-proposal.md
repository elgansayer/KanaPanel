# Volume grouping and downloadable placeholders: a proposal

This note proposes how KanaPanel could group a reader's comics into volumes that keep one identity
across devices, show which volumes are backed up in the account, offer a download for a backed-up
volume and a file picker for an entry that exists only on the device. It is design-only: it changes
no source file, rules file, catalog entry, dependency or check, and nothing in it has been built or
run. The only file added beside it is a test that keeps the note honest. Every statement about
KanaPanel comes from the code in this checkout; the statements about another project come from the
public pages named in that section.

## What is proposed

- Extend what exists instead of adding a second copy of it: the account's series and progress
  collections read through `src/services/firestoreService.ts` (the paths `users/${uid}/series` and
  `users/${uid}/progress`), the screen addresses in `src/utils/appView.ts`, the service-worker
  allowlist `navigateFallbackAllowlist` in `vite.config.ts`, the import path in
  `src/native/comicImport.ts` and `src/native/AddComicModal.tsx`, and the download in
  `src/native/downloadComic.ts`.
- A first form of grouping already exists. A library entry can carry a collection name and a
  position in it (`collection` and `collection_order` in `src/types/reader.ts`); the account's
  series document keeps them; the reader edits them in `src/components/EditComic.tsx`; and
  `src/utils/comicTags.ts` filters and orders by them. A volume is that grouping made stable.
- The library merges gallery, community, account and device entries by `series_slug`
  (`src/App.tsx`), so a volume identity has to sit beside that key and never replace it.
- If volumes ever get a screen of their own, its address must be added to the address table in
  `src/utils/appView.ts` and to `navigateFallbackAllowlist` in `vite.config.ts`, which
  `src/utils/appView.test.ts` already checks. The phone app has no addresses, so the back button
  has to keep working without one.

## Stable volume identity

- Today a group is identified by its name. `collectionKey()` in `src/utils/comicTags.ts` builds the
  key from the owner and the trimmed name, so renaming a collection changes its identity; the owner
  part keeps one reader's collection apart from another reader's identically named one.
- A volume identity has to survive a rename, a title edit and a reimport on another device; it has
  to be made once and never recomputed from the display name; and if it is ever used as a document
  id it has to satisfy the guard that the progress reads and writes already use
  (`loadSeriesProgressDoc` and `saveSeriesProgressCloud` in `src/services/firestoreService.ts`
  accept only lower-case letters, digits and hyphens, two to eighty of them).
- Values that already exist and could be the source: the `.mokuro` format read by
  `src/utils/mokuro.ts` carries a title UUID and a volume UUID, which KanaPanel parses into
  `MokuroMeta` today but does not keep on the library entry; for comics without one, `comicSlug()`
  in `src/native/comicImport.ts` already derives a stable folder name from the title and hashes
  titles that are not ASCII through `makeFirestoreSafeId` in `src/utils/gigaviewer.ts`.
- Proposal: the identity is derived once, when the volume is first made, from the strongest source
  available (the imported volume UUID when the files carry one, otherwise the existing slug
  derivation over the volume's title), kept beside the display name, and left alone afterwards.
  Renaming then changes the name only. No field, collection or route is named here, because none
  of this is to be built yet.
- Chapters inside a volume keep the identity they have: `chapterIdFor()` and the `chapter_id`
  matching in `mergeChapterIntoManifest()` (`src/native/comicImport.ts`). `docs/resume-account-sync-audit.md`
  shows that a reading place is matched by series slug and chapter id, so a volume identity that
  replaced either would lose the reader's place.
- To settle before building: two imports of the same volume that produce different identities have
  to be recognised as one volume, and the audit records that slugs can collide and that a legacy
  device folder can carry a name that never went through `comicSlug()`.

## An account catalog entry that tracks backup availability

- Today availability is implied, not recorded. An entry is in the account when `loadUserSeriesPage`
  returns it from `users/${uid}/series`; its chapter summaries are watched with
  `watchUserChapters`; a chapter's panels are fetched when they are needed or live in a server
  file; and an entry that exists only on the device is found by `src/native/profileComics.ts` and
  `src/native/comicStore.ts` with addresses under `DEVICE_PREFIX` (`src/native/devicePaths.ts`).
- `docs/resume-account-sync-audit.md` records the gap this leaves: a second device can hold a
  progress document in `users/${uid}/progress` for a comic whose files it does not have.
- Proposal: the account catalog entry records whether the volume's files are backed up, so a device
  without the files can show the entry as a placeholder that can be downloaded instead of hiding
  it. The record belongs on the existing series document that `loadUserSeriesPage` reads, not in a
  second collection, and a placeholder carries nothing beyond what the catalog already shows.
- Constraint: `firestore.rules` validates that document against a fixed list of keys
  (`isValidUserSeries` allows only the keys it names, `collection` and `collectionOrder` among
  them), so recording anything new there is a rules change and is out of scope now. The same rules
  keep a reader's series and progress documents readable only by their owner.

## A download action for a backed-up volume

- Reuse `downloadComic` in `src/native/downloadComic.ts`. It takes one link, refuses anything but
  an https address without credentials, refuses redirects, stops at 30 MB, reads the first bytes to
  tell a PDF, a ZIP, a CBZ, an EPUB and images apart, and returns a file. Today it serves a pasted
  link in `src/native/AddComicModal.tsx` and the download in `src/components/UploadPipelineModal.tsx`.
- The action would take the address the account catalog entry already holds for the volume, hand it
  to `downloadComic`, and give the resulting file to the same import path the picker uses, so the
  downloaded volume lands in the same folder with the same chapter ids.
- To settle before building: `downloadComic` accepts only a public https address with no
  credentials and no redirect, while a reader's own account files are addressed relative to the app
  and need the reader's sign-in (`resolveApiUrl` in `src/utils/profileStorage.ts` and the image
  session in `src/native/imageSession.ts`). Whether a backed-up volume can be fetched through
  `downloadComic` as it stands, or needs a signed-in fetch beside it, has to be answered first.
  Nothing here changes that function.

## A file-picker action for a device-only entry

- Reuse the existing picker. The add-comic dialog in `src/native/AddComicModal.tsx` already has a
  file input with a list of accepted types and hands the chosen files to the import path, which
  resolves the folder with `folderFor()` and `comicSlug()` and merges chapters by `chapter_id`
  (`src/native/comicImport.ts`).
- The action would open that same dialog for the entry, so the reader supplies the files again. The
  existing replace-or-add behaviour keeps the chapter ids, and `relinkTitle()` keeps the title the
  comic was imported with.
- It must not create a second import path, and it must not upload anything by itself: the audit
  records that a plain page-image comic stays on the device unless the reader chooses to upload it.

## Privacy and Play-policy consequences

- Private comic data — titles, words, file names, addresses and IDs — must never reach error
  reports or usage counts. Those leave through `reportError` and `count` in `src/utils/improve.ts`,
  only after the reader has agreed, and `src/utils/improveRules.ts` decides what may be in them:
  `onlyAllowed` keeps a fixed list of keys, `safeMessage` takes the reader's text out of a message,
  and `collectionsOf` reduces a document path such as an account and a comic to `users/progress`.
- A volume identity is an ID, so it must never be passed to `reportError` or `count` at all.
  Nothing about a volume may be sent as telemetry: no title, no identity, no file name, no address,
  and no count of a reader's volumes. Counting that a placeholder was shown would need a new
  allowed key in `src/utils/improveRules.ts`, which is not proposed here.
- Publisher-link comics stay admin-only. `src/utils/adminComics.ts` builds what the administration
  screen shows, `src/components/AdminView.tsx` shows it, and who is an administrator is the
  `admins` collection in `firestore.rules`. A placeholder or a download must never make a
  publisher-link comic visible to a reader who is not an administrator, because of the rules of
  Google Play.
- Any new reader-visible text would have to be written inside the translation calls and translated
  with `npm run menus`; any new data sent would require changing both privacy policies
  (`docs/privacy/index.html` and `src/utils/legalPages.ts`) and the Play answers in
  `mobile/docs/PLAY-CONSOLE-ANSWERS.md` first. None of that is done here.

## Comparison with Mokuro Reader

Mokuro Reader is a different program, a web reader for comics processed by another tool; it is not
the `.mokuro` file format that `src/utils/mokuro.ts` reads. What follows was read on 2027-01-01 from
two public pages, and nothing else about that project is claimed here.

- Its README, https://github.com/Gnathonic/mokuro-reader (the README of the main branch), says
  that cloud integration covers Google Drive, MEGA, OneDrive and WebDAV, with a local folder on
  desktop Chromium; that a whole library can be backed up to a connected provider; that backed-up
  volumes and cloud-only volumes appear as downloadable placeholders in the catalog; that a cloud
  volume can be downloaded from the catalog on another device; and that read progress and stats
  sync across devices.
- Its pull request 233, https://github.com/Gnathonic/mokuro-reader/pull/233 (merged on 4 July
  2026), says that a volume rename is keyed by the volume's UUID; that on a re-download the reader
  trusts the metadata inside the sidecar file over the file name, so a rename that did not
  regenerate the sidecar silently reverted and broke series grouping; that cloud-only volumes block
  a series rename with a download-first notice; and that fetching a volume's metadata without its
  files is still open there, waiting on metadata that survives deletion.
- What KanaPanel would take from it: an identity that is separate from the display name, a
  placeholder that is honest about having no files, and a download that starts from the catalog.
- What it would not take: KanaPanel keeps a reader's own comics in the reader's own account rather
  than in a third-party drive, keeps its catalog entries in `users/${uid}/series`, and has to keep
  publisher-link comics admin-only.

## Out of scope now

- No schema, rules or catalog change: `firestore.rules` is unchanged, the account catalog is
  unchanged, no source file changes, no dependency is added, and `.factory/verify.sh` is unchanged.
- What the resume flow has shown so far: issue #72 is closed, and its merged pull request
  (https://github.com/elgansayer/KanaPanel/pull/128) records a browser check that a second device
  which reimports the same plain chapter opens at the panel the account saved, and that an older
  device cannot silently replace a newer cloud place, with a negative control. The same pull request
  records that the whole signed-in suite still exits non-zero at an earlier failure that also
  happens without the change, so the new steps were verified through a focused run.
  `docs/resume-account-sync-audit.md` is a read-only audit of the code, not a runtime proof.
- Issue #43 shows as closed (`gh issue view 43 --json state`), so the sentence in issue #73 that
  the parent waits for this one is not repeated here as current state.
