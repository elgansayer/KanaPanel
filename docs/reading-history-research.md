# Reading history research prototype

This note records a local, opt-in reading-history prototype for issue #101. It adds no UI
and no reader-visible text; the reader app is unchanged. **No reader data was collected.**

## What was built

`src/utils/readingHistory.ts` exports a pure module plus storage helpers:

- `ReadingHistoryEntry` stores only a series slug, a chapter id and every completion
  timestamp (`completions`, oldest first). A reread appends a newer timestamp and never
  removes or rewrites an earlier date.
- `sanitizeReadingHistory` accepts unknown JSON and never throws. It trims and caps ids at
  128 characters, drops non-finite or negative times, sorts each entry's completions,
  removes duplicates, and caps at 500 entries and 50 completions per entry.
- `recordCompletion` appends a completion only when it is newer than the last completion.
- `summarizeSession` converts timestamped `open`, `page`, `panel`, `chapter`,
  `speak-start`, `speak-stop`, `hidden` and `visible` events into chapter, page and panel
  counts plus `activeMs`, `readAloudMs` and `breaks`. Time while hidden is never counted.
  A visible gap longer than `longBreakMs` (a prototype threshold, not a measured one) is a
  break and is excluded from active and read-aloud time. Malformed or unsorted events do
  not throw.
- `loadReadingHistory`, `saveReadingHistory` and `clearReadingHistory` use the existing
  profile-scoped storage helpers (`scopedStorageKey`). When `enabled` is false, loads and
  saves touch no storage and return `[]`.

`src/utils/readingHistory.test.ts` covers garbage input, rereads preserving the first
completion date (a negative control for overwriting), repeated/older timestamps, hidden time
and long breaks, read-aloud time while hidden, malformed events, opt-out, and profile
scoping.

## Checks run

```bash
npx tsx --test src/utils/readingHistory.test.ts
npm test
npm run lint
npm run build
./.factory/verify.sh
git status --porcelain
```

- `npx tsx --test src/utils/readingHistory.test.ts` — exit 0, 8 tests, 8 pass, 0 fail.
- `npx tsx --test src/utils/readingHistory.test.ts` after a temporary mutation making
  `recordCompletion` overwrite completions — exit 1, expected `[1000, 2000]` but got
  `[2000]` (negative control; mutation reverted before the final runs).
- `npm test` — exit 0.
- `npm run lint` — exit 0 (no TypeScript errors).
- `npm run build` — exit 0.
- `./.factory/verify.sh` — printed `FACTORY VERIFY PASS`, exit 0.
- `git status --porcelain` — only the three new files:
  `docs/reading-history-research.md`, `src/utils/readingHistory.ts`, and
  `src/utils/readingHistory.test.ts`.

## Milestones compared with time measures

| Measure | What it rewards | Language learners | Low-vision readers |
|---|---|---|---|
| Chapters completed | Finishing a chapter; rereads keep earlier dates | Shows return to a series across weeks | Shows persistence independent of reading speed |
| Pages reached / panels reached | Movement through the comic | Captures progress without requiring a finished chapter | Captures progress when sessions are short or interrupted |
| Active time | Time with the tab visible and no long break | Useful as effort, but not comprehension | Counts time on task without punishing slow reading |
| Read-aloud time | Active time spent with speech playing | Measures listening practice alongside reading | Counts audio-assisted reading that vision alone may not sustain |
| Breaks | Long visible gaps | Separates study sessions from pauses | Avoids counting interruptions or rest as reading time |

## Limitations

- No reader UI, no events emitted by the real reader, and **no reader data collected**;
  every number in the tests is synthetic fixture data.
- Thresholds such as `longBreakMs`, the 500-entry cap and 50-completion cap are prototype
  values, not measured ones.
- No cross-device sync or resume; that is tracked separately in #43.
- The module does not send anything to Firestore, PostHog, `/api` routes or any network
  service, and the privacy text (which currently says no reading history is kept) is
  unchanged because the prototype is not wired into the app.
- No claim about any other reader application, including Mokuro Reader, is tested here.

## Recommendation

Implement reading history separately, opt-in and local-first, storing **chapter completion
dates including every reread** together with **active time and read-aloud time**, and keep
milestones (chapters, pages, panels) as the primary reader-facing progress signals. Treat
time measures as effort context, not as goals, and do not display break counts to readers.
Scope cross-device resume under #43 before exposing any history UI.
