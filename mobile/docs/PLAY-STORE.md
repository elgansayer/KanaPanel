# Google Play release record

| Item | Value |
|---|---|
| Store name | KanaPanel: Comic Manga Reader (KanaPanel: Kana Manga Reader before 1.3.0) |
| Application ID | `app.kanapanel.reader`. Permanent since the first upload on 25 December 2026. |
| Price | Free, no ads, nothing for sale. Only 1.2.0 to 1.4.0 could sell packs of AI conversions; see below. A free Play app can never become paid. |
| Account type | Personal: 12 testers opted in for 14 days in a row before production |
| Console | <https://play.google.com/console/u/1/developers/5016002663460834813/app/4972255091551073103/app-dashboard> |
| Internal test | <https://play.google.com/apps/internaltest/4700935305817789270> (only the owner's two addresses) |
| Testers' group | <https://groups.google.com/g/kanapanel-testers> (anyone can join) |

## State on 29 December 2026

**1.5.0 (10500) is live on the closed test (Alpha)**, for all countries, with the testers' group and TesterBee's group.
Internal testing has 1.6.0 (10600). The 14 days of the closed test run from 27 December 2026 to
10 January 2027.

A new version on the closed test does not start the 14 days again: Google counts how long testers stay opted in.
What would hurt is a tester who opts out, or changing the testers' lists or removing the track. Do not do that before
10 January 2027, and do not apply for production before then.

While a content rating or data safety change waits, the console switches *Save for later* off, so all waiting
changes can only be sent together.

- [x] Google published 1.2.0 on the closed test, with its store text, content rating and data safety answers.
- [x] Google published 1.5.0 (10500), which sells nothing, on the closed test on 28 December 2026, with the new store name,
      texts, pictures, data safety answers and content rating.
- [x] 1.6.0 (10600), with the Administration screen, is on internal testing since 29 December 2026. Only the owner is in
      that group.
- [ ] 1.6.0 for the closed test needs the owner's word. Before sending it, change the answers in
      [PLAY-CONSOLE-ANSWERS.md](PLAY-CONSOLE-ANSWERS.md), "For version 1.6.0".
- [ ] 12 testers stay opted in for 14 days in a row. Then apply for production.

## Selling in the app ended on 28 December 2026

Google shows the postal address of everybody who sells in an app, and the owner does not want that. Nobody had bought a
pack through Google Play. From 1.5.0 the app has no payment code and no billing permission. The server no longer
offers packs to the older versions, so testers with 1.2.0 cannot buy either. Packs stay on the website and work in the app.

The four one-time products are inactive since that day. Left over, to be removed: the service account `kanapanel-play-server` in the
Google Cloud project named KanaPanel with its access in Play Console, and `GOOGLE_PLAY_SERVICE_ACCOUNT` in `app.env` on the
server, which nothing reads now.

## Publishing a version

1. Raise the version in `package.json` and add
   `fastlane/metadata/android/en-GB/changelogs/<version code>.txt`.
2. Build as in [BUILD.md](BUILD.md), then
   `python3 mobile/tools/repack_bundle.py android/app/build/outputs/bundle/release/app-release.aab OUT.aab`.
   The contents and signature do not change; it only compresses better.
3. Test that exact file: make one APK from it with `bundletool build-apks --mode=universal`, signed with the
   upload key, and run `npm run test:android -- 35 universal.apk`. The Android 17 emulator image has the
   Play Store and does not let a test into a release build, so test the debug build there.
4. Upload it in the console: *Test and release > Internal testing > Create new release*.
5. New pictures: `npm run store:pictures` and `npm run store:video -- --out <dir>` (or set `KANAPANEL_STORE_OUTPUT`; defaults to `site/`).
   The vertical video (`app.mp4`), poster (`app-video.webp`), wide promo video (`kanapanel-promo.mp4`), and intermediates stay inside
   that output directory and will not touch `~/kanapanel-promo.mp4`. Set `KANAPANEL_PROMO_OUTPUT` to write the wide video elsewhere;
   replacing an existing file outside the output directory requires `--overwrite` or `KANAPANEL_PROMO_OVERWRITE=1`. The console puts several uploads in
   the order in which they finish, so upload them, then select them in order in the asset library and attach.

**Use the console, not the Play Developer API, while changes are waiting for review.** On
25 December 2026 the API answered "Changes are sent for review automatically. The query parameter
changesNotSentForReview must not be set", so an API upload can send everything that is waiting.

