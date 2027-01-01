# Implementation prompt for migrating KanaPanel to Compose Multiplatform

Use this document as the task brief for a future implementation session. Run each phase against the checked-out revisions and keep an evidence-backed migration ledger. Use the current React design system as the visual and interaction reference. Follow the owners' authorization and repository procedures for releases, client retirement and sibling-repo changes.

## Mission

Migrate KanaPanel's reader and study app toward Compose Multiplatform on Android, iOS and web, while keeping every supported user journey available during the transition. Treat KanaPanel and Shima Sanpo, whose repository is named Renshuu-Islands, as companion projects. Share as much tested code, design and tooling as their product requirements and platform behavior permit.

Start by extracting portable contracts and proving one low-risk feature on all three platforms. Preserve KanaPanel's high-contrast reading, accessible comic navigation and support for multiple writing systems. Preserve Shima Sanpo's listening practice, course data and screen-off playback. Both products keep their names, application IDs, user data and release schedules. An inaccessible or unreliable target can continue using its established UI while the other targets ship tested slices. Keep the public and legal pages in accessible HTML.

Complete a phase through its stated checks and a reviewable pull request. Record gaps against the phase exit criteria and continue independent work when a device, signing identity or platform capability blocks a particular target.

## Working copies and baseline

1. Locate both repositories from the workspace or their Git remotes. Make the sibling path configurable. Build and CI must work from a clean clone without a sibling checkout.
2. Apply both repositories' current `AGENTS.md`, release instructions and review gates. Use separate linked worktrees for repos you edit. Verify that a worktree points at the expected common Git directory and branch. Read the sibling in place for audit work.
3. Record each baseline commit, dependency/toolchain versions, application IDs, signing/update requirements and existing supported OS and browser versions. Distinguish documented support, build evidence and on-device evidence.
4. Capture baseline reference screenshots, accessibility trees, fixture results and performance measurements. Use KanaPanel-owned sample comics and project-authorized Shima Sanpo fixtures. Use emulator accounts and stub providers.
5. Write a screen and feature ledger before choosing the first migration slice. For each entry record the current implementation, affected editions, behavior, known gaps, owner, primary test and fallback. Record whether it is already shared, a proposed shared module, or a platform adapter.
6. Verify the technical choices with the official guides at execution time. Pin a compatible Kotlin, Compose, Gradle, Android Gradle Plugin, JDK and Xcode combination. Evaluate library support separately for common code, Android, Kotlin/Native iOS and the selected browser target.
7. Preserve the existing build and tests in CI. Publish and review each migration branch through the owning repo's workflow. Put the exact tested revision and results in its PR. A PR can open while gates run.

Official references to recheck:

