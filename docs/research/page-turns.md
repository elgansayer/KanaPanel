# Faster page turns: blocker and measurement plan

Research for #98, 2027-01-01. This note records what is missing from the checkout and how the
page-turn measurements are taken; it adds no enabled reader behaviour. The prototype flag used by
the later comparison is off unless the address carries `pagePreloadDepth`.

## Whole page mode (#48) has no reader view in this checkout

The issue asks about Whole page mode (#48). The merged tree now has the optional whole-page
**schema** from #118 (`page_image_url` on `PanelData`, `page_bbox` on `DialogueEntry`) and the
single-page/two-page spread layout in the scroll reader from #117, but there is still no Whole
page reader mode: no view renders `page_image_url`, and the reader has `PanelStream` (scroll,
now with page spreads) and `PanelFocusLab` (one panel at a time). The `wholePage` matches below
are the cutter's `wholePages` variable, not a reader mode.

```text
$ rg -n "page_image_url|wholePage" src
src/types/reader.ts:63:  page_image_url?: string;
src/native/cutPages.ts:46:  const wholePages = findWholePageIndexes(chapter.panels);
src/native/cutPages.ts:50:    if (!wholePages.has(i)) {
src/native/cutPages.ts:54:    onProgress(done, wholePages.size);
src/utils/wholePageGeometry.test.ts:29:    page_image_url: '/data/processed/my-manga/chapter_0001/page_001.webp',
src/utils/wholePageGeometry.test.ts:34:  assert.equal(imported.page_image_url, panel.page_image_url);
src/utils/wholePageGeometry.test.ts:46:      page_image_url: 7,
src/utils/wholePageGeometry.test.ts:55:  assert.equal(panel.page_image_url, undefined);
src/utils/wholePageGeometry.test.ts:64:    read([{ panel_id: 'p1', image_url: 'panel_001.webp', page_image_url: 7, dialogues: [line] }]),
src/utils/readerState.ts:550:    if ('page_image_url' in panel && typeof panel.page_image_url !== 'string') {
src/utils/readerState.ts:551:      const { page_image_url: _drop, ...rest } = panel;
src/utils/chapterShape.ts:43:    [panel.panel_id, panel.alt, panel.uncut_image_url, panel.page_image_url].every((v) => absentOr(v, isText)) &&
src/utils/chapterShape.ts:88:        ...(sound ? panel : { is_panel_cut: panel.is_panel_cut === true || undefined, page_image_url: isText(panel.page_image_url) ? panel.page_image_url : undefined }),
$ echo $?
0
```

`src/components/PanelStreamItem.tsx` and `src/components/PanelFocusLab.tsx` have no match for
that pattern; in the schema file the only match is the optional field:

```text
$ rg -n "page_image_url|wholePage" src/types/reader.ts src/components/PanelStreamItem.tsx src/components/PanelFocusLab.tsx
src/types/reader.ts:63:  page_image_url?: string;
$ echo $?
0
```

`findWholePageIndexes` (`src/utils/panelSplitter.ts:530`) is the cutter's helper. It is used by
the automatic page cutter and its tests (`src/native/cutPages.ts:46`, `server.ts:3930`,
`src/App.tsx:3554,3654`), not by a Whole page reader view:

```text
$ rg -n "findWholePageIndexes" src server.ts
server.ts:40:  findWholePageIndexes,
server.ts:3930:      const wholePages = findWholePageIndexes(rawPanels);
src/App.tsx:152:import { findWholePageIndexes, orderPanels } from './utils/panelSplitter';
src/App.tsx:3554:          if (findWholePageIndexes(source.panels).size === 0) {
src/App.tsx:3654:    if (autoCutRef.current.has(openChapterRef.current) || findWholePageIndexes(chapterData.panels).size === 0) return;
src/utils/panelSplitter.test.ts:10:  findWholePageIndexes,
src/utils/panelSplitter.test.ts:190:  assert.deepEqual([...findWholePageIndexes(mixed)], [0]);
src/utils/panelSplitter.ts:530:export function findWholePageIndexes(panels: Array<{ page_number?: unknown; is_panel_cut?: unknown }>): Set<number> {
src/utils/panelSplitter.ts:542:  if (findWholePageIndexes(panels).size > 0) return 'cut';
src/native/cutPages.ts:6:  findWholePageIndexes,
src/native/cutPages.ts:46:  const wholePages = findWholePageIndexes(chapter.panels);
```

There is also no long original comic in the repository: gallery comics have five panels and
`mobile/store/sample-comic.mjs` draws one five-panel sample. The measurement harness therefore
builds a 40-panel fixture from KanaPanel's own `drawPanels()` art under
`~/.cache/kanapanel-perf/` (never committed) and describes Panel Lab turns, not Whole page mode.

## The reader views and the two existing preload paths

`PanelStream` (`src/components/PanelStream.tsx`) scrolls `PanelStreamItem`s; images are eager for
panels 1-4 and lazy after that:

```tsx
// src/components/PanelStreamItem.tsx:169-173
<img
  src={resolveMediaUrl(effectiveImageSrc)}
  alt={(panel.alt && pictureText(panel.alt)) || t('Comic panel {panelNumber}', { panelNumber })}
  loading={panelNumber <= 4 ? 'eager' : 'lazy'}
```

`PanelFocusLab` shows one panel at a time with `activeIndex`, `moveTo`, `showScrollCard` and the
`panel-lab-counter` test id. Its baseline preload starts only the next two panels on each
`activeIndex` change, with `new Image()` and no cancellation:

```tsx
// src/components/PanelFocusLab.tsx:600-605 (baseline branch)
for (const panel of panels.slice(activeIndex + 1, activeIndex + 3)) {
  const img = new Image();
  img.referrerPolicy = 'no-referrer';
  img.src = resolveMediaUrl(panel.image_url);
}
```

The other preload path is the next chapter's first two images in `src/App.tsx:332-343`. It keeps
a `prefetchedImageUrls` set and never removes or cancels an image:

```tsx
// src/App.tsx:332-343
function prefetchChapterImages(chapter: ChapterData, limit = 2): void {
  if (typeof window === 'undefined') return;
  const panels = chapter.panels || [];
  for (let i = 0; i < Math.min(limit, panels.length); i += 1) {
    const url = panels[i]?.image_url;
    if (!url || prefetchedImageUrls.has(url)) continue;
    prefetchedImageUrls.add(url);
    const img = new Image();
    img.decoding = 'async';
    img.src = resolveMediaUrl(url);
  }
}
```

`rg -n "prefetchChapterImages" src/App.tsx` gives:

```text
$ rg -n "prefetchChapterImages" src/App.tsx
332:function prefetchChapterImages(chapter: ChapterData, limit = 2): void {
2480:          prefetchChapterImages(existingSync, 2);
2485:              prefetchChapterImages(idbHit, 2);
2491:                  if (!cancelled) prefetchChapterImages(prefetched, 2);
```

## Measurement plan and what must be re-run once #48 lands

The harness is `scripts/perf/page-turns.mjs` (desktop) with `page-turn-browser.mjs` (in-page
timing) and `page-turns-android.mjs` (device mode). It measures, on every Next/Previous turn and
on a 12-click 40 ms burst:

- **turn latency**: time in the page from the button click to the active image being complete
  and shown, with no `Loading panel` text;
- **blank frames**: animation frames in which the `Loading panel` placeholder was visible;
- **memory**: `performance.memory` / CDP JS heap on desktop and `dumpsys meminfo` PSS on Android.

The desktop run builds the production client (`VITE_FIREBASE_EMULATORS=true npm run build`) and
serves that `dist` from a loopback static/proxy server in front of a development-mode API server
on an ephemeral port, with throwaway Firebase Auth/Firestore emulators and a fresh test reader.
That split is only so the emulator's unsigned test sign-in is accepted (the server accepts it only
when `NODE_ENV !== 'production'`); the reader code measured is the production build. Service
workers are blocked. The negative control adds a 300 ms image-route delay and disables the HTTP
cache, to prove blank-frame counting is not vacuous.

Re-run these measurements once #48 lands and real long-comic pages are available:

- Whole page mode with an original long comic (real page image sizes, not 1000x1100 sample art);
- the preload-depth and cancellation comparison on a memory-limited device, sampling PSS and
  decoded-bitmap memory, not only desktop JS heap;
- rapid navigation and backtracking from a fresh cache (the desktop burst after a full forward
  pass reused images already in browser memory);
- Android with `/dev/kvm` available. This host session has no `/dev/kvm` (see
  `docs/research/page-turns-android.md`), so the Android half is unmeasured.
