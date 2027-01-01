# Reading place and account sync audit

This note records how KanaPanel stores and restores a reading place for each kind of comic in
its library, and where a place can be lost, duplicated or collide with another comic. It is a
read-only audit: no source file is changed by this task. Every claim below is from the code in
this checkout; there is no emulator, browser or production-data claim.

## How a place is stored

- `persistProgressRecord()` (`src/App.tsx:2464`) keeps the per-series map in
  `localProgressMap` (`src/App.tsx:2468`) and also writes the single most recent place to
  `PROGRESS_STORAGE_KEY` (`kanapanel.progress.v2`, `src/utils/readerState.ts:23`,
  `src/App.tsx:2471`). The per-series map is persisted to `READ_CHAPTERS_STORAGE_KEY`
  (`src/App.tsx:1561`, `src/App.tsx:1565`), scoped by profile through
  `readScopedStorage` / `writeScopedStorage` (`src/utils/profileStorage.ts:44`,
  `src/utils/profileStorage.ts:73`).
- When signed in, the same call syncs the record through `saveSeriesProgressCloud()`
  (`src/App.tsx:2498`, `src/services/firestoreService.ts:662`). Scroll-only saves are delayed
  3 s and filtered by `shouldSyncProgressToCloud()` (`src/App.tsx:2493`,
  `src/utils/firestorePlan.ts:130`); visibility/page exit flushes a pending save
  (`src/App.tsx:2452`). The other cloud-save caller is `uploadGuestPlaces()`
  (`src/App.tsx:582`, `src/App.tsx:595`).
- Cloud reads are the paginated `loadUserProgressPage()` (`src/App.tsx:1400`,
  `src/services/firestoreService.ts:611`) and the single-series `loadSeriesProgressDoc()`
  (`src/App.tsx:1942`, `src/services/firestoreService.ts:592`). Both map through
  `mapProgressDoc()` (`src/services/firestoreService.ts:143`), which sanitizes the panel with
  `sanitizePanelPlace()` (`src/services/firestoreService.ts:151`,
  `src/utils/readerState.ts:342`).
- When signed in, `progressBySeries` reads `cloudProgressMap`; when signed out it reads
  `localProgressMap` (`src/App.tsx:855`). Cloud places are copied back into the local map
  (`src/App.tsx:1584`), so the signed-in device has both copies.

### Two merge rules that decide which place wins

- `newestPlace()` (`src/App.tsx:371`) is used by `placeFromAccount()` (`src/App.tsx:876`,
  `src/App.tsx:881`) only for a slug edited in this session that has not conflicted. It compares
  the single stored local place (`loadSavedProgress`, `src/App.tsx:360`) with the cloud record.
  If the local record is newer it spreads `panelId: here.panelId` and
  `panelNumber: here.panelNumber` over the cloud record (`src/App.tsx:374`–`src/App.tsx:380`).
  Because `sanitizeProgress()` returns `...sanitizePanelPlace(obj)` (`src/utils/readerState.ts:321`)
  and `sanitizePanelPlace()` returns `{}` when `panelId` is missing or invalid
  (`src/utils/readerState.ts:343`), a local place without a panel **clears the cloud panel** in
  the returned record. Also `sanitizeProgress()` supplies `Date.now()` when `updatedAt` is
  missing (`src/utils/readerState.ts:314`), so an old local record without a timestamp can look
  newer than the cloud. Separately, `saveSeriesProgressCloud()` writes
  `{ panelId: '', panelNumber: 1, ...sanitizePanelPlace(record) }` (`src/services/firestoreService.ts:672`),
  so a panel-less save also clears the stored panel.
