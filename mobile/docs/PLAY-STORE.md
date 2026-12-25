# Google Play release record

| Item | Value |
|---|---|
| Store name | KanaPanel: Kana Manga Reader |
| Application ID | `app.kanapanel.reader`. Permanent since the first upload on 25 December 2026. |
| Price | Free, no ads, no purchases. A free Play app can never become paid. |
| Account type | Personal: 12 testers opted in for 14 days in a row before production |
| Console | <https://play.google.com/console/u/1/developers/5016002663460834813/app/4972255091551073103/app-dashboard> |
| Internal test | <https://play.google.com/apps/internaltest/4700935305817789270> (only the owner's two addresses) |
| Testers' group | `kanapanel-testers@googlegroups.com`, planned address, **not created yet** |

## State on 25 December 2026

**Nothing has been sent to Google for review.**

- [x] 1.0.0 (10000) is live on the internal testing track.
- [x] Store listing, content rating, privacy policy, ads, health, financial, government and
  advertising ID answers are saved. See [PLAY-CONSOLE-ANSWERS.md](PLAY-CONSOLE-ANSWERS.md).
- [x] Closed test (Alpha): all countries saved, 1.0.0 (10000) saved as a draft release.
- [ ] **Owner:** test Google account in *Sign-in details*. This unlocks target audience, which
  unlocks the final Save of data safety. Setup is 8 of 11 tasks until then.
- [ ] **Owner:** the CAPTCHA that creates the Google Group. Settings: anyone on the web can find it,
  anyone can join, only owners can view conversations, post and see members. Then add the group's
  address under *Closed testing > Testers*.
- [ ] After those two: open the closed test's draft release, press *Next*, then *Save*. It joins the
  list in *Publishing overview*. Saving does not send it.
- [ ] **Owner:** *Publishing overview > Send app for review*, when ready.
- [ ] 12 real testers for 14 days, then apply for production.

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

The bundle on Play has SHA-256
`50f7475ed6fb1469343f0ca8c64e6c61abe0e1d0d75a6c37b209069077429193`. A copy is in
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
