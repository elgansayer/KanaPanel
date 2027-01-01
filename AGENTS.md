# KanaPanel — Agent Guide

KanaPanel is an open-source, accessibility-first reader and study tool for comics in any language, for low-vision readers and language learners.

## Complete the task and pull request

- Work autonomously through every requirement, including implementation, testing, publication and independent
  review. Push the task branch and open a normal pull request as soon as the first commit exists. Open it even
  when checks are pending or failing and continue in the same pull request through verification.
- Plans, partial results, and passing intermediate checks are milestones. Diagnose failures, retry or resolve
  them, monitor GitHub checks, address review findings and merge conflicts, and keep working on independent
  requirements when one area is blocked. Preserve worktree, authentication, privacy, consent, test integrity,
  approval and release safeguards.
- Keep a checklist that distinguishes implemented, tested, reviewed and outstanding work. Push fixes and rerun
  the affected checks on the final revision. Verify that the remote branch and pull request head match the
  final local commit and record exact verification results in the pull request. Merge only when authorized and
  all applicable gates pass.
- Stop when the work is complete, the operator asks you to stop, or a genuine blocker prevents further progress
  after independent work and recovery options are exhausted. Record the blocker, evidence, tested revision and
  exact remaining action in the pull request and report them to the operator. Claim completion only for work
  supported by evidence.

## Checks

The project defines three checks in `package.json`:

- `npm test` — unit tests (`tsx --test`)
- `npm run lint` — TypeScript type check (`tsc --noEmit`)
- `npm run build` — production Vite build

`.factory/verify.sh` is the merge gate every change must pass before merge. It runs the three commands above from the repository root (installing dependencies with `npm install` if `node_modules` is absent) and exits non-zero on any failure.

```bash
./.factory/verify.sh
```

`npm run test:signed-in` tests sign-in, account sync and AI conversion in a real browser, with a local
Firebase emulator, a pretend Gemini and a pretend Stripe. It needs Java 21+ and Google Chrome. Run it after changing
sign-in, `firestore.rules`, saving to the account, credits or Panel Lab.

`npm run test:site` opens the production build with its service worker. Run it after changing `server.ts` routes,
`site/`, `vite.config.ts` or `src/utils/appUpdate.ts`. It also runs before every release.

`npm run test:android` uses the real app in Android 15 and 17 emulators. `npm run store:pictures` and
`npm run store:video` make the Google Play pictures and the videos the same way. Run them after changing how
the app looks. All use KanaPanel's own comic from `mobile/store/sample-comic.mjs`; never show somebody else's.

The free comics in `public/gallery/` and their list `src/gallery.json` are made by `npm run gallery` from the words in
`mobile/art/gallery-stories.mjs`; never edit them by hand. A line of a comic without `lang` is Japanese, and one without
a translation in the reader's language gets it from `src/utils/translateClient.ts`. Test new screens with Thai and Arabic.
KanaPanel is for comics in every language, so no text or option may treat Japanese as the usual case. `src/utils/letters.ts`
has the letters that each language can be shown in (kana, pinyin, zhuyin, Hangul, Latin letters), and `shownLine()` in
`src/utils/comicLine.ts` writes a line in them. `src/utils/languages.ts` has the languages with menus, and more for comics only.

Every text that a reader sees is written in English in the code, inside `t('…')`, `plural(…)` or `rich(…)`
(`src/i18n/`), or inside `{{…}}` in `site/index.html`. After adding or changing one, run `npm run menus`: it
translates the new texts into all languages with KanaPanel's own Gemini key, into `public/menus/` and
`site/text/`, for a few cents. `npm test` fails while a translation is missing. Values such as `{language}`
are names in their basic form, so write the sentence so that they need no ending. Legal text stays English, in
`EnglishText`. Use `ms-`, `me-`, `start-`, `end-` and `text-start` instead of left and right, because Arabic menus
run from right to left. `npm run test:signed-in menus` opens every screen in several languages with 200% text.

The front page is `site/` and the reader is at `/app`. Each screen has its own address (`src/utils/appView.ts`), which the service
worker must also know (`navigateFallbackAllowlist`). `src/website/` holds what only the website has: its font, yellow
accent and text sizes. Shared buttons use the `button` and `button-main` classes from `src/index.css`. The website works only for signed-in readers. In `server.ts`, every `/api` and `/data` route after the
"needs a signed-in user" line is closed to visitors, so add new routes below it.

Administrators see every uploaded comic at `/admin` and in the app (`src/components/AdminView.tsx`, only in English). Who they
are is in the Firestore collection `admins`; `deploy/README.md` explains owners. Only administrators see comics from
publishers' links in the app, because of the rules of Google Play. Run `npm run test:signed-in admin` after changing this.

## Error reports, usage counts and problem reports

`src/utils/improve.ts` sends them to PostHog in the EU, and only after the reader says yes to that choice. Use
`reportError` and `count` from there, never PostHog itself. `src/utils/improveRules.ts` decides what may be in them: no
comics, words, titles, file names, addresses, searches, names or IDs. If something new is sent, change both privacy policies
(`docs/privacy/index.html`, `src/utils/legalPages.ts`) and the Play answers first. Run `npm run test:signed-in improve`
after changing any of it. `npm run reports` prints what arrived as plain text. A confirmed bug goes to GitHub by hand and without the reader's own words, because issues are public.

## Android and iOS apps

`npm run sync:mobile` builds the store edition and copies it into `android/` and `ios/`. Read
`mobile/docs/BUILD.md` before changing `src/native/`, `android/`, `ios/` or `vite.config.ts`. If you
add a permission, SDK or network call, also update `docs/privacy/index.html` and the Play answers in
`mobile/docs/PLAY-CONSOLE-ANSWERS.md`.
