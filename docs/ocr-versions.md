# OCR versions: what exists, what was tested, and storing versions

This note records what the checkout has today for comparing and rolling back OCR passes,
what the tests check, what could not be measured here, and a recommendation on storing
full versions versus changes. It adds no behaviour; no source file is changed.

## What exists today

`/api/panels/split-chapter` in `server.ts` writes one cache file per cut. A retry is a
new cut: `cutsFor()` puts `retry: crypto.randomUUID()` into the hash when `body.retry` is
`page` or `chapter` (`server.ts:3965`), and `cachedSplit` is skipped on a retry
(`server.ts:3996`). A completed pass writes `splits/<id>/result.json` (`server.ts:4161`)
only when every page loaded and no page failed AI reading
(`server.ts:4159`). A partial pass is not cached. There is no version list, version id or
read-old-version route.

The client keeps only the newest merged chapter. `handleSplitCurrentChapterPanels`
(`src/App.tsx:3515`) merges the returned panels over the open chapter with
`mergeChapterReaderEdits` (`src/App.tsx:3603`), then replaces `chapterData`
(`src/App.tsx:3631`), the cached chapter (`src/App.tsx:3634`) and the saved account
chapter (`src/App.tsx:3635`). The previous pass is not kept as a chapter the reader can
return to. It survives on disk only as the old cut's `result.json`, which nothing reads
as a version. Disk is therefore not a durable version store.

### Retention