- `mergePlace()` (`src/utils/guestProfile.ts:21`) picks one whole winner by
  `!theirs.lastChapterId || (mine.lastChapterId && (mine.updatedAt ?? 0) >= (theirs.updatedAt ?? 0))`
  (`src/utils/guestProfile.ts:23`) and unions only `readChapters` (`src/utils/guestProfile.ts:26`).
  Consequences: a cloud record with no `lastChapterId` always loses to the local record; a local
  record with an empty `lastChapterId` always loses even when newer (the expression yields `''`);
  missing timestamps compare as `0`, and equal timestamps let `mine` win. The winner's chapter,
  scroll and panel fields are taken whole; the loser's unread chapters are preserved only through
  the union. It is used for guest-to-account places (`src/utils/guestProfile.ts:45`) and for
  queued guest places (`src/App.tsx:591`).

### Restore precedence

- `pendingBookmarkTargetRef` (`src/App.tsx:827`) wins over `pendingScrollRestoreRef`
  (`src/App.tsx:824`). On a chapter cache hit, load, or panel-restore effect, if a bookmark target
  is set the scroll restore is cleared (`src/App.tsx:2194`–`src/App.tsx:2195`,
  `src/App.tsx:2228`–`src/App.tsx:2229`, `src/App.tsx:2913`–`src/App.tsx:2914`). Otherwise the
  saved scroll is applied after chapter render (`src/App.tsx:2196`–`src/App.tsx:2201`).
- A cloud place sets a bookmark target when it has `panelId`, otherwise it sets only the scroll
  restore (`src/App.tsx:2005`–`src/App.tsx:2016`). Opening a comic from the library
  (`handleSelectSeries`, `src/App.tsx:2932`) sets only a bookmark target when stream mode has
  `lastChapterId` and `panelId` (`src/App.tsx:2941`), and always starts at the top
  (`src/App.tsx:2946`); a stored place with `scrollY` but no `panelId` is therefore not restored
  by that handler.

## Library types