- [Kotlin target support](https://kotlinlang.org/docs/multiplatform/supported-platforms.html)
- [Compose compatibility and versioning](https://kotlinlang.org/docs/multiplatform/compose-compatibility-and-versioning.html)
- [Compose accessibility](https://kotlinlang.org/docs/multiplatform/compose-accessibility.html)
- [Compose accessibility on iOS](https://kotlinlang.org/docs/multiplatform/compose-ios-accessibility.html)
- [Kotlin/Wasm browser requirements](https://kotlinlang.org/docs/wasm-overview.html)
- [Android app signing and update identity](https://developer.android.com/studio/publish/app-signing)
- [App Store Review Guidelines](https://developer.apple.com/app-store/review/guidelines/)

## Start the audit here

Paths describe the baseline when this brief was written. Update the ledger if they move. Use the revision at the start of this task if you need to trace what was inspected. [KanaPanel baseline](https://github.com/elgansayer/KanaPanel/tree/270694e5479a759c7f05da47df365f2b2e7e979a) · [Shima Sanpo baseline](https://github.com/elgansayer/shima-sanpo/tree/b76a6112ae21f7929a5f4708b3b61d8abf542521)

| Area | KanaPanel | Shima Sanpo / Renshuu-Islands |
|---|---|---|
| App entry and navigation | `src/main.tsx`, `src/App.tsx`, `src/website/main.ts`, `src/native/main.ts`, `src/utils/appView.ts`, `src/utils/backButton.ts` | `android/app/` native Kotlin/Compose, `web/src/app.js` browser implementation |
| Design and behavior | `DESIGN.md`, `src/index.css`, `src/ui/`, `src/components/Sheet.tsx`, `src/components/AccessibilityControls.tsx`, `src/components/DisplayDrawer.tsx` | Root `DESIGN.md`, `android/docs/DESIGN-MEMORY.md`, and `ui/Components.kt` and `ui/theme/Theme.kt` under the Android app package |
| Reader and language | `src/types/reader.ts`, `src/utils/{readerState,readerEdits,pageReading,chapterShape,comicLine,letters,languages,ordering}.ts`, `src/components/{PanelStream,PanelLightbox,ChapterTranscript,ComicLine,DictionaryDetails,WordBoundaryEditor}.tsx` | `android/core/` JVM code, `android/contentgen/`, `data/`, `spec/courses/`, `android/PARITY.md` |
| Interchange | `src/utils/islandPack.ts`, `src/utils/fixtures/island-pack/`, `src/components/LanguageIslandView.tsx` | `spec/island-pack/` and its examples, `android/core/src/main/kotlin/com/elgansayer/shimasanpo/core/interop/IslandPack.kt`, browser implementations and tests |
| Data and auth | `src/services/firestoreService.ts`, `src/firebase.ts`, `src/native/{comicStore,profileComics,nativeAuth}.ts`, `src/utils/{profileStorage,clientCache,wordBoundaryStorage}.ts`, `firestore.rules`, `storage.rules` | `android/app/` files `data/StateRepository.kt`, `data/UserDatabase.kt`, `android/docs/IMPORT.md`, `server/README.md` |
| Platform capabilities | `capacitor.config.ts`, `android/`, `ios/`, `src/native/{deviceSpeech,phoneAi,cutPages,downloadComic}.ts`, `mobile/docs/BUILD.md` | `android/app/` files `playback/PlaybackService.kt` and `playback/ExoAudioSink.kt`, `android/gradle/libs.versions.toml`, `android/docs/BUILD.md` |
| Delivery and privacy | `site/`, `server.ts`, `vite.config.ts`, `deploy/README.md`, `docs/privacy/index.html`, `src/utils/legalPages.ts`, `mobile/docs/PLAY-CONSOLE-ANSWERS.md`, `.github/workflows/` | `docs/` public and privacy pages, `Makefile`, `.factory/verify.sh`, `SHA256SUMS`, `android/docs/{PLAY-STORE,KNOWN-GAPS,TEST-RESULTS}.md` |

KanaPanel's browser and Capacitor store editions use the same React app with different entry points and feature availability. Its server remains in Node and Express. Shima Sanpo's Android application uses Jetpack Compose Material 3 and Media3, and its reference web app uses DOM JavaScript and CSS. The inspected sibling revision has no tracked iOS application. Treat its Android core as JVM code until you prove that a subset compiles on every destination target. Inspect each feature's actual behavior and edition policy in code and tests when documents disagree.

| Edition | Baseline capability to reverify |
|---|---|
| KanaPanel public website | Localized HTML landing and legal pages, install and reader entry links, crawlable metadata |
| KanaPanel browser reader | Account access, own library and study, web checkout, eligible community gallery and guide screens, server-enforced admin |
| KanaPanel store build | Guest offline samples and device library, signed-in account use and eligible links, no card checkout or community gallery in the store bundle |
| Shima Sanpo native Android | Installed course, offline and background playback, personal islands, native import, separate app identity |
| Shima Sanpo browser | Reference listening app and independent web build, portable study packs and backups |

Check feature exclusion in compiled store artifacts as well as visibility in the UI. Test that entitlement, auth and admin boundaries hold if a store client calls an endpoint directly. Keep project-owned comics and author/publisher attribution in the test plan. Record the current statuses of optional cloud and payment services independently for each product.

## Shared code and design

Use the following as module boundaries. Existing builds can host the first prototype. Choose final Gradle names and placement in the architecture decision after validating both projects' tooling.

| Candidate | Reuse | Boundary and acceptance |
|---|---|---|
| Island-pack protocol, validation and Anki export | Both products and their supported targets | Pure Kotlin where practical, plus language-neutral schema and fixtures consumers can use without Kotlin. Preserve canonical source and versioning. |
| Language tags, text forms and span handling | Both, wherever semantics match | Preserve BCP 47 behavior, UTF-16 span conventions, original Unicode input and text direction. Make locale, clock and platform services explicit. |
| Design tokens | Both products' browser and Compose renderers | Use shared token names and schema, per-product value sets and generated Kotlin/CSS where useful. Preserve typography licenses and platform scaling units. |
| Compose primitives and interaction patterns | Both when the contract and platform behavior match | Start with labeled controls, settings rows, empty states and status messages. Test naming, roles, focus, touch, keyboard, large text, RTL and state announcements. |
| Test fixtures, tooling conventions and documented checks | Both | Keep fixture ownership clear. Share sanitised test data and verification recipes. Each repo's build and PR checks run independently. |
| Reader models and reducer | KanaPanel across targets | Keep screen state independent of storage, auth and image decoding. Preserve stable panel, chapter and dialogue keys. |
| Listening state and scheduling | Shima Sanpo across supported targets | Preserve interval timing, course and review behavior. Extract logic only when real fixtures prove portability. |
| Cloud services, storage, rendering and native integrations | Product-owned adapters with shared interfaces as warranted | Retain independent backend and release behavior. Preserve privacy, offline semantics, OS permissions and access control. |

- Use `commonMain` for deterministic domain code and Compose code that compiles against all intended targets. Put platform-only APIs, native OS capabilities and vendor SDKs behind narrowly scoped interfaces. Exercise adapter contracts on their respective platforms. Add `expect` and `actual` only when they simplify a genuine platform boundary.
- Keep repo-local adapters and dependencies until a second consumer demonstrates reuse. A Gradle composite build can prove local integration. For regular CI and independent releases, agree on a pinned, versioned module, package or fixture distribution. Verify ownership, license compatibility, distribution permissions and update cadence before moving code. Preserve attribution and notices.
- Establish one source for each shared contract. Choose a compatible-change policy, a breaking-change and deprecation process, fixture version pins and a cross-repo check. Keep each product runnable when a shared module release is delayed.
- Reuse Renshuu-Islands' design documentation model. Compare rendered role values from both products and map semantics such as background, foreground, focus ring, selected, error, minimum touch target and motion. Retain separate defaults for brand, theme and density. Resolve CSS `rem`, browser zoom, Compose `sp` and `dp` by meaning, with actual zoom and font-scale tests. Verify token generation for both formats and account for the motion export behavior of the chosen tooling.
- Align directory conventions, Gradle version catalogs, locale assets, test naming, screenshot fixture provenance, versioning and migration notes where they reduce maintenance. Add a small consumer example and a clear process for removing a shared component after both products migrate. Consider a shared repository only when versioned cross-repo reuse demonstrates a concrete need for it.

## Port screen behavior before appearance

For each slice, compare the React component and Compose implementation against the same state and event contract. Include loading, empty, offline, pending write, partial import, retry, error, disabled, permission denied, cancellation and recovery. Avoid changing copy, navigation landmarks or gestures as a side effect of porting. Preserve browser-visible DOM fallbacks when required by the target gate.

| Feature | Required parity evidence |
|---|---|
| First launch and library | Current edition-specific sign-in or guest flow, original offline samples, empty/library states, sorting, filtering, add/open/delete behavior, owned content visibility |
| Reading and navigation | Chapter order and resume point, panel stream and crop/zoom, panel and page order, display settings, one-handed reading, text selection, transcript, chapter list, modal stack, focus restore, browser and hardware Back |
| Language and study | Menu vs comic language, Thai and Arabic, bidirectional mixed text, per-line forms, dictionary lookup and word boundaries, navigation between supported scripts, missing translation recovery, bookmarks, progress, saved lines, island and Anki export |
| Audio and accessibility | TTS provider choice, cache reuse, failure and cancellation, dialogue and word highlighting where offered, screen-reader announcement order, preserved font and contrast preferences |
| Files, links and conversion | Every current import source and edition limit, local and cloud ownership, metadata and attribution, pending conversion recovery, cancellation, unsaved conversion, failure retaining previous panels, Panel Lab edit and retry |
| Account and administration | Session survival and expiry, Google sign-in, sign-out, offline/online sync, guest-data reconciliation, separate account ownership, deletion and reports, admin roles and content restrictions |
| Billing and policy | Same quota and credit effects across clients, verified checkout and retry behavior on eligible web surfaces, correct store feature exclusions, server-enforced privilege boundaries |
| Public site and install | HTML pages and localized routes, deep links, reload and history, offline and service-worker update behavior, cached-app fallback and version labels |

Test the device and browser result of each journey with real inputs and observed output. Screenshots support visual comparison. Interaction traces and accessibility trees establish behavior. Keep a checklist for any capability unavailable on a target, the reason, the approved product behavior and the validated path users can still take.

## Data and interchange

- Inventory every store and namespace. Record current schema, version, limits, IDs, owner, validation, lifetime, conflict rules and sample payloads. Include Capacitor app-private files, WebView storage, browser IndexedDB and Cache Storage, account collections, object paths, server caches, local work queues and user preferences. Determine where each data class actually lives. Retain original files until migration is verified.
- Build contract fixtures from synthetic plus repo-owned content. Cover missing legacy fields, unknown fields, oversized and invalid inputs, path traversal, partial or interrupted writes, old and new clients in parallel, offline recovery, quotas and profile switching. Keep the processed comic archive version convention in `src/utils/processedComic.ts` and exercise the readers in `src/native/comicImport.ts`. Audit CBZ, Mokuro, ZIP, image, PDF and link paths against the actual supported inputs by edition.
- Preserve app IDs, origin IDs and keys used in sync and reimport. Match conflict resolution, tombstones, ordering, retries and idempotency. No new client should make an existing document unreadable by a live old client. Keep React/Capacitor data writable while any rollback can still select it.
- Prove an upgrade with a populated previous build, then try migration interruption, retry, app restart, low storage, sign-out and account switch. Use staged writes, verify migrations before marking complete and check that the operation is idempotent. An app update keeps its sandbox identity only when configured and signed correctly. Browser storage remains origin-scoped. Demonstrate access to existing WebView data via a tested adapter or a deliberate export/import bridge before switching store defaults.
- Run island-pack v1 fixture round trips between both apps and compare Anki output against the checked-in golden bytes. Verify stable IDs, `origin` preservation, repeated imports, unknown fields and version rejection. Check the sibling's v2 text/forms/spans/audio and backup specifications against each current implementation. Keep unsupported versions handled explicitly. Enable any v2 behavior in its own reviewed slice with cross-product fixtures, including missing translations, emoji and UTF-16 offsets.
- Keep storage rules and API enforcement as the authority for permissions, credits and account deletion. Verify API cookies or tokens, refresh, sign-out, CORS, origin and redirects with real emulators and negative tests. A common auth interface can preserve the distinction between browser and native sessions. Keep service credentials and signing assets outside source, builds, fixtures and logs.
- Maintain data minimization in `src/utils/{improve,improveRules}.ts` and any replacement. Keep current opt-in and allowed-event contracts and test them. Audit privacy disclosures, native backup behavior, app permissions and SDK manifests before enabling changed data collection or device capabilities.

## Platform strategy

### Android

Start with a Compose screen reachable from an internal route in the current signed app or a debug build. Prove state return to and from the existing app, Back from nested sheets, rotation, window resizing, process death and cold restart. Verify scoped file access, share/import, picked content URIs, bundled comic resources and offline reads.

Retain `app.kanapanel.reader`, production signing and monotonic version codes for in-place upgrades. Check the actual minimum and target SDK and existing API 35 and 37 emulator lanes against repository instructions. Exercise TalkBack, large display and font sizes, gesture and button navigation, external keyboard, safe insets, offline device TTS and conversion capability detection. Keep device conversion adaptations and unsupported device states visible. Treat Shima Sanpo's Media3 service, audio focus, lock-screen controls and background playback as requirements of that product whenever moving audio code.

### iOS

Benchmark the current iOS build first. Its build guide said that device execution remained unverified. Recheck the status before claiming a baseline for parity. Build and run the Compose host via a pinned macOS/Xcode CI lane. Cover arm64 simulator and real device builds as applicable. Exercise VoiceOver and Full Keyboard Access, Dynamic Type, text entry and IME, touch, safe areas, sheet dismiss, foreground/background transitions, file picker and share, session restoration and audio interruptions.

Validate native auth, keychain and file storage adapters. Check the current App Review login requirements, privacy manifests and signing. Preserve scheme and URL handling and app/bundle identity. Build-only iOS evidence verifies compilation. Record real-device, simulator and release-signing evidence separately.

### Web

Keep the public pages in `site/` and the existing HTML legal and support endpoints. Evaluate a Compose browser pilot on an isolated app route while maintaining supported DOM routes and fallback. Compare Kotlin/Wasm and alternative build options against actual browser support, interop, package sizes, cache behavior, content security policy and accessibility. Preserve HTTPS, service-worker scope, navigation fallback, reload, URL query state, browser history and deep links such as `/app/island` and `/admin`.

Test Chrome, Firefox and Safari according to the advertised support policy. Include real keyboard and screen-reader runs, selection/copy/print where supported, 200% text and browser zoom, browser translation interactions, reduced motion, focus visibility, text input and IME, high-contrast/forced-colors where supported, and slow or unavailable network. Verify that an unsupported browser or initialization failure can reach the current reader without losing its URL, session or unsaved work.

Authorize a default Compose web switch only with accessibility, runtime and persistence parity for the supported matrix. A supported long-term option is native Compose on Android and iOS with the DOM React reader on web, sharing verified Kotlin domain modules and contracts where they fit the browser. A narrower Compose browser surface can ship independently once it passes its own gates.

## Acceptance evidence by target

| Check | Browser | Android | iOS |
|---|---|---|---|
| Build | Production browser artifact and service-worker fixtures | Debug and release-equivalent assembly, lint, existing app install/update | Simulator compile and run plus device build/run when available |
| Assistive technology | Keyboard and supported reader/browser combinations such as NVDA with Firefox and VoiceOver with Safari | TalkBack with real device/emulator evidence, keyboard and switch navigation where supported | VoiceOver on iPhone, Full Keyboard Access and Dynamic Type |
| Layout | 200% text and 200% browser zoom as separate cases, small and desktop widths, RTL | Font and display scaling, TalkBack target bounds, rotation, RTL | Dynamic Type and accessibility sizes, safe areas, landscape, RTL |
| Persistence | Refresh, history, sign-in return, site upgrade and rollback | Prior signed build upgrade, process death, activity lifecycle, profile isolation | Prior build upgrade, termination, restore, profile isolation |
| Offline | Stub or offline service worker, warm cache, unsupported startup path | Airplane-mode start and local import/open, reconnect while sync queued | Airplane-mode start and local import/open, reconnect while sync queued |
| Performance | Baseline vs new startup, bytes delivered, navigation and panel scroll | Cold and warm start, peak memory with large chapters, jank and image reuse | Cold and warm start, peak memory with large chapters, jank and image reuse |

Before the pilot, record baseline timings and device/browser versions for startup, first readable panel, image scroll, large archive import and memory pressure. Agree on measurable regression budgets for supported representative devices and network conditions, then compare repeatable runs. Also include release size, test fixture size, compile time and per-target implementation ownership in the evidence. Record participants, environment, revision and steps for manual accessibility checks without collecting reader data.

## Migration sequence

### Phase 0 — Inventory and decisions

Create the parity ledger, edition matrix, dependency and data inventory, screenshots, test fixtures and recorded baseline. Write decisions for platform scope, module distribution, repo ownership, licensing, toolchain, web fallback and rollback posture. Identify differences among documented behavior, tests and actual runs. Link the owning work items and agree on how to measure regressions.

**Exit evidence.** Both repos' tested revisions and build outcomes are recorded. Every current feature has an owner and a planned verification route. Blocked platforms have a documented technical dependency and verified fallback when available.

### Phase 1 — Shared contracts

Start with island-pack v1 conformance, language tags and design token mapping. Demonstrate the same fixtures in the existing TypeScript and Kotlin implementations plus any proposed multiplatform module. Add real consumption from a second product before establishing a shared package as a permanent dependency. Make CI able to reproduce any generated assets from pinned inputs.

**Exit evidence.** Current clients still pass the same fixtures. If a shared Kotlin package is proposed, two independent consumers build with the pinned artifact and run its tests. No stable data format changed.

### Phase 2 — Accessible Compose pilot

Build a preview route for the display settings or a read-only demo library with bundled fixtures. Reuse settings state and theme tokens. Include one shared control with semantics, large text and localization. Test Back, focus, reload and rollback before expanding. Use a preview or internal feature selector that defaults to the current client for existing users.

**Exit evidence.** The pilot builds and has observed interaction results on each enabled target. The screen-reader and scaling checks are linked. Every unsupported browser or OS has a working supported route.

### Phase 3 — Reader and offline library

Port the reader state transitions, offline samples, chapter navigation, transcript, text and panel detail, settings, progress and bookmarks. Use fixtures for large and heterogeneous chapters. Prove device and browser access to existing content and settings after upgrade.

**Exit evidence.** Reader and study basics pass the offline and language coverage. Original data remains intact and migrations survive interruption. No privilege, ownership or edition restrictions changed.

### Phase 4 — Connected behavior and imports

Migrate private import and file sharing, signed-in state and sync, retention and deletion, conversion, speech and dictionary adapters as individual slices. Start with synthetic provider tests and real platform emulator tests. Preserve the existing backend, billing, quota accounting, admin enforcement, privacy consent, translations and supported-edition restrictions. If a backend contract change becomes necessary, ship it independently with old and new clients supported.

**Exit evidence.** Auth and account-switch, conflicting/offline writes, invalid import, conversion cancellation and privacy journeys pass. The same island/Anki fixtures round-trip between apps. Existing React users can still use their saved data and applicable server features.

### Phase 5 — Rollout and rollback

Release only under the repo's authorization and verification rules. Start with an internal build and a populated upgrade cohort. Enable each target independently. Use early user feedback and existing privacy controls. Track crashes, lost/unreadable storage, auth failures, missing permissions, blocked accessibility journeys, offline breakage and performance regressions. Trigger rollback when any previously supported critical journey fails, data compatibility breaks or agreed budgets are missed.

- Web rollback switches or redeploys the supported reader and validates service-worker cache transitions, server route compatibility and content written by the preview.
- Android and iOS may need a new higher-version recovery release. Rehearse recovery with the previous frontend retained behind a reversible selector or in a compatible forward release. Verify the recovery build can read every format the preview wrote.
- Delay removing compatibility code until both the primary and recovery paths have evidence and the owner approves retirement. Keep backups and test that restoration grants access only to the correct reader.

**Exit evidence.** The switched target meets the full parity and accessibility matrix, recovery is rehearsed, existing data round-trips, and authorization for production change is recorded.

## Commands and handoff

Run applicable checks at the exact candidate revision. Update the ledger with pass, fail, skipped, unrun or externally blocked, along with exact commands and output references.

| When | Check |
|---|---|
| Every KanaPanel change | `./.factory/verify.sh` for `npm test`, `npm run lint` and `npm run build` |
| KanaPanel auth, account sync, cloud credits or Panel Lab change | `npm run test:signed-in` with supported Java, Chrome and emulator setup, including relevant focused suites such as `menus`, `admin` or `improve` |
| Site routes, Vite or PWA change, or release candidate | `npm run test:site` with service-worker verification |
| KanaPanel visual or native change | `npm run test:android`, `npm run store:pictures` and `npm run store:video` as specified by the repo. Preserve authorized fixtures and add equivalent Compose checks before switching. |
| Reader-visible copy | `npm run menus` for current KanaPanel catalogs. Define a deterministic Compose message resource path from the same locale source, with placeholder/plural and missing-translation checks. |
| Shima Sanpo change | `./.factory/verify.sh`. Run applicable `make test`, `make build` and isolated `make test-device` lanes with the required toolchain. Keep `SHA256SUMS` current for intended edits. |
| Compose modules | Add documented Gradle common tests, platform/unit/UI checks and browser/simulator commands as part of the first slice. Publish logs for applicable matrix cells. |

Keep an implementation record with:

- Architecture decisions, dependencies, versions and source links.
- Shared module/API ownership, release policy and reproducible consumer setup.
- Feature/edition/device parity ledger and accessibility evidence.
- Data compatibility and recovery runbook with fixture revisions and known gaps.
- Build artifacts and check results tied to commits, open PR links and actionable follow-ups.
- For each deferred target or feature, the verified fallback, remaining gate and exact evidence needed to resume.

A completed migration requires stable upgrades, accessible reader and study behavior on the supported targets, independent releases and continuously verified shared contracts. An intentionally retained DOM client can meet that definition when it is supported, documented and covered by the same behavior and data checks.
