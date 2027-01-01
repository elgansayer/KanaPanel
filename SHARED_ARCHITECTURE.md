# Shared architecture for KanaPanel and Shima Sanpo

**Recommendation** — Keep two product repositories and independently released apps. Start with a pinned Island Pack conformance suite, then align language and design contracts. Extract code when both products have a real consumer and a compatible dependency. Run the first Compose Multiplatform screen as a bounded mobile preview using the existing app state. Keep the DOM web clients available while testing browser parity.

The [implementation backlog](docs/SHARED_IMPLEMENTATION_BACKLOG.md) gives the order, dependencies and acceptance evidence. Start with SH-02 after confirming the pinned baseline. The [Compose migration prompt](docs/COMPOSE_MULTIPLATFORM_MIGRATION_PROMPT.md) is the handoff for the later UI migration.

## Audit baseline

| Repository | Inspected revision | Product boundaries |
| --- | --- | --- |
| KanaPanel | [`13a716b4`][kana-base] | React and TypeScript reader at `/app`, with React Aria primitives and Tailwind. Android and iOS package the same reader via Capacitor, with edition-specific entry points and store build exclusions. Vite serves the browser client and public site. Express, Firebase and server-side conversion support the account edition. [Build notes](mobile/docs/BUILD.md) · [Design system](DESIGN.md) · [Deployment](deploy/README.md) |
| Renshuu-Islands | [`b76a6112`][shima-base] | The product is Shima Sanpo. The repository has a Kotlin/Compose/Material 3 Android app, JVM `:core`, standalone DOM web client, course data, and optional Plus server. This snapshot has no iOS target. [Repository overview][shima-readme] · [JVM core][shima-core] · [Plus server][shima-plus] |

The evidence is a read-only inspection of these snapshots and a byte comparison of the four existing conformance fixtures. The Shima Sanpo revision is the inspected local checkout. [Later upstream changes][shima-delta] add Android word lookup, sharing, quiz and exam behavior. Recheck the latest target before implementing a consumer or estimating parity. This audit describes code paths and test coverage, with device behavior to be established in the implementation phases.

## Overlap and boundaries