| Library type | Where the place lives | Second device | Reimport | Evidence |
| --- | --- | --- | --- | --- |
| Account-backed (series with a cloud manifest, including uploaded and scraped/link series) | Firestore `users/{uid}/progress/{seriesSlug}`; local copy in both local maps | Restored from the cloud page/single doc when the slug matches `^[a-z0-9-]{2,80}$` and the write won the revision check. A stale device write returns `applied: false` and keeps the cloud place. | Chapters are replaced by matching `chapter_id`; no duplicate if ids agree. | `src/services/firestoreService.ts:596`, `src/services/firestoreService.ts:667`, `src/services/firestoreService.ts:679`, `src/App.tsx:1400`, `src/App.tsx:1942`, `src/utils/readerState.ts:334` |
| Plain page-image chapters | Device files under `comicFolder(profileId, meta.slug)/chapter_NNNN`; progress keyed by `meta.slug` | The comic itself stays device-only unless the reader ticks `uploadPlainToAccount`, which defaults to false. Progress can still be written to the account while signed in because `persistProgressRecord()` does not check whether the comic exists in the account, so a second device can have a progress doc but no comic to open. If uploaded, `accountSeries` keeps the local `series_slug`, so the progress key stays the same. | Same title and chapter number resolve to the same folder and `chapterIdFor()` id; the modal finds the existing chapter and asks to replace, and `mergeChapterIntoManifest()` filters by `chapter_id`. A different chapter number (or a title that normalizes the same) creates another chapter/folder entry. | `src/native/AddComicModal.tsx:133`, `src/native/AddComicModal.tsx:473`–`src/native/AddComicModal.tsx:491`, `src/native/comicStore.ts:180`–`src/native/comicStore.ts:187`, `src/native/comicImport.ts:52`, `src/native/comicImport.ts:97`, `src/native/AddComicModal.tsx:468`, `src/App.tsx:3813`–`src/App.tsx:3836` |
| AI-cut | Local device copy under `meta.slug` after `saveConvertedComic()`; same progress path | If signed in, `method === 'ai'` passes `uploadToAccount = true`, so the saved device copy is uploaded after saving. If that upload fails it stays local-only (`Upload failed.` notice). The temporary `/api/upload/cloud-ocr` copy uses `seriesSlug = app-${meta.slug}` (`src/native/AddComicModal.tsx:379`) and is deleted after the local save (`src/native/AddComicModal.tsx:434`–`src/native/AddComicModal.tsx:436`), so `app-…` is an upload-store folder, not a client progress key. The account series keeps `meta.slug` (`src/App.tsx:3816`–`src/App.tsx:3822`); the upload-store form uses `device-${series.series_slug}` (`src/native/comicStore.ts:257`), another server folder, not the Firestore progress key. | The converted chapter is forced to `chapterIdFor(chapterNumber)` (`src/native/AddComicModal.tsx:417`) and replaces an existing chapter with that id; a different chapter number saves a second chapter. Reusing the same files under a different title uses the same cached conversion (`src/native/unsavedConversions.ts:18`–`src/native/unsavedConversions.ts:20`, `src/native/AddComicModal.tsx:368`) but saves it under the new title's slug. | `src/native/AddComicModal.tsx:367`–`src/native/AddComicModal.tsx:437`, `src/native/comicStore.ts:195`–`src/native/comicStore.ts:212`, `src/native/comicImport.ts:101`, `src/native/comicImport.ts:116` |
| Processed / Mokuro | Device files; processed uses the manifest `series_slug` through `folderFor()` → `comicSlug(fileSlug)`; Mokuro uses the title slug unless given `meta.slug`. Progress keyed by `meta.slug`. | Device-only unless uploaded to the account. `folderFor()` first matches an existing folder by `comicTitleKey`, and a processed file's `fileSlug` branch ignores the title, so files that resolve to the same slug share one folder. | Existing chapter ids from `processed.chapters` are checked against the manifest (`src/native/AddComicModal.tsx:467`–`src/native/AddComicModal.tsx:471`); matching ids are replaced (`src/native/comicImport.ts:97`) and differing ids are added, so the same content under different ids becomes duplicate chapters. A manifest with an empty `series_slug` falls back to the title (the truthy `fileSlug` test). | `src/utils/processedComic.ts:268`, `src/native/AddComicModal.tsx:81`–`src/native/AddComicModal.tsx:85`, `src/native/AddComicModal.tsx:461`, `src/native/comicStore.ts:216`–`src/native/comicStore.ts:235`, `src/utils/mokuro.ts:413` |
| Gallery (bundled free comics and published gallery stories) | Bundled `/gallery/<slug>/` files (`GALLERY_PREFIX`) or `/data/gallery/<id>/`; same `persistProgressRecord()` progress path, keyed by the gallery slug | Signed-in readers restore from the cloud progress doc like any other slug; signed-out readers use local storage only. No device file or import step. | Not re-imported. | `src/native/devicePaths.ts:8`, `src/native/devicePaths.ts:21`–`src/native/devicePaths.ts:26`, `src/utils/gallery.ts:14`, `src/utils/gallery.ts:21`, `src/utils/gallery.ts:30`, `src/App.tsx:2464`–`src/App.tsx:2519` |

Guest and signed-out storage: a guest's places are local per-profile records; on native sign-in
`moveGuestProfile()` merges them with `mergePlace()` and queues the guest places under
`PLACES_TO_UPLOAD_STORAGE_KEY` (`src/App.tsx:562`–`src/App.tsx:570`), then
`uploadGuestPlaces()` merges and saves them to the account (`src/App.tsx:582`–`src/App.tsx:601`).

## Slug collisions and slug guards

- `comicTitleKey()` normalizes NFKC, lower-cases and collapses spaces
  (`src/native/comicImport.ts:25`–`src/native/comicImport.ts:26`), so titles differing only by
  case, width or spacing are treated as the same comic by `folderFor()` (`src/native/AddComicModal.tsx:84`).
- `comicSlug()`'s ASCII branch strips all non-alphanumerics to hyphens and truncates to 48 chars
  (`src/native/comicImport.ts:35`–`src/native/comicImport.ts:36`), so different ASCII titles such
  as punctuation variants or titles sharing the first 48 slug chars can collide. The non-ASCII
  branch hashes the full normalized key with `makeFirestoreSafeId()`
  (`src/native/comicImport.ts:37`, `src/utils/gigaviewer.ts:198`–`src/utils/gigaviewer.ts:212`),
  which avoids the simple prefix collision for non-ASCII titles.
