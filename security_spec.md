# KanaPanel Firestore Security Specification (Phase 0)

## 1. Data Invariants
1. **Private User Isolation**: `/users/{userId}`, `/users/{userId}/island/{itemId}`, `/users/{userId}/progress/{seriesSlug}`, and `/users/{userId}/bookmarks/{bookmarkId}` are readable and writable ONLY by the authenticated, email-verified user whose `request.auth.uid == userId`.
2. **Master Gate Parent Integrity**: Creating or updating documents in `/users/{userId}/island/{itemId}`, `/users/{userId}/progress/{seriesSlug}`, or `/users/{userId}/bookmarks/{bookmarkId}` requires parent `/users/{userId}` to exist. Creating or updating `/series/{seriesSlug}/chapters/{chapterId}` requires parent `/series/{seriesSlug}` to exist.
3. **Immutable Ownership & Timestamps**: `uid`, `ownerId`, `createdByUid`, `seriesSlug`, `chapterId`, `panelId`, and `createdAt` can never be mutated after creation; `createdAt` and `updatedAt` must strictly equal `request.time`.
4. **Shared Gallery Public Visibility**: `/series/{seriesSlug}` and `/series/{seriesSlug}/chapters/{chapterId}` enforce `resource.data.isPublic == true` on `get` and `list` queries so non-public or malformed records cannot be listed.
5. **Bounded Arrays & Strings**: Every string field enforces strict `.size()` caps; `readChapters` is capped at 500 entries with element type verification; `panels` is capped at 150 entries.
6. **Verified Identity Writes**: Every write requires `request.auth != null && request.auth.token.email_verified == true`.

## 2. The "Dirty Dozen" Attack Payloads (All Must Fail with PERMISSION_DENIED)
1. **Cross-User Profile Read**: User B executes `get('/users/userA')` or `list('/users/userA/bookmarks')`.
2. **Shadow Field & Settings Poisoning on Profile**: User A creates `/users/userA` with an extra `isAdmin: true` ghost field, an unknown key inside `settings`, an unsupported `ttsVoice`, or an out-of-range `ttsRate` / `translationScale`.
3. **Unverified Email Write**: User with `email_verified: false` tries to create `/users/userA/island/word_1` or `/users/userA/bookmarks/bm_1`.
4. **Owner Spoofing on Island/Bookmarks**: User A tries to create `/users/userA/island/word_1` or `/users/userA/bookmarks/bm_1` with `ownerId: 'userB'`.
5. **Orphaned Subcollection Write**: User A tries to create `/users/userA/island/word_1` or `/users/userA/bookmarks/bm_1` when `/users/userA` does not exist.
6. **Timestamp Forgery**: User A creates `/users/userA/progress/one-punch-man` or `/users/userA/bookmarks/bm_1` with a backdated client `createdAt`.
7. **ID Poisoning**: User A tries to create `/series/` with a 200-char ID or invalid characters `../admin`.
8. **Array Poisoning on readChapters**: User A writes `readChapters: [12345]` (non-string element) or > 500 items.
9. **Immutable Ownership Hijack**: User B updates `/series/one-punch-man` to change `createdByUid` to `'userB'`.
10. **Non-Owner Series Metadata Tampering**: User B updates `englishTitle` or `startUrl` on a series owned by User A.
11. **Private Series Creation Bypass**: User A creates `/series/secret` with `isPublic: false` to hide an unindexed record.
12. **Blanket List Without Public Filter**: Unfiltered list on `/users` or listing `/series` documents where `isPublic != true`.