| Area | Current implementations | Shared boundary and first useful change |
| --- | --- | --- |
| Island Pack and Anki | Shima Sanpo owns `spec/island-pack/`. Its legacy Android `IslandPack.kt` and web `pack.js` handle v1. Its Android `StudyPack.kt` and web `library.mjs` handle the newer library path. KanaPanel's `LanguageIslandView` exports v1 and Anki through TypeScript. The four fixture files in both repositories match byte for byte. [Spec][pack-spec] · [v2][pack-v2] · [KanaPanel exporter](src/utils/islandPack.ts) · [Shima core interop][shima-interop] · [Shima web pack][shima-pack-web] | Pin one canonical spec and fixture revision. Exercise current algorithms independently. Preserve origin, ID, language and Anki bytes. Distinguish v1 export, v1 import and v2 library support in the test matrix. |
| Language and localization | KanaPanel distinguishes menu, comic, reading form, speech and translation languages. It generates menu bundles and handles Arabic RTL and script-specific fonts. Shima Sanpo has Android resources, a closed menu language list and user-selected BCP 47 study tags for the newer library. The original Japanese/English curriculum has its own assumptions. [KanaPanel languages](src/utils/languages.ts) · [Reading forms](src/utils/letters.ts) · [Menu rules](AGENTS.md#checks) · [Shima language picker][shima-lang] | Share fixture-backed language tag interpretation and explicit language roles. Cover region/script subtags, unknown tags, casing, RTL and CJK/Thai forms. Keep product defaults and message catalogs with each app. Keep authored script and spoken language independently selectable. |
| Design and accessibility | KanaPanel already shares React controls between browser and Capacitor. CSS stores per-theme roles and control metrics. Shima Sanpo wraps Material 3 and documents theme roles, motion, contrast and large text. Its legacy web renders DOM controls separately. [KanaPanel tokens](src/ui/foundations/tokens.css) · [Controls](src/ui/components/) · [Shima design][shima-design] · [Theme][shima-theme] | Share semantic roles and behavioral examples first. Keep palettes, fonts, illustrations, layout and motion decisions in each product. Generate CSS and Compose values from equivalent per-product manifests once the mapping is stable. Adopt common Compose wrappers where both apps need the same interaction. Compose semantics, browser ARIA and native Back each need runtime checks. |
| Speech, recording and playback | KanaPanel selects browser, device or generated speech and syncs words to the visible comic line. Shima has device speech, provider routing, downloadable voice packs and a Media3 playback service for background study, plus legacy web audio paths. [KanaPanel speech](src/utils/speech.ts) · [Word timing](src/utils/speechSync.ts) · [Shima playback][shima-playback] · [Shima voice packs][shima-voice-packs] | Share a request and capability vocabulary for text, voice locale, speed, cancellation, offsets, errors and available voices. Exercise fallback with fake adapters. Retain platform audio session, focus, microphone permission, media controls, caching and playback ownership in product adapters. Split pronunciation from the background Walk scheduler. |
| Dictionary and translation | KanaPanel looks up Kaikki-derived multilingual shards, translates missing text and requests AI study explanations. Shima uses Japanese token analysis, JMdict, optional Kaikki English-gloss packs, device translation and optional AI. Both use Kaikki source data in some paths. KanaPanel builds lookup shards. Shima’s optional Kaikki packs are compressed JSON Lines with English glosses and a separate local index. [KanaPanel dictionary builder](scripts/build-dictionaries.ts) · [Shima dictionary builder][shima-kaikki] · [KanaPanel dictionary](src/utils/dictionaryClient.ts) · [Kaikki builder](src/server/kaikkiDictionary.ts) · [Translation client](src/utils/translateClient.ts) · [Shima dictionary][shima-dict] · [Phone translation][shima-translate] | Share dictionary result/provenance tests and manifest fields such as source edition, licence, hash, compressed size and attribution. Decide whether to reuse an index only after measuring lookup, memory and language coverage. Separate dictionary facts, generated explanations and translations. Keep provider keys, transport and permitted fallback behavior in adapters. |
| Vocabulary and learning progress | KanaPanel saves words and sentences with comic context and tracks panel/chapter progress. Shima tracks listening, quizzes, reviews, due dates and resumable course state. Personal study is related through pack identity, while each system measures different learning activity. [Reader models](src/types/reader.ts) · [Saved lines UI](src/components/LanguageIslandView.tsx) · [Progress queue](src/utils/progressQueue.ts) · [Shima core models][shima-core-src] | Share the identity and interchange of a saved study item, and only add a scheduling API after both products define the same behavior. Preserve origin, stable IDs, provenance, learning and meaning languages. Keep reading location, listening history, quiz results and due scheduling product-owned. |
| Offline and sync | KanaPanel uses IndexedDB for offline chapters and queues progress, private device files for imported comics, and Firestore for signed-in sync. Shima Android has Room and versioned local backup; its web client stores progress and library data locally. Its library archive and legacy backups have separate formats. [KanaPanel offline storage](src/utils/offlineStudy.ts) · [Private files](src/native/comicStore.ts) · [Firestore service](src/services/firestoreService.ts) · [Shima Android backup][shima-backup] · [Shima web library][shima-library] | Share atomic import and upgrade test cases, including interruption, duplicate replay, damaged input and recovery. Leave browser, Android and iOS storage implementation, account scoping, migrations and conflict resolution in product adapters. Sync semantics require an explicit user-facing design before any cross-app synchronization. |
| Identity and authentication | KanaPanel uses Firebase Auth and native sign-in integrations for signed-in features, with server guards and Firestore rules. Shima's default experience is local and account-free. Its optional provider keys and Plus purchase token represent separate capabilities. [Firebase setup](src/firebase.ts) · [Native sign-in](src/native/nativeAuth.ts) · [Firestore rules](firestore.rules) · [Shima privacy][shima-privacy] · [Shima Plus][shima-plus] | Share contract tests for optional capability states if a common screen needs them. Keep accounts, tenant rules, credentials and deletion logic product-owned. Adding sign-in to Shima would be a separate product decision. |
| Billing, provider quotas and entitlement | KanaPanel has website Stripe/credit flows and excludes payments from the store bundle. Shima's optional Plus server is disabled by default and is designed for Play purchase verification and usage limits. Their credit and subscription models differ. [KanaPanel credit ledger](src/utils/cloudCredits.ts) · [Stripe plans](src/utils/stripePlan.ts) · [Store build constraints](mobile/docs/BUILD.md) · [Shima Plus][shima-plus] | Share capability names and test methodology when there are equivalent cases. Preserve app-scoped entitlement and independent payment, refunds, quotas and development fakes. Evaluate store policy and verify artifact exclusions before changing either build. |
| Privacy, telemetry and support | KanaPanel's optional reporting uses consent and allow-listed fields for EU PostHog. Shima's default policy describes no account or analytics, local progress, encrypted provider keys and direct opt-in service calls. [KanaPanel reporting](src/utils/improve.ts) · [Field rules](src/utils/improveRules.ts) · [Privacy policy](docs/privacy/index.html) · [Shima privacy][shima-privacy] | Share test vocabulary for consent and network boundaries and use synthetic data for diagnostics. Keep telemetry transport, events, retention and policy review specific to each product. No shared service needs access to comics, study text, lexicon searches, progress or account identifiers for fixture checks. |
| Build, CI, releases and contributor workflow | KanaPanel has TypeScript checks, browser integration and service-worker scenarios, Android QA and iOS simulator compilation. Shima has offline fixture checks, web/server tests, Android unit/device flows and Play release tools. Shima already records screen parity and design decisions. [KanaPanel workflow](.github/workflows/verify.yml) · [iOS workflow](.github/workflows/ios.yml) · [Shima factory gate][shima-verify] · [Shima Android parity][shima-parity] | Share fixture/test naming, release receipts, a parity ledger template and reusable read-only CI steps once both copies stabilize. Keep package identities, signing, secrets, deployment, screen assets and branch protections product-owned. Align agent guidance around each repo's own checks and review rules. |

Comics, panels, OCR, conversion jobs, the library and the reader remain KanaPanel features. Course content, examinations, recordings and Walk sequencing remain Shima Sanpo features. Shared modules can represent the data they exchange without mirroring either product model.

## Dependency direction

~~~mermaid
flowchart TD
    KP[KanaPanel reader and study flows]
    SS[Shima Sanpo study and listening flows]
    KA[KanaPanel edition and platform adapters]
    SA[Shima Sanpo platform and service adapters]
    UI[Shared Compose primitives when adopted]
    C[Versioned contracts and fixtures]
    P[Pure Kotlin modules when both apps consume them]

    KP --> C
    SS --> C
    KP --> KA
    SS --> SA
    KP -. future .-> UI
    SS -. future .-> UI
    KP -. future .-> P
    SS -. future .-> P
    P --> C
    UI --> C
~~~

- **Contracts** document stable data, compatibility and expected behavior with small, synthetic fixtures. Existing TypeScript, web JavaScript and Kotlin implementations consume the same pinned vectors.
- **Portable modules** should start with isolated codec, normalization and formatting logic with explicit inputs. Existing Shima `:core` is Kotlin/JVM. Its v1 codec imports `java.nio` and `java.text` and calls product-specific backup and builder code. Split the app mapping and cross-platform behavior first. Run JVM, iOS and the intended JS/Wasm target before claiming a common Kotlin API. [JVM build][shima-core] · [v1 implementation][shima-pack-kt]
- **Presentation** can share Compose controls, semantics and token roles once a second app uses them. A shared control receives state, localized labels and callbacks. It stays independent of routes, databases and networking. Keep React Aria and Shima's DOM client during the pilot.
- **Adapters** bind import and share sheets, protected storage, permissions, auth, media sessions, navigation, locale detection and network policy. Each app owns edition-specific policy and migrations. Fit providers behind the smallest interface the two apps actually use.

## Repository, ownership and compatibility

| Approach | When it fits | Cost |
| --- | --- | --- |
| Separate products with pinned contracts **now** | The cross-language pack format already has an owner, two consumers and fixtures. A release can pin a reviewed commit and vendor only the fixtures it runs. | Tests can lag unless source revision, checksums and the refresh process are visible. |
| Dedicated shared package repository **when consumption warrants it** | A portable Kotlin package or a releasable token tool has recurring users in both apps. The package has a maintainer in each repo and a versioned consumer API. | A third release and CI pipeline. Package access, naming, licensing and dependency rollback need agreement. |
| Monorepo **revisit after evidence** | Changes routinely require atomic edits across both products, and a dry run proves independent build, ownership, approvals, signing and releases still work. | A larger CI surface, product histories and policy consolidation. Current contract sharing works without moving repositories. |

1. **Name one source of truth.** Keep the Island Pack schema and original fixtures in Shima Sanpo's `spec/island-pack/`. Identify the owner for a new language or design contract before moving its files. Mark every copy with upstream revision, provenance and checksums. Local builds use the pinned files without fetching a default branch.
2. **Let products update independently.** A shared change gets conformance checks in both repos, a documented range of compatible formats and an explicit version bump for incompatible data/API changes. A separate consumer PR bumps its pin with a changelog and exact tested revision. Match producer and consumer capabilities before changing emitted format defaults. Field additions follow the version's unknown-field rules.
3. **Keep recovery practical.** Test last stable and proposed readers against representative archived exports. Keep old data readable through upgrades, leave user data intact on rejection and make import retries idempotent. Preserve a supported fallback when a Compose preview is disabled. Roll back package pins if necessary and test recovery from newly written data before enabling new writers.
4. **Keep distributable inputs traceable.** Use synthetic packs and app-owned assets, fixture attribution, and licence notices for redistributed data and code. KanaPanel lists AGPL-3.0 for its code. The audited Shima tree supplies dictionary notices. Confirm reuse and distribution rights for Shima code and each upstream dictionary or audio asset before publishing a shared artifact. Review privacy and Play/App Store obligations on relevant product changes. [KanaPanel licence](LICENSE) · [Dictionary notices][shima-dict]

## First shared implementation

**Start with Island Pack v1 conformance.** KanaPanel's inspected product path writes packs and Anki. The tests also render Anki from JSON fixtures. There is no KanaPanel pack import flow in this baseline. The Shima repository's v1 README describes all three clients as reading and writing packs. Use actual implemented paths for the acceptance matrix. KanaPanel groups v1 exports by language, including Thai. Shima’s legacy Android and web v1 validators require primary subtag `ja`, including when called by the newer library. Their modern library routes can read multilingual v2 packs. [Android library parser][shima-study-pack] · [Web library][shima-library] Start with Japanese v1 and add a negative test for non-Japanese v1 at the Shima boundary. [KanaPanel saved lines](src/components/LanguageIslandView.tsx) · [Fixture tests](src/utils/islandPack.test.ts) · [Shima Android transfer][shima-transfer] · [Shima web tests][shima-web-tests]

| Test | Successful result |
| --- | --- |
| Canonical fixtures | Both repos identify the same spec revision and four matched files. KanaPanel TypeScript, Shima Android JVM and Shima web produce the expected Anki bytes from the existing v1 examples. |
| Cross-app workflow | Export owned KanaPanel lines through the saved-lines flow. Import the supported Japanese example into Shima Android and web, preview and repeat the import, then export it again. Assert the original item identity and Anki GUID survive. Capture observed test results separately from the current fixture comparison. |
| Rejection and preservation | Validate supported-reader behavior for malformed UTF-8, BOM, oversized or unsupported version, duplicate identity, unknown fields, Unicode whitespace and escaped HTML/tab fields. Verify rejection leaves stored data intact. For additive fields, assert the preserve or ignore rule that the version specifies. |
| Multilingual compatibility | Verify a KanaPanel non-Japanese v1 export and its expected rejection by Shima. Compare v2 through Shima's library paths with authored forms, translation tags and UTF-16 spans including a surrogate pair. Record version and target limitations explicitly. Keep KanaPanel's current v1 writer during this slice. |

**Pair language and design mapping with the pilot.** Test tags and role mappings without changing on-disk data. Assess repeated implementation work after the fixture checks are useful. If both products can replace an existing pure codec/formatter operation, try a small common Kotlin module behind those adapters with parallel output checks.

**Then run the Compose display-settings preview.** Reuse existing KanaPanel settings and map one accessible text/contrast control to Shima's Compose styling roles. Ship a preview only after it builds and runs on the enabled targets, with RTL, 200% text, keyboard/focus and screen-reader evidence. Record iOS Simulator and physical VoiceOver separately, and verify TalkBack on Android. Use the established DOM readers as the supported web routes while comparing browser behavior, bundle cost, offline behavior and accessibility. Leave sign-in, payments, databases, image rendering and background audio outside the first preview.

## Verification entry points

| Area | Existing and proposed evidence |
| --- | --- |
| Contract and source | Compare the four KanaPanel `src/utils/fixtures/island-pack/` files against the Shima `spec/island-pack/examples/` equivalents with SHA-256 or `cmp`. Run KanaPanel's Island Pack unit tests in `npm test` and Shima's `web/tests/pack.test.mjs` plus `:core:test` under JDK 21. Add a pinned-fixture parity check to both before a shared artifact is published. |
| KanaPanel | Run `./.factory/verify.sh`. Use `npm run test:signed-in` for auth/account/AI paths, `npm run test:site` for site/service-worker changes and releases, and `npm run test:android` on API 35/37 with store media checks for appearance changes. `node dev/components/test.mjs` exercises the current browser controls. Run the iOS simulator lane and record manual device evidence separately. |
| Shima Sanpo | Run `./.factory/verify.sh` plus `make test` and `make build` with the Android toolchain where affected. Run `make test-device` on a disposable emulator, since it uninstalls the app and its data. Capture runtime behavior for any changed Walk, backup or accessibility journey. |
| Both apps | Record tested app revisions, fixture pin, editions, target and toolchain. Cover keyboard, touch, offline/cold start, RTL and text scale where the user flow applies. Confirm no result relies on live provider keys or user data. Follow each app's own review and release gates. |

Treat the contract pilot as complete when both repositories continuously verify the same versioned fixtures, and the supported KanaPanel-to-Shima exchange has an observed runtime round trip through Shima import and re-export. The backlog gates changing persisted data and adopting a common UI on later stages.

[kana-base]: https://github.com/elgansayer/KanaPanel/tree/13a716b4b3b3dce968ecc70523d2527c9a5093db
[shima-base]: https://github.com/elgansayer/shima-sanpo/tree/b76a6112ae21f7929a5f4708b3b61d8abf542521
[shima-delta]: https://github.com/elgansayer/shima-sanpo/compare/b76a6112ae21f7929a5f4708b3b61d8abf542521...5e587718833b6dc59ec2fb0f4fd364f35d7ea340
[shima-readme]: https://github.com/elgansayer/shima-sanpo/blob/b76a6112ae21f7929a5f4708b3b61d8abf542521/README.md
[shima-core]: https://github.com/elgansayer/shima-sanpo/blob/b76a6112ae21f7929a5f4708b3b61d8abf542521/android/core/build.gradle.kts
[shima-core-src]: https://github.com/elgansayer/shima-sanpo/tree/b76a6112ae21f7929a5f4708b3b61d8abf542521/android/core/src/main/kotlin/com/elgansayer/shimasanpo/core
[shima-plus]: https://github.com/elgansayer/shima-sanpo/blob/b76a6112ae21f7929a5f4708b3b61d8abf542521/server/README.md
[shima-interop]: https://github.com/elgansayer/shima-sanpo/tree/b76a6112ae21f7929a5f4708b3b61d8abf542521/android/core/src/main/kotlin/com/elgansayer/shimasanpo/core/interop
[shima-pack-kt]: https://github.com/elgansayer/shima-sanpo/blob/b76a6112ae21f7929a5f4708b3b61d8abf542521/android/core/src/main/kotlin/com/elgansayer/shimasanpo/core/interop/IslandPack.kt
[shima-study-pack]: https://github.com/elgansayer/shima-sanpo/blob/b76a6112ae21f7929a5f4708b3b61d8abf542521/android/core/src/main/kotlin/com/elgansayer/shimasanpo/core/interop/StudyPack.kt
[shima-pack-web]: https://github.com/elgansayer/shima-sanpo/blob/b76a6112ae21f7929a5f4708b3b61d8abf542521/web/src/pack.js
[pack-spec]: https://github.com/elgansayer/shima-sanpo/blob/b76a6112ae21f7929a5f4708b3b61d8abf542521/spec/island-pack/README.md
[pack-v2]: https://github.com/elgansayer/shima-sanpo/blob/b76a6112ae21f7929a5f4708b3b61d8abf542521/spec/island-pack/v2.md
[shima-lang]: https://github.com/elgansayer/shima-sanpo/blob/b76a6112ae21f7929a5f4708b3b61d8abf542521/android/app/src/main/java/com/elgansayer/shimasanpo/LibraryLanguages.kt
[shima-design]: https://github.com/elgansayer/shima-sanpo/blob/b76a6112ae21f7929a5f4708b3b61d8abf542521/DESIGN.md
[shima-theme]: https://github.com/elgansayer/shima-sanpo/blob/b76a6112ae21f7929a5f4708b3b61d8abf542521/android/app/src/main/java/com/elgansayer/shimasanpo/ui/theme/Theme.kt
[shima-playback]: https://github.com/elgansayer/shima-sanpo/tree/b76a6112ae21f7929a5f4708b3b61d8abf542521/android/app/src/main/java/com/elgansayer/shimasanpo/playback
[shima-voice-packs]: https://github.com/elgansayer/shima-sanpo/blob/b76a6112ae21f7929a5f4708b3b61d8abf542521/tools/voice-packs/README.md
[shima-kaikki]: https://github.com/elgansayer/shima-sanpo/blob/b76a6112ae21f7929a5f4708b3b61d8abf542521/dictionary/build_kaikki.py
[shima-dict]: https://github.com/elgansayer/shima-sanpo/blob/b76a6112ae21f7929a5f4708b3b61d8abf542521/dictionary/README.md
[shima-translate]: https://github.com/elgansayer/shima-sanpo/blob/b76a6112ae21f7929a5f4708b3b61d8abf542521/android/app/src/main/java/com/elgansayer/shimasanpo/translate/PhoneTranslator.kt
[shima-backup]: https://github.com/elgansayer/shima-sanpo/blob/b76a6112ae21f7929a5f4708b3b61d8abf542521/android/app/src/main/java/com/elgansayer/shimasanpo/data/BackupManager.kt
[shima-library]: https://github.com/elgansayer/shima-sanpo/blob/b76a6112ae21f7929a5f4708b3b61d8abf542521/web/src/library.mjs
[shima-privacy]: https://github.com/elgansayer/shima-sanpo/blob/b76a6112ae21f7929a5f4708b3b61d8abf542521/docs/privacy.md
[shima-verify]: https://github.com/elgansayer/shima-sanpo/blob/b76a6112ae21f7929a5f4708b3b61d8abf542521/.factory/verify.sh
[shima-parity]: https://github.com/elgansayer/shima-sanpo/blob/b76a6112ae21f7929a5f4708b3b61d8abf542521/android/PARITY.md
[shima-transfer]: https://github.com/elgansayer/shima-sanpo/blob/b76a6112ae21f7929a5f4708b3b61d8abf542521/android/app/src/main/java/com/elgansayer/shimasanpo/ui/screens/IslandTransfer.kt
[shima-web-tests]: https://github.com/elgansayer/shima-sanpo/tree/b76a6112ae21f7929a5f4708b3b61d8abf542521/web/tests
