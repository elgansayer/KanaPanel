# KanaPanel and Shima Sanpo shared implementation backlog

Use this backlog with the [architecture audit](../SHARED_ARCHITECTURE.md) and the [Compose Multiplatform implementation prompt](COMPOSE_MULTIPLATFORM_MIGRATION_PROMPT.md). Shima Sanpo is the app in the Renshuu-Islands checkout. Paths in each item are relative to the named repository.

The audit inspected KanaPanel at `13a716b4b3b3dce968ecc70523d2527c9a5093db` and the local Renshuu-Islands checkout at `b76a6112ae21f7929a5f4708b3b61d8abf542521`. Recheck both remotes before starting an implementation PR and record the revisions actually built and tested. The items below are proposed slices of work. Owners are roles, and IDs are local to this backlog.

## Recommended order

| Priority | Work | Scheduling |
| --- | --- | --- |
| P0 | Establish a parity ledger, prove Island Pack v1 conformance, and record locale and token contracts. | Confirm the relevant revisions and supported paths in SH-01. Then start SH-02, SH-03 and SH-04. |
| P1 | Prove reproducible cross-repo consumption, share a small Kotlin module, and run an accessible Compose pilot. | Start SH-05 after SH-02. After SH-01 and SH-04, a local SH-06 preview can use mock settings. Add localized copy after SH-03 and use SH-05 for any published dependency. |
| P2 | Expand into language-learning services, reader and offline flows, and migration of connected features. | Use the dependency lists below. Ship independent, reversible PRs. |
| P3 | Verify distribution and recoverability, decide the repository structure from usage, and enable targets independently. | Keep each app releasable throughout. |

## P0 — Shared contracts

### SH-01 Record baseline, owners and parity

- **Owner and dependencies** — Both app maintainers. Start now.
- **Scope and paths** — Extend the architecture audit into a working ledger by target, edition and journey. Start with KanaPanel `src/App.tsx`, `src/utils/appView.ts`, `src/native/main.ts`, `mobile/docs/BUILD.md` and `deploy/README.md`. Map Shima's `android/PARITY.md`, `web/README.md`, Android app and core modules, and web and server entry points. Cover features, on-disk data, data retention, SDKs, service ownership, dependency licences, UI semantics and known differences between public, signed-in and store editions.
- **Acceptance** — Every journey has a target, current behavior, an owning role, and a concrete evidence command or manual script. Separate currently supported from proposed targets. Record unavailable SDKs and device access, previous test claims and the tested commits.
- **Rollback and blockers** — Documentation-only. Refresh stale claims against a new base. Missing device access is an open test row and does not block fixture work.

### SH-02 Pin and exercise Island Pack v1

- **Owner and dependencies** — Interchange maintainer with both app maintainers reviewing. SH-01 baseline confirmation.
- **Scope and paths** — Use Shima's `spec/island-pack/{README.md,island-pack.schema.json,examples/}` as the v1 source. At the audit revisions, all four example files in KanaPanel `src/utils/fixtures/island-pack/` matched Shima's copies byte for byte. Record source revision, copy procedure, provenance and a CI comparison that can run offline after checkout. Exercise KanaPanel's `src/utils/islandPack.ts`, `src/utils/islandPack.test.ts` and the export in `src/components/LanguageIslandView.tsx` against Shima's `web/src/pack.js`, `web/tests/pack.test.mjs` and Android `core/interop/IslandPack.kt` and `IslandPackTest.kt`.
- **Acceptance** — A synthetic Japanese saved line exported through KanaPanel imports into Shima Android and browser. Import twice without duplicates, re-export, and compare stable origin identity and Anki GUID. Verify that a Thai KanaPanel v1 export is rejected by both Shima v1 readers, which accept Japanese. Test both golden Anki outputs, max bounds, duplicate IDs, unknown extensions, missing translations, malformed and unsupported versions, and Unicode escaping. Compare expected rejection or preservation per consumer and payload. Document KanaPanel's current export direction and app-specific admission rules. Block unpublished format changes on conformance failures.
- **Rollback and blockers** — Keep shipping v1 writers during this slice. A consumer can pin the last accepted fixture revision and retain its current codec while a difference is resolved. A public reverse import into KanaPanel needs its own design for admission, deduplication and permissions. SH-08 covers a future multilingual v2 export through Shima’s modern library importers.

### SH-03 Define locale and rendered text contracts

