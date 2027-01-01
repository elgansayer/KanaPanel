# Chapter-end navigation: what was observed

This note records a read-only audit of chapter-end navigation in KanaPanel on 2027-01-01. It
adds no reader behaviour; no file under `src/` is changed. Everything below comes from the code
in this checkout or from the signed-in browser observation printed below.

## What exists in this checkout

- **Chapter order and adjacent chapters.** `allChapterSummaries` merges chapter lists and sorts
  them with `compareChapters()` (`src/App.tsx:2138`, `src/utils/ordering.ts:49`,
  `src/utils/ordering.ts:173`, `src/utils/ordering.ts:212`). `getAdjacentChapters()` takes the
  previous and next array entries around `currentChapterId` (`src/utils/readerState.ts:494`), so
  chapter order does not depend on reading direction or menu direction. The footer label comes
  from `formatChapterOrderLabel()` (`src/utils/ordering.ts:32`).
- **Stream footer navigation.** The footer `<nav aria-label={t('Chapter navigation')}>` exists
  only in stream mode (`src/App.tsx:5414`). Its Previous button is disabled when there is no
  previous chapter (`src/App.tsx:5418`) and calls `handleSelectChapter(prevChapter.chapter_id)`
  (`src/App.tsx:5419`). Its Next button is `disabled={!nextChapter}` (`src/App.tsx:5437`), shows
  `Next: {nextChapter}` or `Last chapter` (`src/App.tsx:5454`–`src/App.tsx:5456`), and switches
  with `handleSelectChapter(nextChapter.chapter_id, currentChapterId)` when a next chapter exists
  (`src/App.tsx:5439`–`src/App.tsx:5441`). The `else if (currentChapterId) handleMarkChapterRead`
  branch inside that `onClick` (`src/App.tsx:5442`–`src/App.tsx:5443`) is unreachable because the
  button is disabled whenever `nextChapter` is absent. The third footer button, `My comics`,
  calls `setActiveView('gallery')` (`src/App.tsx:5464`–`src/App.tsx:5468`), going to the gallery,
  not to the open series' chapter list. The open series' chapter list is the `ChapterDrawer`
  (`src/App.tsx:5557`), opened by `open-chapters-btn` (`src/components/ChapterBar.tsx:109`); its
  chapter rows call `onSelectChapter(ch.chapter_id)` (`src/components/ChapterDrawer.tsx:480`) and
  its read toggle is `toggle-chapter-read-btn` in the More sheet
  (`src/components/ChapterBar.tsx:203`).
- **Selecting a chapter does not move focus.** `handleSelectChapter` clears speech and pending
  restore refs, switches to the reader, sets `currentChapterId`, calls
  `window.scrollTo({ top: 0, behavior: 'auto' })` (`src/App.tsx:3007`–`src/App.tsx:3016`), and
  when `markPreviousId` is passed marks that previous chapter read (`src/App.tsx:3019`–
  `src/App.tsx:3034`). It contains no focus call.
- **Panel Lab chapter actions.** The Panel Lab menu item `Next chapter` is
  `panel-lab-next-chapter`, disabled when `!hasNextChapter` (`src/components/PanelFocusLab.tsx:973`);
  the stream of panels uses `stepForward()` (`src/components/PanelFocusLab.tsx:653`), which opens
  the next bubble, else moves to the next panel, else calls `onNextChapter()` when
  `hasNextChapter`. The bottom dock's Next button (`panel-lab-next-btn`) is disabled when at the
  last panel and there is no next chapter (`src/components/PanelFocusLab.tsx:1392`–`src/components/PanelFocusLab.tsx:1394`).
  Space is handled only when the event target is not a `BUTTON` or `A`, and is ignored while a
  menu or dialog is open or with Alt/Ctrl/Cmd (`src/components/PanelFocusLab.tsx:668`–
  `src/components/PanelFocusLab.tsx:690`). `App.tsx` passes `hasNextChapter={Boolean(nextChapter)}`
  and an `onNextChapter` that switches with `handleSelectChapter` or else calls
  `handleMarkChapterRead` (`src/App.tsx:5310`–`src/App.tsx:5320`); the else branch is also
  unreachable from the menu item or dock button because both are disabled without a next chapter.
  Panel Lab's own chapter menu (`panel-lab-chapters`) and back-to-stream item
  (`panel-lab-stream`) are at `src/components/PanelFocusLab.tsx:974`–`src/components/PanelFocusLab.tsx:975`;
  `onOpenStream` clears full screen and switches to stream (`src/App.tsx:5293`–`src/App.tsx:5298`).
