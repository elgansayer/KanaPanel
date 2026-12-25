# Google Play release record

| Item | Value |
|---|---|
| Store name | KanaPanel: Kana Manga Reader |
| Application ID | `app.kanapanel.reader`. Permanent since the first upload on 25 December 2026. |
| Price | Free, no ads, no purchases. A free Play app can never become paid. |
| Account type | Personal: 12 testers opted in for 14 days in a row before production |
| Console | <https://play.google.com/console/u/1/developers/5016002663460834813/app/4972255091551073103/app-dashboard> |
| Internal test | <https://play.google.com/apps/internaltest/4700935305817789270> (only the owner's two addresses) |
| Testers' group | <https://groups.google.com/g/kanapanel-testers> (anyone can join) |

## State on 25 December 2026

**Nothing has been sent to Google for review.**

- [x] 1.0.1 (10001) is live on the internal testing track.
- [x] Store listing and all app content answers are saved, including sign-in details, target audience
  and data safety. See [PLAY-CONSOLE-ANSWERS.md](PLAY-CONSOLE-ANSWERS.md).
- [x] Closed test (Alpha): all countries, the testers' group and 1.0.1 (10001) are saved.
- [ ] **Owner:** *Publishing overview > Send app for review*, when ready. This starts the closed test.
- [ ] 12 real testers join the group, opt in and stay for 14 days in a row. Then apply for production.

## Publishing a version

1. Raise the version in `package.json` and add
   `fastlane/metadata/android/en-GB/changelogs/<version code>.txt`.
2. Build as in [BUILD.md](BUILD.md), then
   `python3 mobile/tools/repack_bundle.py android/app/build/outputs/bundle/release/app-release.aab OUT.aab`.
   The contents and signature do not change; it only compresses better.
3. Install that exact file with `mobile/tools/install-bundle.sh SERIAL OUT.aab` and check it.
4. Upload it in the console: *Test and release > Internal testing > Create new release*.

**Use the console, not the Play Developer API, while changes are waiting for review.** On
25 December 2026 the API answered "Changes are sent for review automatically. The query parameter
changesNotSentForReview must not be set", so an API upload can send everything that is waiting.

The 1.0.1 bundle on Play has SHA-256
`026ca8dd00b212cbfe62ab1056be056739460746be0301445a03c32c0851285d`. A copy is in
`~/.config/kanapanel/`.

## Signing

The upload key is in `~/.config/kanapanel/`, outside the repository. **Back it up.**

Google holds the app signing keys. There are three, because Android 17 and later use a second pair
(classical and post-quantum). Google sign-in needs all of them, plus the upload key, on the Firebase
Android app. They were added on 25 December 2026.

| Key | SHA-1 |
|---|---|
| Play, up to Android 16 | `809875a7489e82e1adb69f36b9f9e797e4858c91` |
| Play, Android 17 and later, classical | `24fa5e09fcdb1a343012cfe661629f3d52c6b07c` |
| Play, Android 17 and later, post-quantum | `54c3cd37e89d0ad34930da9b1f9a5580952ecc14` |
| Upload | `933e884dd634497f62d94fa0249125b91b19ae76` |

Play protects the APKs it delivers with an installer check: a copied APK opens the Play Store
instead of the app. Test Play's own build by installing it through the test link.

The service account `play-publisher@shima-sanpo-play.iam.gserviceaccount.com` can release this app to
testing tracks and edit its store presence and policy declarations. It cannot release to production,
delete anything or manage users.

## Tested on 1.0.0 (10000)

An Android 17 emulator: reading, both layouts, My comics, saved words, fonts and artwork on the exact
bundle; adding and deleting comics, restart, offline reading, word popup, quiz, Anki export, device
speech and 200% text on earlier builds of the same version.

Not tested: Google sign-in, AI reading, cloud translation and audio, account deletion in the app, PDF
import, every theme, TalkBack, Android 8, a physical phone, sending a report email, and iOS beyond a
simulator build.

## Tested on 1.0.1 (10001)

The exact bundle on an Android 17 emulator: the empty first screen, adding a processed comic, restart,
offline reading, adding the same file twice, and refusing a file with a newer format version.