- **Owner and dependencies** — Internationalization maintainer with both product owners. SH-01.
- **Scope and paths** — Trace KanaPanel `src/utils/{languages,letters,comicLine}.ts`, `src/i18n/` and `public/menus/` against Shima `android/app/src/main/java/com/elgansayer/shimasanpo/LibraryLanguages.kt`, `web/src/pack.js` and v2 rules in `spec/island-pack/v2.md`. Write fixtures for language tags, script variants, direction, fallback, text forms and half-open UTF-16 span offsets. Document which choices belong to menu language, source text, translation, display form and spoken language.
- **Acceptance** — Both consumers verify fixture expectations for Japanese, script-tagged Chinese, Thai, Arabic and mixed direction, combining marks, surrogate pairs, unknown tags, missing translations and unsupported forms. Serialized original text, including normalization and whitespace, survives round trips where the format promises it. Menu catalog checks cover placeholders, plurals and missing keys. Keep separate product language coverage.
- **Rollback and blockers** — Store fixtures and defaults independently. Keep existing fallback behavior until both consumers agree on a specific change. Treat any intentional mismatch as an explicit fixture outcome.

### SH-04 Map design roles and accessibility behavior

- **Owner and dependencies** — Design and accessibility maintainers. SH-01.
- **Scope and paths** — Compare KanaPanel `DESIGN.md`, `src/ui/foundations/tokens.css`, `src/ui/components/` and `dev/components/` with Shima `DESIGN.md`, `android/docs/DESIGN-{SYSTEM,MEMORY}.md`, Compose `ui/theme/Theme.kt` and `ui/Components.kt`, and web CSS. Define shared names and optional per-product exports for surface, text, focus, selected, error, disabled, contrast, control size, typography and motion. Use the two current palettes and rendering environments as migration inputs.
- **Acceptance** — Both products map one enabled, one selected and one disabled control to the role names and render them with the same behavior as their baselines. Check keyboard focus, accessible name and role, touch targets, text expansion at 200%, RTL, contrast and reduced motion. If adding generation, produce reproducible Kotlin and CSS from pinned values and test for unintended palette changes. Verify font notices and scaling in CSS and Compose separately.
- **Rollback and blockers** — Keep current style entry points. Restore the previous values or generated output in either consumer independently. Record unresolved platform metric differences for SH-06.

## P1 — Reuse and pilot screens

### SH-05 Prove distribution and a Kotlin extraction

- **Owner and dependencies** — Kotlin/build maintainer with app maintainers. SH-02 for interchange code, SH-03 for any locale helper port.
- **Scope and paths** — Before transferring code or assets, confirm authorship and redistribution rights. KanaPanel has an AGPLv3 root licence. Shima has dictionary notices and the inspected revision has no root licence file. Record the applicable licence, notices and attribution for the proposed artifact. Demonstrate a small validation or Anki formatting seam from Shima `android/core/src/main/kotlin/com/elgansayer/shimasanpo/core/interop/IslandPack.kt` in a multiplatform unit. Isolate JVM byte decoding and normalization calls, import merges, models and UI adapters. Start with a Gradle composite proof where useful. Plan an artifact and version pin only once the Shima Android app and KanaPanel prototype both prove a use. Keep the TypeScript and browser consumers on language-neutral fixtures while those remain their integration surface. Document default owner, source, semver or format-version rules, dependency pin updates and how CI verifies both consumers.
- **Acceptance** — Run the same fixture cases against Kotlin JVM and a Kotlin/JS harness plus the current TypeScript and JavaScript tests. Verify Kotlin/Native compilation on macOS before making the extraction required by an iOS build. Each consuming repo builds with its pin and no dependency on the sibling's uncommitted work. Use the public API through normal callers on both consumers before deciding on durable distribution.
- **Rollback and blockers** — Revert the consumer pin and retain the existing implementation until parity is demonstrated. A missing Kotlin/Native worker limits the target scope. JVM-only dependencies and ambiguous licences stay behind adapters.

### SH-06 Ship a reversible Compose display settings preview