| Bundle | SHA-256 |
|---|---|
| 1.0.1 (10001) | `026ca8dd00b212cbfe62ab1056be056739460746be0301445a03c32c0851285d` |
| 1.1.0 (10100), on Play | `44b54c24125d1a1ab1b0fa3a6affda485550857b7ae3dfdd7ad6c4870c98277c` |
| 1.2.0 (10200), on Play | `29f3d48a2d1709c7f1a10fcda5063c0d6abbf1d9726409ae8a5b227ebb6c2de8` |
| 1.3.0 (10300) | `82cd5452212e8f022a2cc1553880fae0fa3eaef1f930fe3fc959695f4b1e6852` |
| 1.4.0 (10400) | `d16d7683472cdea8c43c00b6e9aa319d7bbd6ca5cec91ebece1b0b4767ac5669` |
| 1.5.0 (10500) | `45f7118e4378c193bf680323297e88edb9ee8d1b83bac8830dac1a9603a92694` |
| 1.6.0 (10600) | `f59d4fee9f03a3d8776d74fcef8d2e2c6acf87c2eec224dfcc416b11056b6861` |

Copies are in `~/.config/kanapanel/`.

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

## Tested on 1.1.0 (10100)

The exact bundle, as one APK, with `npm run test:android` on an Android 15 emulator: a new install, a
damaged comic, adding and reading a comic with real touches, saving a word, the back button, a restart
without internet, turning the phone, 200% text, and no crashes. The debug build passed the
same test on Android 17 before the last change, which hides comics from publishers' links.

`npm run test:signed-in` in Chrome, with a local Firebase and a pretend Gemini: sign-in, sync, AI reading,
credits, the reader's own key, reporting a translation, deleting an account, and that the app does not list
comics from publishers' links.

Not tested: Google sign-in and account deletion in the installed app, moving a guest's comics into an
account on a phone, real AI reading in the app, the phone's own AI, TalkBack, Android 8 to 14, and iOS.

## Tested on 1.3.0 (10300)

`npm run test:android` with the debug build on Android 15 and 17: as for 1.1.0, and a free Thai comic that is found by
its language, opens without internet and is still open after a restart.
The exact bundle, as one APK, passed the same test on Android 15.

`npm run test:signed-in` in Chrome, with a local Firebase and a pretend Gemini: also a Thai reader with an Arabic
comic, and the app's free comics for a reader without an account.

With the real Gemini, `gemini-helium` read eight pages in Thai, Bangla, Arabic, Japanese, French, Chinese and one with
five languages: all 40 lines, their languages and their directions were right. The pages were KanaPanel's own,
with printed letters. Handwritten letters and real books were not tried.

Not tested: the phone's own translator for the new languages on a real phone, voices for languages that are not
installed, TalkBack, and iOS.

## Tested on 1.4.0 (10400)

`npm run test:android` with the debug build on Android 15 and 17: as for 1.3.0, and a new install on a Thai and on an
Arabic phone with 200% text and without internet. Menus are in that language, a free comic opens, its words can be shown in
Latin letters, and Back goes from a page of the options to their menu.
The exact bundle, as one APK, passed the same test on Android 15.

`npm run test:signed-in menus` opened every screen in all 134 languages of the menus with 200% text: nothing is cut off and
no English is left, except names. The same comic was shown in kana, kanji, rōmaji, Chinese characters, pinyin, zhuyin, Hangul,
Thai, Arabic and Latin letters.

With the real Gemini, `gemini-helium` read 56 lines in Arabic, Bangla, Hindi, Japanese, Korean, Thai and Chinese, and gave one
sound for each word in every line. The other languages were not tried with real pages.

The menus are translated by AI. Nobody who speaks these languages has read them yet. The less common a language is, the more
mistakes there may be; *Menus in English* in the options is there for that.

Not tested: as for 1.3.0.

## Tested on 1.5.0 (10500)

`npm run test:android` with the debug build on Android 15 and 17: as for 1.4.0. The exact bundle, as one APK, passed the
same test on Android 15. Neither build has Google's payment library or the billing permission.

`npm run test:signed-in`: a reader without conversions is told in words, also with 200% text, that the website sells more,
and the app shows no link and no price.

Not tested: as for 1.3.0.

## Tested on 1.6.0 (10600)

`npm run test:android`: the exact bundle, as one APK, on Android 15, and the debug build on Android 17. The first run on
Android 17 stopped at the free Thai comic, because the list was drawn again just before the tap; the second run passed.

`npm run test:signed-in`: with the app's web part, an administrator opens the Administration screen, sees an upload with its
pictures, and sees link comics under My comics. After the rights are taken away, both are gone. A normal reader sees neither.

Not tested: as for 1.3.0, and the Administration screen on a real phone with a real Google account.