- **Right-to-left and direction.** Footer chevrons use Tailwind `rtl:rotate-180`
  (`src/App.tsx:5427`, `src/App.tsx:5458`), which follows the document/menu direction set by
  `showMenusIn()` (`src/i18n/menus.ts:11`–`src/i18n/menus.ts:26`). Panel Lab's panel keys use
  `settings.panelSwipeNext` (`src/utils/readerState.ts:57`, default `'left'`): `leftStep` is
  `+1` unless it is `'right'` (`src/components/PanelFocusLab.tsx:597`), and ArrowRight/ArrowLeft
  use `leftStep` directly (`src/components/PanelFocusLab.tsx:679`–`src/components/PanelFocusLab.tsx:684`).
  `nextFirst` uses `textDirection(menuLanguage())` only to lay out the dock buttons
  (`src/components/PanelFocusLab.tsx:599`, `src/components/PanelFocusLab.tsx:1373`,
  `src/components/PanelFocusLab.tsx:1397`; `textDirection` at `src/utils/languages.ts:180`).
  `ReadingDirection` and `chapterDirection` exist in `src/utils/pageReading.ts:10` and
  `src/utils/pageReading.ts:194`, but chapter adjacency uses `getAdjacentChapters()` above, not
  that direction.
- **Missing next chapter and read state.** `handleMarkChapterRead()` exists at
  `src/App.tsx:2805` and sets `readChapters` through `markChapterRead`; it is only reached from
  the unreachable `onClick` else branches described above, while the More sheet's explicit
  `Mark as read` / `Already read` toggle is `toggle-chapter-read-btn`
  (`src/components/ChapterBar.tsx:203`).
- **Offline and cache.** The idle effect prefetches the next chapter JSON into memory and
  IndexedDB and warms its first two panel images (`src/App.tsx:2430`–`src/App.tsx:2517`,
  `getAdjacentChapters` at `src/App.tsx:2475`, `fetchChapterAndCache` at `src/App.tsx:2488`).
  Chapter loading checks memory/IndexedDB `getCachedChapter()` (`src/utils/clientCache.ts:373`)
  before the coalesced network fetch `fetchChapterAndCache()` (`src/App.tsx:2195`–
  `src/App.tsx:2213`); a failed fetch sets `error`, shown as `Could not load chapter data` with
  the error text and `Retry` (`src/App.tsx:5198`–`src/App.tsx:5235`, heading at
  `src/App.tsx:5209`). Offline status comes from `useOnlineStatus()` (`src/hooks/useOnlineStatus.ts:3`)
  and sets the notice `Offline. Saved comics still work.` (`src/App.tsx:638`,
  `src/App.tsx:1851`–`src/App.tsx:1855`). `ProgressQueue` is account progress sync, not a reading
  queue (`src/utils/progressQueue.ts:10`). There is no local read-next queue in this checkout.

## What was run

- Command: `npm run test:signed-in chapterEnd` (exit 0 on 2027-01-01, at port 3067).
- Browser: Google Chrome 159.0.8154.112, driven by `playwright-core` at a 1280x800 viewport,
  `locale: 'en-GB'` for English and `locale: 'ar'` for Arabic, with `serviceWorkers: 'block'`.
- Node v24.15.0; OpenJDK 25.0.5.1 (the local Firebase Auth and Firestore emulators); a pretend
  Gemini URL on `127.0.0.1:9`. Nothing left the machine.
- Fixture: `data/processed/test-comic` with two chapters (`chapter_0001`, `chapter_0002`), each
  with two panels already marked `is_panel_cut: true` and no dialogues. The script copies
  KanaPanel's own `public/gallery/free-lost-hat-ja/panel_1.webp` … `panel_4.webp` into the
  fixture; it does not generate synthetic art. The single-chapter case opens
  `public/gallery/free-lost-hat-ja`, whose `manifest.json` has 1 chapter.
- Negative control for offline: the uncached context blocked requests for
  `chapter_0002` while online, waited for the idle prefetch to attempt and fail, then called
  `context.setOffline(true)` before clicking Next. The warmed context let the prefetch complete
  (its responses and warmed resource names are printed below), then called `context.setOffline(true)`
  before clicking Next.

## Observed results

These are the exact `ok - ` lines printed by `npm run test:signed-in chapterEnd`:

```text
ok - 2a stream footer Next focus {"footerChapter1":[{"text":"Previous chapter","disabled":true,"ariaLabel":null},{"text":"Next: Extra #2","disabled":false,"ariaLabel":null},{"text":"My comics","disabled":false,"ariaLabel":null}],"currentTitle":"Chapter 2","afterAction":{"tag":"BODY","testid":null,"ariaLabel":null,"text":"","disabled":null,"visible":true,"inMain":false},"afterTab":{"tag":"BUTTON","testid":null,"ariaLabel":null,"text":"My comics","disabled":false,"visible":true,"inMain":true}}
ok - 2a Panel Lab panel-lab-next-chapter focus {"menuNextChapter1":{"disabled":false,"text":"Next chapter"},"currentTitle":"Chapter 2","afterAction":{"tag":"BUTTON","testid":"panel-lab-menu-btn","ariaLabel":"Reader menu","text":"","disabled":false,"visible":true,"inMain":true},"afterTab":{"tag":"BUTTON","testid":"panel-lab-prev-btn","ariaLabel":"Previous chapter","text":"","disabled":false,"visible":true,"inMain":true}}
ok - 2a Panel Lab Space at last panel {"lastPanelCounter":"2/2","beforeSpace":{"tag":"BODY","testid":null,"ariaLabel":null,"text":"","disabled":null,"visible":true,"inMain":false},"afterSpace":{"tag":"BODY","testid":null,"ariaLabel":null,"text":"","disabled":null,"visible":true,"inMain":false},"afterSpaceTab":{"tag":"BUTTON","testid":"panel-lab-menu-btn","ariaLabel":"Reader menu","text":"","disabled":false,"visible":true,"inMain":true},"currentTitle":"Chapter 2"}
ok - 2c missing next chapter stream footer {"currentTitle":"Chapter 2","footerButtons":[{"text":"Previous: Extra #1","disabled":false,"ariaLabel":null},{"text":"Last chapter","disabled":true,"ariaLabel":null},{"text":"My comics","disabled":false,"ariaLabel":null}]}
ok - 2c missing next chapter Panel Lab and Space {"menuNextChapter2":{"disabled":true,"text":"Next chapter"},"lastCounter2":"2/2","dockNext":{"disabled":true,"text":"Next","ariaLabel":"Next chapter"},"activeBeforeSpace2":{"tag":"BODY","testid":null,"ariaLabel":null,"text":"","disabled":null,"visible":true,"inMain":false},"titleAfterSpace":"Chapter 2","counterAfterSpace":"2/2","readUiBeforeSpace":{"text":"Mark as read","ariaPressed":"false"},"readUiAfterSpace":{"text":"Mark as read","ariaPressed":"false"},"readChaptersBeforeSpace":["chapter_0001"],"readChaptersAfterSpace":["chapter_0001"]}
ok - 2b en-GB {"htmlLang":"en","documentDir":"","previousChevronTransform":"none","previousChevronRotate":"none","nextChevronTransform":"none","nextChevronRotate":"none","panelLabCounterStart":"1/2","panelLabCounterAfterArrowRight":"2/2","panelLabCounterAfterArrowLeft":"1/2","panelLabArrowKeyThatAdvances":"ArrowRight"}
ok - 2b ar {"htmlLang":"ar","documentDir":"rtl","previousChevronTransform":"none","previousChevronRotate":"180deg","nextChevronTransform":"none","nextChevronRotate":"180deg","panelLabCounterStart":"1/2","panelLabCounterAfterArrowRight":"2/2","panelLabCounterAfterArrowLeft":"1/2","panelLabArrowKeyThatAdvances":"ArrowRight"}
ok - 2d offline uncached next chapter {"prefetchRequestsBlocked":["http://127.0.0.1:3067/data/processed/test-comic/chapter_0002/data.json","http://127.0.0.1:3067/data/processed/test-comic/chapter_0002/data.json","http://127.0.0.1:3067/data/processed/test-comic/chapter_0002/data.json","http://127.0.0.1:3067/data/processed/test-comic/chapter_0002/data.json"],"url":"http://127.0.0.1:3067/app","chapterTitle":"Chapter 1","alerts":["Could not load chapter dataFailed to fetchRetry"],"notice":"Offline. Saved comics still work.","panelIdsShown":[]}
ok - 2d offline warmed next chapter {"prefetchResponses":[{"url":"http://127.0.0.1:3067/data/processed/test-comic/chapter_0002/data.json","status":200},{"url":"http://127.0.0.1:3067/data/processed/test-comic/chapter_0002/page_001.webp","status":200},{"url":"http://127.0.0.1:3067/data/processed/test-comic/chapter_0002/page_002.webp","status":200}],"warmedResourceNames":["http://127.0.0.1:3067/data/processed/test-comic/chapter_0002/data.json","http://127.0.0.1:3067/data/processed/test-comic/chapter_0002/page_001.webp","http://127.0.0.1:3067/data/processed/test-comic/chapter_0002/page_002.webp"],"url":"http://127.0.0.1:3067/app","chapterTitle":"Chapter 2","alerts":[],"notice":"Offline. Saved comics still work.","panelIdsShown":["chapter_0002_p1","chapter_0002_p2"],"chapter2Images":[{"src":"/data/processed/test-comic/chapter_0002/page_001.webp","complete":true,"naturalWidth":1000},{"src":"/data/processed/test-comic/chapter_0002/page_002.webp","complete":true,"naturalWidth":1000}]}
ok - 2d gallery single-chapter comic {"manifestChapters":1,"currentTitle":"ぼうし は どこ？","footerButtons":[{"text":"Previous chapter","disabled":true,"ariaLabel":null},{"text":"Last chapter","disabled":true,"ariaLabel":null},{"text":"My comics","disabled":false,"ariaLabel":null}]}
```