- **Owner and dependencies** — Compose UI and accessibility maintainers. SH-01 and SH-04, SH-03 for localized preview copy, and SH-05 if consuming a published common artifact.
- **Scope and paths** — Use KanaPanel `src/components/{DisplayDrawer,AccessibilityControls,Sheet}.tsx` and `src/utils/readerState.ts` as behavior contracts. Implement one low-risk theme or text-size setting in an internal preview on KanaPanel Android and iOS. Reuse one labelled control or settings row with Shima `ui/Components.kt` and its theme adapter. Put preference mapping behind each app's existing settings owner. Keep the browser's React DOM and Shima DOM experiences available while evaluating an isolated Compose web preview.
- **Acceptance** — Choose one exact setting and test label, role, checked or selected state, persistent value, startup restore, discard and cancel, defaults, navigation Back, focus restoration and reopening. Run Android TalkBack and iOS VoiceOver checks on enabled targets with font scaling, RTL, reduced motion and switching theme mid-flow. Verify web at 200% zoom and keyboard-only. Keep browser routes, deep links and service-worker behavior passing. Attach screenshots and a device coverage ledger with exact builds.
- **Rollback and blockers** — Disable the preview independently by target. Test the existing settings UI with values written by the preview and preserve the existing file or key format. Require a hosted macOS build and a live iOS accessibility run before broad iOS rollout.

### SH-07 Add a cross-repo check to the PR workflow

- **Owner and dependencies** — CI maintainer. SH-02 for pinned fixtures and SH-05 before checking versioned build artifacts.
- **Scope and paths** — Follow KanaPanel `.factory/verify.sh` and `.github/workflows/{verify,ios}.yml` and Shima `.factory/verify.sh`, `.github/workflows/{android,release}.yml` and `SHA256SUMS`. Add a small reusable compatibility job or recipe with explicit toolchain, pinned inputs, artifacts and a documented manual fallback. Keep signing and store publishing in the product workflows.
- **Acceptance** — Run both repos' own gates, then exercise the shared checks against two pinned consumers. Fail on a deliberate fixture mismatch with an actionable error. Record both SHAs, fixture version, artifacts, environment and skipped gates in the result. Keep checks runnable with no signing secrets and prevent concurrent emulator or server port collisions.
- **Rollback and blockers** — Revert the new job while keeping each product's gate. Confirm cross-repo read access, runner capacity and the artifact update path before requiring it for merge.

## P2 — Domain slices and product migration

### SH-08 Measure v2 and backup compatibility

- **Owner and dependencies** — Interchange and data maintainers. SH-02 and SH-03.
- **Scope and paths** — Compare `spec/island-pack/v2.md`, Shima Android `core/interop/` and `core/backup/`, Shima `web/src/{pack.js,library.mjs}` and KanaPanel `src/utils/islandPack.ts`. Build a direction-by-format matrix for open, import, merge, export, Anki and backup restore. Trace modern v2 library readers in Android `StudyHome.kt` and `Library.kt` and web `home.js` and `library.mjs` alongside the legacy v1 paths. Decide whether adding an import to KanaPanel serves a specific user journey before building it.
- **Acceptance** — Test v2 text, forms, language-tagged translations, span boundaries, packed audio bounds, unknown fields and repeated imports. Prove existing v1 exports keep the golden Anki results. A new writer needs compatible readers for its intended recipients or an explicit export format choice. Restore tests use synthetic data, identity-scoped state, interrupted writes and conflict cases.
- **Rollback and blockers** — Keep v1 export available. Recovery reads everything the rollout wrote or restores a tested backup. Shima's personal library backup and KanaPanel's processed comic archive retain their own format and retention rules.

### SH-09 Trial dictionary and translation reuse

- **Owner and dependencies** — Language-data maintainer. SH-03 and SH-05 for any Kotlin extraction.
- **Scope and paths** — Compare KanaPanel `src/utils/{dictionary,dictionaryClient,translateClient,wordTranslation,japaneseLanguage}.ts` and its dictionary and translation routes in `server.ts` with Shima `dictionary/`, `web/src/{dictionary,sentenceanalysis}.js`, Android `explain/`, `translate/{Translator,PhoneTranslator}.kt` and `core/translate/`. Start with a common lookup request or one licensable data fixture and verify whether matching behavior exists. Keep each app's expansion of results and online/offline provider selection explicit.
- **Acceptance** — Knock out network access and check the advertised local path. Compare exact matches, fallback, inflection, no match, script display, provider timeouts and cancellation. Establish dictionary provenance, licences, notices, size budgets, versioning and build reproducibility before moving any pack. Prove optional-pack absence and removal remain usable.
- **Rollback and blockers** — Pin the previous dictionary and restore the app-specific adapter. Licence review and target runtime compatibility govern dataset reuse. Server credentials and learner text stay within the product's documented boundaries.