`pruneUnownedCuts` is defined at `src/utils/panelCleanup.ts:41` and called from
`pruneStoredPanels` at `server.ts:588`. That caller passes `data/cache/panel-splits` and
`data/cache/panels`, the old shared panel cache, not the split-chapter result folders.
`pruneUnownedCuts` scans `splitsBase` for `<id>.json`, skips files newer than
`REPLACED_PANEL_MAX_AGE_MS`, skips owned cuts and cuts whose `panelSplitMode` is not
`gutter` or `none`, and deletes `panelsBase/<id>` and `splitsBase/<id>.json`. It does not
delete the `splits/<id>/result.json` directories written by the split-chapter route
(under an upload's folder or `uploadStore.cutsOf()`), so the issue's wording about
unreferenced cut directories refers to this shared panel cache, not to split-chapter
result directories. The older split-chapter `result.json` is still an orphan with no
version index.

```text
$ rg -n "pruneUnownedCuts|pruneStoredPanels" server.ts src/utils/panelCleanup.ts
src/utils/panelCleanup.ts:41:export async function pruneUnownedCuts(splitsBase: string, panelsBase: string, now = Date.now()): Promise<number> {
server.ts:109:import { pruneReplacedPanels, pruneUnownedCuts } from './src/utils/panelCleanup.ts';
server.ts:585:async function pruneStoredPanels(): Promise<void> {
server.ts:588:  const unowned = await pruneUnownedCuts(path.join(data, 'cache', 'panel-splits'), path.join(data, 'cache', 'panels'));
server.ts:4560:        .then(pruneStoredPanels)
$ rg -n "REPLACED_PANEL_MAX_AGE_MS" src/utils/panelCleanup.ts
6:export const REPLACED_PANEL_MAX_AGE_MS = 30 * DAY_MS;
13:  return stat !== null && now - stat.mtimeMs > REPLACED_PANEL_MAX_AGE_MS;
```

```text
$ rg -n "app\.post\('/api/panels/split-chapter'|retry: crypto\.randomUUID|readCachedSplit|cachedSplit = retry|writeFile\(path\.join\(cuts\.dir, 'result\.json'|loaded\.length === pageInputs\.length" server.ts
3865:  app.post('/api/panels/split-chapter', inWorkSlot(async (req, res) => {
3965:            ...(retry && { retry: crypto.randomUUID() }),
3987:    const readCachedSplit = async (dir: string): Promise<Record<string, unknown> | null> => {
3996:    let cachedSplit = retry ? null : await readCachedSplit(cuts.dir);
4008:        cachedSplit = await readCachedSplit(cuts.dir);
4159:      if (loaded.length > 0 && loaded.length === pageInputs.length && aiFailedPages === 0) {
4161:        await fs.promises.writeFile(path.join(cuts.dir, 'result.json'), JSON.stringify(responsePayload), 'utf-8');
$ rg -n "const handleSplitCurrentChapterPanels|const mergedSplit = mergeChapterReaderEdits|setChapterData\(nextChapter\)|setCachedChapter\(slug, nextChapter|saveChapterToAccount\(nextChapter" src/App.tsx
3515:  const handleSplitCurrentChapterPanels = useCallback(async (auto = false, retry?: 'page' | 'chapter', panelIndex?: number) => {
3603:      const mergedSplit = mergeChapterReaderEdits(
3631:      if (isOpen()) setChapterData(nextChapter);
3634:      setCachedChapter(slug, nextChapter, activeProfileId);
3635:      if (!(await saveChapterToAccount(nextChapter, savedDataUrl)) && isOpen()) {
```

## What was measured

Child #120 added `diffOcrVersions(previous, next)` in `src/utils/ocrVersions.ts:208`.
It returns one `PanelChange` per panel plus a summary with `textChanged`, `boxMoved`,
`reordered`, `added`, `removed`, `bookkeepingChanged`, `linesAdded` and `linesRemoved`
(`src/utils/ocrVersions.ts:39`, `src/utils/ocrVersions.ts:50`). Panels are matched by
`panel_id`, else `image_url`, else `page_number` + `panel_index`
(`src/utils/ocrVersions.ts:189`). Printed text (`original_jp` and `spaced_kana`) decides
`textChanged`; reader-edit bookkeeping is reported separately and never changes the OCR
categories. Boxes are compared raw, and panels are not re-sorted, so a reading-order
change inside a panel stays visible.

```text
$ rg -n "export function diffOcrVersions|export function rollbackOcrVersion|export interface OcrVersionSummary|export interface OcrVersionDiff|export interface OcrRollbackResult|function findMatch|function matchLines" src/utils/ocrVersions.ts
39:export interface OcrVersionSummary {
50:export interface OcrVersionDiff {
112:function matchLines(previous: DialogueEntry[], next: DialogueEntry[]): LinePair[] {
189:function findMatch(previous: PanelData, candidates: PanelData[], used: boolean[]): { index: number; matchedBy: MatchedBy } | null {
208:export function diffOcrVersions(previous: ChapterData, next: ChapterData): OcrVersionDiff {
286:export interface OcrRollbackResult {
314:export function rollbackOcrVersion(current: ChapterData, previous: ChapterData, now?: number): OcrRollbackResult {
```

```text
$ npx tsx --test src/utils/ocrVersions.test.ts 2>&1 | tail -n 15
✔ a reader-edited line paired with the fresh OCR line that reads its kept baseline is a text change (0.13085ms)
✔ damaged lines are left out instead of breaking the comparison (0.13295ms)
✔ rollback keeps a reader edit and flags edit_conflict when the older OCR reads differently (1.576215ms)
✔ rollback keeps a reader-added bubble at its index (0.30333ms)
✔ rollback reports orphaned saved-item ids for lines whose text changed, not for kept edits (0.356849ms)
✔ rollback keeps panel_id values that saved progress and bookmarks point at (0.250689ms)
✔ negative control: a hand-written rollback without mergeChapterReaderEdits loses the reader edit (0.234399ms)
ℹ tests 18
ℹ suites 0
ℹ pass 18
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 567.023829
```

The test file says every fixture is synthetic:

```text
$ sed -n '10,12p' src/utils/ocrVersions.test.ts
 * Every fixture in this file is synthetic. No real two-pass capture exists in this checkout
 * (there is no `data/` directory and no `GEMINI_API_KEY`), so the counts asserted below are
 * checks of the comparison logic, not measurements of real OCR quality.
```

So the passing tests show that the comparison and rollback logic behaves as asserted on
synthetic fixtures. They are not a measurement of real OCR changes or real OCR quality,
and the counts in the test output must not be read as measurements of a real chapter.

## What rollback keeps

Child #121 added `rollbackOcrVersion(current, previous, now?)` at
`src/utils/ocrVersions.ts:314`, returning `{ chapter, conflicts, orphanedItemIds }`
(`src/utils/ocrVersions.ts:286`). It passes the older chapter as the fresh OCR chapter to
`mergeChapterReaderEdits(previous, current, now)` and normalizes the result. The
synthetic tests above show that it keeps a reader edit and flags `edit_conflict` when the
older OCR reads differently, keeps a reader-added bubble at its index, keeps `panel_id`
values that progress and bookmarks point at, and reports orphaned saved-item ids when a
line's saved text disappears. The negative control shows that a hand-written rollback
without `mergeChapterReaderEdits` loses the reader edit.

Saved study items are not preserved by identity. `LanguageIslandItem`
(`src/types/reader.ts:234`) stores no panel or bubble reference; its text-derived id is
the only link. A rollback whose older text differs can orphan a saved item, which is what
`orphanedItemIds` reports. Study links (#50) have no stored bubble reference yet.

```text
$ rg -n "export interface LanguageIslandItem|export interface MangaBookmark" src/types/reader.ts
234:export interface LanguageIslandItem {
250:export interface MangaBookmark {
```

## Not verified

- No real two-OCR-pass capture was run or exists in this checkout. `ls data` fails (there
  is no `data/` directory), and `GEMINI_API_KEY` is unset, so no real Gemini OCR pass
  could be run here. The gallery comics in `public/gallery/` are not a two-pass capture.

```text
$ ls data
ls: cannot access 'data': No such file or directory
$ test -n "${GEMINI_API_KEY:-}" && echo set || echo unset
unset
$ git log --oneline -3
d3925190 Roll back an OCR version keeping reader edits (#134)
2e147dee Compare two OCR passes of one chapter (#130)
66761916 Research chapter-end navigation and reading queues (#127)
```

- All fixtures in `src/utils/ocrVersions.test.ts` are synthetic, as its header says.
- No UI review screen, no persisted version storage, no server route for versions, and no
  rollback action in the reader exist in this checkout; only the pure functions and their
  synthetic tests exist.
- Study links (#50) cannot be tested for preservation because `LanguageIslandItem` has no
  bubble reference yet.

## Recommendation

**Store full versions, not changes.** Each completed split already produces a complete
chapter payload (`result.json`), and rollback is built around comparing and merging a
complete older chapter with the current one via `mergeChapterReaderEdits`. A change-based
store would need a canonical base, a migration story when comparison or merge rules
change, and careful replay to reconstruct an older pass for `rollbackOcrVersion`; a
full-version store keeps each pass directly usable and makes `diffOcrVersions` a
presentation and review aid rather than the source of truth. The cost is storage for
whole chapter JSON, which can be bounded by a retention policy.

Implementation work this implies, not done here:

- Save each completed split result as an explicit version record linked to the chapter,
  with created time and cut id, instead of relying on an orphan `result.json`.
- Add server routes, below the signed-in requirement line in `server.ts`, to list and
  fetch a chapter's versions and to select a version to roll back to.
- Keep the merged chapter and the selected version id in account storage so a reader can
  switch versions; use `diffOcrVersions` only to show what changed.
- Apply `rollbackOcrVersion` on the server or client, persist the rolled-back chapter with
  reader edits, and show `conflicts` and `orphanedItemIds` to the reader.
- Add the panel/bubble reference from #50, or decide explicitly what happens to saved
  study items when their line text changes.
- Set a retention policy for full versions (for example, a bounded number per chapter)
  and delete versions with their source comic or account.
- Add real two-pass capture fixtures and browser checks once a Gemini key and stored page
  inputs are available; do not substitute synthetic fixture counts for them.

## How to repeat

```bash
npx tsx --test src/utils/ocrVersions.test.ts 2>&1 | tail -n 15
ls data
test -n "${GEMINI_API_KEY:-}" && echo set || echo unset
git log --oneline -3
```

On this checkout the first command printed `tests 18`, `pass 18` and `fail 0`; `ls data`
failed with `No such file or directory`; the key check printed `unset`.