Reading those raw lines:

- **Focus (2a).** After the stream footer Next click, `document.activeElement` is `BODY`;
  one Tab reaches only the footer's `My comics` button, not a control of the new chapter.
  After the Panel Lab menu `panel-lab-next-chapter` click, the active element is
  `panel-lab-menu-btn` (`Reader menu`), and one Tab goes to `panel-lab-prev-btn`. After Space at
  the last panel of chapter 1, the active element is `BODY` before and after the switch, and one
  Tab goes to `panel-lab-menu-btn`. The selected chapter is `Chapter 2` in all three cases.
- **Right-to-left (2b).** In the English menu context (`htmlLang: "en"`) `documentDir` is the
  empty attribute value and both chevrons have `transform: "none"` and `rotate: "none"`. In the
  Arabic context (`htmlLang: "ar"`) `documentDir` is `"rtl"`, both chevrons still report
  `transform: "none"`, and both report `rotate: "180deg"` (Tailwind's `rtl:rotate-180` produces
  the individual `rotate` property in this build). In both contexts Panel Lab starts at `1/2`,
  `ArrowRight` advances to `2/2`, `ArrowLeft` returns to `1/2`, and the key that advances is
  `ArrowRight`. The code shows this is `settings.panelSwipeNext` (`left`), not the menu
  direction, while the footer chevrons follow the document direction.
- **Missing next chapter (2c).** On `chapter_0002`, the stream footer Next button is disabled
  with text `Last chapter`; Previous is enabled with `Previous: Extra #1`; `My comics` stays
  enabled. Panel Lab's menu `panel-lab-next-chapter` is disabled (`Next chapter`), the dock Next
  is disabled (`Next`, aria-label `Next chapter`), and Space at the last panel leaves the title
  `Chapter 2` and counter `2/2`. The More sheet's read control is still `Mark as read` with
  `aria-pressed: "false"` before and after Space, and the stored read list remains
  `["chapter_0001"]` before and after: the chapter is not marked read. This matches the code:
  both `handleMarkChapterRead` calls sit in branches that the disabled controls cannot reach.
- **Offline (2d).** In the uncached context the URLs `chapter_0002` were blocked while online,
  then `context.setOffline(true)` was set before pressing Next. Pressing Next shows the alert
  `Could not load chapter data` + `Failed to fetch` + `Retry`, the `Offline. Saved comics still
  work.` notice, `chapterTitle: "Chapter 1"`, URL `/app`, and no panel articles
  (`panelIdsShown: []`): the previous chapter's panels are not shown. In the warmed context the
  prefetch responses for the next chapter JSON and its two images were 200; after going offline
  and pressing Next, `chapterTitle` is `Chapter 2`, there is no alert, both panels
  `chapter_0002_p1` and `chapter_0002_p2` are shown, and both images are `complete: true` with
  `naturalWidth: 1000`. The two cases differ, so the negative control passed. The gallery comic
  has `manifestChapters: 1`, disabled `Previous chapter` and disabled `Last chapter`, and its
  only other footer button is `My comics`.

## Limitations

- One fixture (`test-comic`, two chapters, two already-cut panels per chapter, no dialogues) at
  one desktop viewport (1280x800) on one machine; no real publisher series, no multi-volume
  series, no touch/swipe, no 200% text, and no screen-reader run. The focus evidence is only
  `document.activeElement` and a single Tab press; it does not test NVDA, JAWS, VoiceOver or
  TalkBack.