### SH-10 Trial speech and pronunciation reuse

- **Owner and dependencies** — Speech/playback maintainers. SH-03, and SH-08 for portable audio payloads.
- **Scope and paths** — Compare KanaPanel `src/utils/{speech,speechSync,geminiSpeech}.ts` and `src/native/deviceSpeech.ts` with Shima `StudySpeech.kt`, `StudyVoices.kt`, Android `tts/`, `playback/`, platform voice packs and `core/interop/SpeechTimeline.kt`. Share request and timing semantics where tested. Keep browser audio, device synthesis, provider routing, playback services, permissions and recording product-owned.
- **Acceptance** — Fixtures cover language/voice selection, speed, cancellation, UTF-16 token offsets, absent timings, offline unavailable voice and interruption/resume. On devices exercise real audio focus, background behavior where supported, and silent permission denial. Verify cache invalidation and credit behavior for each provider path.
- **Rollback and blockers** — Restore existing routing. Constrain changes by device voices, audio licences and privacy requirements. Test that unavailable permissions and network do not strand playback.

### SH-11 Trial learning and review interop

- **Owner and dependencies** — Study-data maintainers. SH-02 and SH-08.
- **Scope and paths** — Compare KanaPanel `LanguageIslandView.tsx`, `src/types/reader.ts`, `src/utils/{studyGuide,offlineProgress,progressQueue}.ts` with Shima `StudyHome.kt`, `web/src/progress.js`, Android `core/progress/`, `core/session/` and `core/backup/`. Reuse saved-item identity, study intent, explicit timestamps and export semantics. Retain app-specific reading progress, course scheduling, listening sessions and saved items until a matching contract is demonstrated.
- **Acceptance** — A synthetic exported comic line reaches the existing study flow, preserves source/origin identity, and retains progress across repeated import and reload. Check same IDs in two languages or profiles, local creation order, clock/time zone changes, data deletion and a course without a translation. Record product-specific scheduling differences and test privacy-preserving interchange.
- **Rollback and blockers** — Keep separate state stores. Back out any derived progress mapping without deleting the original saved line or review history. Sharing one scheduler depends on matching semantics, time and migration evidence.

### SH-12 Port reader and offline state by feature

- **Owner and dependencies** — KanaPanel reader and native maintainers. SH-06.
- **Scope and paths** — Start in KanaPanel `src/types/reader.ts`, `src/utils/{readerState,readerEdits,processedComic,offlineStudy,profileStorage,progressQueue}.ts` and `src/native/{comicStore,comicImport,importJournal,profileComics}.ts`. Move deterministic state and parsing into portable units and adapt one offline, bundled reading journey at a time. Use Shima `data/{BackupManager,StateRepository,UserDatabase}.kt`, `offline/` and web backup tests as comparison cases for recoverability. Each app retains ownership of storage, access policy and format.
- **Acceptance** — Cover chapter/panel position, transcript with selection, bookmarks, speech on a sample, import, background/foreground, superseded processing, no connectivity and restart. Prove legacy settings, stable IDs, prior caches and repeat or interrupted writes on populated installs. Include app-owned large, mixed-direction and multilingual fixtures, and show latency and memory results before enabling a new reader.
- **Rollback and blockers** — Use backward-readable writes during preview and verify the existing frontend reopens the same data. Design an explicit backup and recovery process before any irreversible schema change. File picker, storage quota and WebView-to-native migration require platform evidence.

### SH-13 Migrate connected features and preserve product boundaries

- **Owner and dependencies** — Backend, identity, store and privacy maintainers. SH-12 for KanaPanel connected reader paths.
- **Scope and paths** — Use KanaPanel `src/firebase.ts`, `src/native/nativeAuth.ts`, `src/services/firestoreService.ts`, `firestore.rules`, `storage.rules`, `server.ts`, `deploy/README.md`, `src/utils/{stripePlan,improve,improveRules}.ts` and `mobile/docs/PLAY-CONSOLE-ANSWERS.md`. Compare Shima `server/README.md`, `server/play.mjs`, Android `data/{SecretStore,NativePrefs}.kt` and `plus/PlusStore.kt`. Initially share adapter testing conventions for sign-in, sync, analytics/event sanitization, billing and AI providers. Treat shared production identity, purchases, cloud data or telemetry as separate product decisions with an identified consumer and migration.
- **Acceptance** — Test signed-out and profile switching, rule and edition enforcement, upgrade and recovery, concurrent/offline writes, purchase and refund handling where applicable, conversion quotas, deletion and consent. Preserve safe logging with synthetic input that includes values excluded from telemetry. Each product's credential, policy, SDK and permissions documents match the tested behavior. Old clients and preview clients pass together against the existing backend where possible.
- **Rollback and blockers** — Use backward-compatible endpoints and independent app flags. Rehearse restoring the previous client and payment adapter. Cross-product account linkage, billing or data collection needs separate owner authorization and appropriate disclosures.

