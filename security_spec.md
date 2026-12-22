# KanaPanel Firestore Security Specification (Phase 0)

## 1. Data Invariants
1. **Strict Private User-Only Isolation**: Every collection in Firestore lives strictly under `/users/{userId}` (`/users/{userId}`, `/island/{itemId}`, `/progress/{seriesSlug}`, `/bookmarks/{bookmarkId}`, `/series/{seriesSlug}`, `/series/{seriesSlug}/chapters/{chapterId}`, and `/series/{seriesSlug}/chapterPanels/{chapterId}`). All paths outside `/users/{userId}/**` are denied by the global catch-all rule (`allow read, write: if false`). Every read and write requires `request.auth != null && request.auth.token.email_verified == true && request.auth.uid == userId` AND verifies `ownerId == request.auth.uid` on the document.
2. **Master Gate & Atomic Batch Integrity**:
   - Creating or updating `/users/{userId}/island/{itemId}`, `/users/{userId}/progress/{seriesSlug}`, `/users/{userId}/bookmarks/{bookmarkId}`, or `/users/{userId}/series/{seriesSlug}` requires `/users/{userId}` to exist (`exists(...)`).
   - Creating or updating `/users/{userId}/series/{seriesSlug}/chapters/{chapterId}` requires `/users/{userId}/series/{seriesSlug}` to exist (`existsAfter(...)`), enabling atomic batched creation of a series and its chapters.
   - Creating or updating `/users/{userId}/series/{seriesSlug}/chapterPanels/{chapterId}` requires `/users/{userId}/series/{seriesSlug}/chapters/{chapterId}` to exist (`existsAfter(...)`), ensuring panel payloads cannot be orphaned from their chapter summary.
3. **No Bulk Listing of Users or Heavy Panel Blobs**: `allow list` is strictly `false` on `/users/{userId}` and `/users/{userId}/series/{seriesSlug}/chapterPanels/{chapterId}`.
4. **Immutable Ownership & Temporal Integrity**: `uid`, `ownerId`, `id`, `kind`, `seriesSlug`, `chapterId`, `panelId`, and `createdAt` can never be mutated after creation; `createdAt` (on create) and `updatedAt` (on create and update) must strictly equal `request.time`.
5. **Bounded Arrays & Strings**: Every string field enforces strict `.size()` caps; `readChapters` is capped at 500 entries with element type verification; `panels` inside `chapterPanels` is capped at 150 entries and never embedded in chapter summaries.
6. **Zero Redundant Rule Reads on List Queries**: Every `allow list` rule enforces `isOwner(userId) && resource.data.ownerId == request.auth.uid` without calling `get()` or `exists()`.

## 2. The "Dirty Dozen" Attack Payloads (All Must Fail with PERMISSION_DENIED)
1. **Cross-User Read/List**: User B executes `get('/users/userA')`, `list('/users/userA/series')`, or `list('/users/userA/bookmarks')`.
2. **Legacy Public Path Access**: Any user (signed in or guest) tries to read or write `/series/sample-series` or `/series/sample-series/chapters/ch1`.
3. **Shadow Field & Settings Poisoning on Profile**: User A creates `/users/userA` with an extra `isAdmin: true` field, an unknown key inside `settings`, an unsupported `ttsVoice`, or out-of-range `ttsRate` / `translationScale`.
4. **Unverified Email Write**: User with `email_verified: false` tries to read or write `/users/userA/island/word_1` or `/users/userA/series/sample-series`.
5. **Owner Spoofing**: User A tries to create `/users/userA/bookmarks/bm_1` or `/users/userA/series/sample-series` with `ownerId: 'userB'`.
6. **Orphaned Subcollection Write**: User A tries to create `/users/userA/series/sample-series/chapterPanels/ch1` without a parent `/users/userA/series/sample-series/chapters/ch1` document.
7. **Timestamp Forgery**: User A creates or updates `/users/userA/progress/sample-series` with a client-supplied backdated `createdAt` or `updatedAt`.
8. **ID Poisoning**: User A tries to create `/users/userA/series/..admin` or a 200-char document ID.
9. **Array Poisoning on `readChapters` / `panels`**: User A writes `readChapters: [12345]` (non-string) or > 500 items, or `panels: ["bad"]` or > 150 items.
10. **Immutable Field Mutation**: User A updates `/users/userA/island/word_1` trying to change `kind` from `'word'` to `'sentence'` or alter `createdAt`.
11. **Heavy Payload Smuggling into Chapter Summary**: User A tries to write a `panels` field onto `/users/userA/series/sample-series/chapters/ch1`.
12. **Bulk Listing Heavy Panel Blobs or Users**: User A executes `list('/users')` or `list('/users/userA/series/sample-series/chapterPanels')`.