- The Firestore slug guard is `/^[a-z0-9-]{2,80}$/` in both `loadSeriesProgressDoc()` and
  `saveSeriesProgressCloud()` (`src/services/firestoreService.ts:596`,
  `src/services/firestoreService.ts:667`). The non-ASCII branch produces
  `<lowercase-prefix>-<lowercase-hex>` (the underscore is replaced by a hyphen,
  `src/native/comicImport.ts:37`), length at most 24 + 1 + 16 = 41, so it **does** satisfy that
  guard; the ASCII branch produces 2–48 lower-case alphanumeric/hyphen chars and also satisfies
  it. `seriesSlugForEpisodeUrl()` produces lower-case alphanumeric/hyphen up to 60 chars
  (`src/utils/gigaviewer.ts:151`–`src/utils/gigaviewer.ts:157`), also inside the guard.
  A slug outside the guard would make load return `null` and save return
  `{ applied: false, record: null }`, silently leaving progress local-only. The only way to get
  such a slug from the current code is a legacy/imported folder whose name bypasses `comicSlug()`
  (`findProfileComics()` uses folder names as slugs, `src/native/profileComics.ts:65`–`src/native/profileComics.ts:76`);
  no current device-import path creates one (`src/native/comicImport.ts:33`–`src/native/comicImport.ts:37`).
- Server upload routes use a stricter slug guard `/^[a-z0-9-]{2,60}$/`
  (`server.ts:295`, `server.ts:3069`, `server.ts:3386`). Both prefixes fit: `app-` + a 48-char
  slug is sliced to 60 and trailing hyphens removed (`src/native/AddComicModal.tsx:379`);
  `device-` + a 48-char slug is at most 55 (`src/native/comicStore.ts:257`).
- Cross-type collisions are possible: a device comic whose title slug equals a gallery slug
  (for example `free-rainy-day-cat-ja`, whose slug comes from `src/gallery.json` via
  `src/utils/gallery.ts:13`–`src/utils/gallery.ts:14`) shares the same progress key
  `series_slug`; `allSeries` maps entries by `series_slug` and merges same-slug entries
  (`src/App.tsx:939`–`src/App.tsx:985`). Two processed files whose manifest slugs normalize to
  the same `comicSlug()` also share a folder and progress key, as do two titles matching the
  same `comicTitleKey()`. `moveComic()` tries to separate an older mismatched Japanese title
  on guest-to-account moves (`src/native/profileComics.ts:126`–`src/native/profileComics.ts:131`),
  but only for that migration path.

## PR #44 state

Observed in this checkout with `gh pr view 44 --json number,state,mergeable,mergeStateStatus,headRefName,baseRefName`:

```json
{"baseRefName":"main","headRefName":"factory/gh-kanapanel-issue-43","mergeStateStatus":"UNKNOWN","mergeable":"UNKNOWN","number":44,"state":"MERGED"}
```

`git log --oneline -5` starts with `68371880 Merge pull request #44 from
elgansayer/factory/gh-kanapanel-issue-43`, and
`git merge-base --is-ancestor 68371880 origin/main` exits 0. PR #44 is therefore already merged
into `origin/main`; the issue's statement that it conflicts with `origin/main` is stale and is
not repeated as current state.

## Not verified / out of scope

- This audit did not run the signed-in browser tests or an emulator, and did not inspect any
  live Firestore documents or production device storage. The second-device and reimport
  outcomes above are derived from the cited code paths.
- No production evidence was gathered for legacy native device folders whose names might
  predate `comicSlug()` and fail the Firestore slug regex; that is noted only as the remaining
  code-path possibility.
- Conflict resolution after a revision mismatch (`conflictedProgressSlugsRef`) and the exact
  merge of a guest's `lastPlace` were only read from code; no runtime test was added because
  this task changes no behaviour.