## P3 — Repository decision and release

### SH-14 Decide repository topology from measured integration

- **Owner and dependencies** — Both app maintainers. SH-05, SH-06 and SH-07.
- **Scope and paths** — Add an architecture decision with a version pin and ownership for each proven shared artifact. Compare pinned fixtures in the existing repos, a shared repository for multi-consumer code, and a monorepo if coordinated changes dominate. Evaluate access control, build time, toolchain compatibility, dependency update cost, maintenance ownership, code provenance and release independence. Current entry points are the checked-in app repositories and workflows.
- **Acceptance** — Document two genuine consumers, the cost of a compatible and a breaking update, how to make a hotfix without waiting for the other app, where issues and releases live, and who reviews the shared code. Prove a previous artifact can still rebuild both consumers. Make a repository move a separately scoped decision.
- **Rollback and blockers** — Both build graphs remain recoverable at the last pins. Resolve access, ownership and release workflow compatibility before migrating history or repository permissions.

### SH-15 Rehearse recovery and release by target

- **Owner and dependencies** — Release maintainers and QA. SH-07 and target-specific SH-06 and SH-08 through SH-13 milestones selected by the parity ledger. SH-14 can proceed independently.
- **Scope and paths** — Use KanaPanel `mobile/docs/BUILD.md`, `tests/{site,android,signed-in}/`, `.github/workflows/ios.yml` and Shima `android/PARITY.md`, `Makefile`, `.github/workflows/release.yml` and store tooling. Roll through preview, populated install upgrade, internal distribution, tested fallback and target-specific rollout. Define abort triggers for data loss, blocked accessibility journeys, login/sync/payment regressions, crashing on upgrade and missed performance budgets.
- **Acceptance** — Confirm lower-risk hosted and offline journeys, data survives preview-to-recovery, and PWA routes and caching survive deploy and revert. Use an internal mobile build with a higher-version recovery build or compatible UI selector if store downgrades are unavailable. Keep native screen-reader, platform build, release-track smoke test and store readiness evidence at the release candidate. Follow each app's existing authorization, merge and release gates.
- **Rollback and blockers** — A route or feature flag restores the proven web reader. A tested forward recovery release restores mobile functionality with the data already written. Record Apple toolchain or signing, browser compatibility, device lab and release access as specific dependencies.

## Verification commands for implementation PRs

| Repository | Evidence |
| --- | --- |
| KanaPanel | Run `./.factory/verify.sh` on every change. For SH-02, use `npx tsx --test src/utils/islandPack.test.ts` as the focused run. For accessibility, run `node dev/components/test.mjs` and `npm run test:signed-in menus` where applicable. Native UI work uses `npm run test:android`, store captures, iOS build and manual device checks. Changes to auth, cloud, account, conversion or telemetry need applicable signed-in suites. Web routes, Vite or PWA changes and releases need `npm run test:site`. |
| Renshuu-Islands | Run `./.factory/verify.sh` and maintain `SHA256SUMS` for tracked inputs covered by it. For SH-02, run `node --test tests/pack.test.mjs` in `web/` and `./gradlew :core:test --tests '*IslandPackTest'` in `android/` with the configured JDK. For Android changes, use `make test`, `make build` and `make test-device SERIAL=…` on a disposable emulator. For publishing changes, add `make test-publish`. |
| Both | Record exact tested commits, dependency and fixture versions, commands, observed outcomes and any external blocker in each PR. Run the current repo instructions when tools or commands have moved. |

Confirm the baseline in SH-01, then start SH-02. Its first PR can pin the existing examples, cover one missing conformance case, and prove an ordinary Japanese KanaPanel export in both Shima clients. That gives the next Kotlin and Compose slices a concrete shared contract and a test both apps can keep running.