- No #73 volume grouping is present in this checkout beyond the `volume` fields handled in
  `src/utils/mokuro.ts` (`src/utils/mokuro.ts:27`, `src/utils/mokuro.ts:64`,
  `src/utils/mokuro.ts:85`, `src/utils/mokuro.ts:318`, `src/utils/mokuro.ts:412`,
  `src/utils/mokuro.ts:464`). This note does not evaluate a volume-grouped chapter list.
- Only Chrome 159.0.8154.112 on Linux; Firefox, Safari, iOS and Android were not run.
- Offline was simulated with Playwright's `context.setOffline(true)` and service workers blocked.
  The uncached case blocked `chapter_0002` requests to keep that chapter cold; a real device with
  a partially warmed HTTP cache or a service worker may behave differently. The uncached raw
  line shows `chapterTitle: "Chapter 1"` with no panels and the error alert; the note does not
  claim that this is a deliberate restore behavior.
- The Arabic case used the bundled `public/menus/ar.json`; no other language's chevrons or
  Panel Lab direction were observed. `documentDir` in the English context is an empty attribute
  value, and the chevrons' computed `transform` is `none` in both contexts while Arabic reports
  `rotate: "180deg"`.

## Recommendation

**Default behavior: keep chapter-end advancement explicit, not automatic.** The stream footer
already offers an explicit `Next: …` button, while at the end it becomes a disabled `Last
chapter` button; Panel Lab's menu item and dock Next are likewise disabled at the end, and Space
at the last panel does nothing. Making automatic continuation the default would move the reader
without bringing keyboard focus to the new chapter: observed focus after stream Next is `BODY`
and one Tab reaches only `My comics`; after Panel Lab's menu Next focus is the menu button, and
after Space it is `BODY` with one Tab at `panel-lab-menu-btn`. When the next chapter is missing
or unavailable, the explicit controls also prevent surprise: in the observed offline uncached
case Next fails with `Could not load chapter data` and hides the previous chapter's panels, and
in the missing-next case it stays on `Chapter 2` without marking it read.

**Return-to-series should be its own action.** The only footer button besides Previous/Next is
`My comics`, which opens the gallery (`setActiveView('gallery')`), not the open series' chapter
list; that list lives in `ChapterDrawer` behind `open-chapters-btn`. At the end of chapter 2 and
at the end of the single-chapter gallery comic both footer rows show only disabled Previous/Next
plus `My comics`. A clear return-to-series action (opening the series' chapter list, or
returning to the series view) belongs beside the chapter-end controls; it should be available
without relying on `My comics`.

**Do not rely on the disabled Next button to mark the last chapter read.** The code's
`handleMarkChapterRead` branches are inside disabled buttons, and the observation on
`chapter_0002` stayed at `Mark as read` / `aria-pressed: "false"` and
`readChapters: ["chapter_0001"]` before and after Space. If finishing a series should mark the
last chapter read, it needs a reachable explicit control (the existing More-sheet toggle) or a
distinct finish action with visible feedback, not a hidden branch.

**For offline, the existing next-chapter prefetch helps only when it completed.** The warmed
context opened `Chapter 2` from cache with both images loaded, while the uncached context showed
`Could not load chapter data` + `Failed to fetch` + `Retry` and `panelIdsShown: []`. Making the
next chapter available offline therefore means completing the chapter JSON and image cache
beforehand, or telling the reader on the Next control that the next chapter is unavailable
offline; hiding the previous chapter's panels on a failed Next (`panelIdsShown: []`) is a
separate UX defect to fix in implementation.

**RTL should follow one explicit rule.** The footer chevrons rotate through `rtl:rotate-180` in
Arabic (`documentDir: "rtl"`, `rotate: "180deg"`), while Panel Lab advances panels with
`ArrowRight` in both English and Arabic because it follows `settings.panelSwipeNext` (`'left'`),
not the menu direction. Chapter order itself comes from `compareChapters` independently of
direction. Any new chapter-end control should state which of these it follows rather than
assuming an RTL menu reverses chapter order or arrow keys.

**A local read-next queue is not justified by this evidence yet.** There is no read-next queue
today; `ProgressQueue` only syncs account progress. The observation shows value in caching the
next chapter's data and images (the warmed offline case works and the cold case fails), but not
in a separate queue UI: the immediate `getAdjacentChapters` neighbor already supplies the next
chapter, and the missing-next case is handled by disabled controls. If a feature is wanted,
prefer extending the existing next-chapter prefetch into an explicit offline download/cache with
availability feedback; revisit a read-next queue only after volume grouping (#73) or a real
multi-chapter series is in scope, since this checkout has no volume grouping beyond the
`mokuro.ts` volume fields.
