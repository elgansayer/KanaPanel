# Reader UX verification

KanaPanel [PR 233](https://github.com/elgansayer/KanaPanel/pull/233) and Shima Sanpo [PR 108](https://github.com/elgansayer/shima-sanpo/pull/108) have independent builds, storage, accounts and rollout. KanaPanel was compared with its original base `8fc68750` and incorporated current `main` at `2687bf3` before this pass.

## Coverage by stage

| Stage and observable task | KanaPanel browser | KanaPanel Android |
| --- | --- | --- |
| 1. Find and use all saved-item filters at large text | `LanguageIslandView` no longer compresses Thai labels into broken words. Context fields wrap without detached separators. Localized checks and captures cover 320×720, 667×360 and 1280×860 at 200%. | The same React controls run in Capacitor. The installed suite covers portrait, rotation, 200% text and localized guest screens. Store captures cover phone and both tablet sizes. |
| 2. Move through an overlay and return to its opener | `Sheet` and `AccessibilityControls` use named actions and contain focus. The localized suite checks Tab, Shift+Tab, Escape, a synthetic composing Escape and focus return. The showcase measures text, focus and boundary contrast and tests RTL tabs and forced colours. | The installed suite uses native Back. Dialog focus and localized labels are exercised with Playwright, which measures actual DOM behavior but does not substitute for TalkBack or hardware-keyboard review. |
| 3. Change script and font weight without losing the panel | `AccessibilityControls` preserves the existing regular default, 400 or 700 weight and language-scoped form choices. The preview uses real chapter text when available and synthetic script examples otherwise. `sanitizeSettings` covers older and invalid values. | Bold preview, unchanged panel and restoration after an offline cold restart are tested. Font size remains a reader preference distinct from system scaling and translation size. |
| 4. Export the requested saved study material | `LanguageIslandView` exports a complete account snapshot. The old behavior returned 15 of 30 requested Japanese rows when Words was selected. The new test confirms 30 Japanese rows across both kinds, all 32 rows in CSV, a scoped Anki export, no partial offline download and safe retry. | Guest export remains local. The wrapper hands the same serialized content to the system share sheet. A library with multiple languages needs a language selection for a single shared pack. Native share handoff has no automated device evidence here. |
| 5. Reveal, hide and reopen the right saved example | The Quiz keeps one disclosure mounted, retains keyboard focus and hides the answer from the accessibility tree until expanded. When no visible Island page matches, the reader can still load older saved lines. Transcript search, visibility, save and return-to-panel focus are tested against bundled comics. | The device test saves a word and reopens the same comic with the word and panel intact offline. Physical speech output, manual pronunciation assessment and exact inspected-word zoom restoration remain unverified. |
| 6. Start reading and return from a tool | The public entry, signed-in gate, gallery guide, reader, chapter drawer, transcript, account and settings are exercised with real navigation. The guest capture follows Add comic, choose the comic, add it and open its first bubble. | A fresh install imports an approved demo, reads by touch, closes one overlay at a time and restores the same panel. A damaged file is rejected. First-use instructions remain specific to the reader. |
| 7. Read offline status without losing the settings controls | `App` keeps a single live status for notices. The passive offline banner yields when a modal is open. Actionable banners remain reachable. Options includes one device-local Reduce motion switch. It starts off, stays separate from cloud and reader presets, and always honours the operating system’s reduction setting. Panel Lab and home scrolling use the same effective preference. Export remains cancellable while data is pending and shows an error in the same sheet. | The installed suite checks that the offline status persists while its passive banner leaves the 200%-text options visible. The app does not use animation to communicate save or export outcomes. |
| 8. Open a readable page and recover from unavailable data | The signed-in runner can record time from comic selection to visible text and art. The isolated 32-row Chrome and Firestore sample recorded 123 and 164 ms for the two complete pack downloads. Offline production navigation and cloud export failure and recovery are tested separately. | An offline cold restart restores position and the existing reading preference after the reader backgrounds the app. Tests cover malformed import and reconnect. This work does not measure Android audio latency or add production tracking. |
| 9. Build and retest the independently installable product | Factory, production site, showcase and signed-in tests use the commands below. The PR records final revisions, device evidence and remaining gates. | Capacitor mobile sync, Gradle debug build, installed Android 15 and 17, and store captures use the same owned worktree. No store publication or release is part of this work. |

## Repeatable visual inventory

- Public landing, built-in demo and offline entry use `npm run test:site`. The browser app routes are `/app`, `/app/comics`, `/app/island`, `/app/guide` and the role-gated `/admin`.
- `npm run test:signed-in -- menus` walks sign-in, empty and populated libraries, gallery guide, import and add-link, comic details, chapter and bookmark drawers, pages, Panel Lab and its menu, transcript, selected word, study details, dialogue edits, saved words, Quiz and export. It also opens options for text, word styles, colours, voice, translation and panels, plus account and problem-report sheets.
- Set `KANAPANEL_MENU_CAPTURES` to an absolute task-owned path for screenshots of the local fake account. The 390px baseline produced 97 checkpoints in Thai, Arabic and Bengali at 200%. After edits, the additional Island captures show layout at 320 CSS px, short landscape and desktop. Thai filters and the RTL desktop Island were visually inspected. The rest were captured and checked by automation.
- Run `node dev/components/test.mjs` with optional absolute `KANAPANEL_SHOWCASE_CAPTURES`. The showcase checks 320 CSS px at 200%, four themes, Arabic direction, Thai and nine script fixtures. It also captures standard-size desktop and forced-colour examples. Measured foreground contrast on the sampled pairs was 13.05–21.00, the ordinary control boundary 6.79–12.37, and focus against the surrounding surface 5.44–19.54. These values describe the sampled controls rather than a full-screen contrast audit.
- Gated paths include admin tools (`npm run test:signed-in -- admin`), account recovery and paid import substitutes (`library`, `import-consent`), and platform-only pickers, permissions, external publisher links and OS share surfaces. Paid interactions use local fakes. Store captures use the repository’s demo comic and stay out of the PR.
- Manual TalkBack, VoiceOver, physical-device IME and language review remain open. Automated checks for script attributes and text shape are useful evidence, with spoken output and linguistic evaluation evaluated separately.

## Island evidence and scope

Reproduce original synthetic examples without a sibling repository:

```sh
npx tsx scripts/make-island-interop-examples.ts "$capture_dir"
(cd "$capture_dir" && sha256sum -c "$repo_dir/scripts/island-interop.sha256")
```

The inputs in `scripts/make-island-interop-examples.ts` are original synthetic study data available under CC0-1.0. Generator revision `b3cebbc5` uses the production v1 exporter at `src/utils/islandPack.ts`. A unit test fails if the generator drifts from the manifest. It includes the Japanese original, replay and amended exports, a Thai export, a distinct Anki file and the test-only Thai v2 probe. Japanese item identity is stable across timestamp-only replay and a translated wording edit. Source context contains Japanese and Thai mixed-script identifiers. The v2 probe preserves the Thai writing and its authored Latin form. It supplies no audio, spans or invented origin.

In the Island export dialog the scope is independent of the visible page and kind filter. CSV labels and includes all languages. Anki and Island Pack show the selected language or the all-language scope. Account export reads one authenticated server snapshot and fails without downloading an incomplete local cache. A cancelled sheet or account switch discards any pending result. Guest export remains local. See the companion PR for independently exercised Shima Japanese v1, Thai rejection and Thai v2 import evidence. KanaPanel’s production writer stays v1 unless a later reviewed change explicitly adds v2.

## Commands and timing limits

```sh
./.factory/verify.sh
npm run test:site
node dev/components/test.mjs
npm run test:signed-in -- menus island-export
npm run sync:mobile
(cd android && ./gradlew assembleDebug)
npm run test:android
npm run store:pictures
npm run store:video
```

`KANAPANEL_READER_TIMING=only npm run test:signed-in -- menus` records click to visible text and panel art in Chrome at 390×844, with the service worker off, using bundled comics and a local fake reader. It separates the first gallery opening, the same account on a fresh browser, and reopening in the same browser. Five first openings through the gallery guide took 299–856 ms before and 532–870 ms after this pass. The same-browser Korean reopen was 279 ms before and 559 ms after. Other local builds and device tests were running, so those samples do not establish a regression or a speed improvement. The direct check is that visible text and art loaded, and that the saved panel returned after restart. An isolated emulator-port remap can run the same scripts when the standard loopback ports are occupied by another task.
