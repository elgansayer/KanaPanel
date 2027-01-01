# Selectable comic text: what was tested

This note records what was observed for the "Text you can select" view on 2027-01-01. It
adds no behaviour; the reader code is unchanged. Everything below comes from the
signed-in browser check and from `google-chrome --version` on this machine.

## What was run

- Command: `npm run test:signed-in selectable` (five runs; see "Known issue in the check").
- Browser: Google Chrome 159.0.8154.112, driven by `playwright-core` at a 390x844 mobile
  viewport with `locale: 'en-GB'`.
- Node v24.15.0; OpenJDK 25.0.5.1 (the Firebase emulator).
- Local Firebase Auth and Firestore emulators and a pretend Gemini; nothing left the
  machine.
- **No browser extension was installed** in this run (no Yomitan or any other).

## Comics and lines used

Both are KanaPanel's own free gallery comics, read from `public/gallery/*/chapter.json`.

- `free-lost-hat-ja`, panel `free-lost-hat-ja_p2`, Text 1: `ここにはない。` (`lang="ja"`,
  `dir="ltr"`).
- `free-rainy-day-cat-ar`, panel `free-rainy-day-cat-ar_p1`, Text 1: `أوه، إنها تمطر.`
  (`lang="ar"`, `dir="rtl"`).

## Observed results

- Before the setting is turned on, no `dialogue-selectable` paragraph is in the reader.
- Turning on the real `show-selectableText` switch in the Options window (`options-text`
  page) adds a selectable paragraph to each reader line.
- The Japanese line is one text node with no element children, `lang="ja"`, `dir="ltr"`,
  `user-select: text`, visible, and the page's copy of the selection is `ここにはない。`
  exactly.
- KanaPanel's own word buttons still open `inspection-window`, Escape closes it, and the
  Listen and Translate buttons are still shown.
- KanaPanel's tokens for the Japanese line are `は` and `ない` separately; the selectable
  paragraph contains `はない` as one joined substring. No dictionary extension performed a
  lookup.
- The Arabic line is one text node with no element children, `lang="ar"`, `dir="rtl"`,
  `user-select: text`, visible, and the page's copy of the selection is `أوه، إنها تمطر.`
  in logical order.
- With the 200% text CSS applied by `tests/signed-in/largeText.mjs`, nothing is cut off or
  outside the screen with selectable lines on.
- Escape closed the Options window and word inspection when the check pressed it.
- The Arabic and 200% results were observed in a rerun that added a 2.5 s pause after the
  switch (see below); the unmodified command stopped before them here.

## Known issue in the check

On this machine `npm run test:signed-in selectable` stopped in all five runs at the Arabic
step with `AssertionError: the line has one selectable paragraph` (`0 !== 1`). The check
reloads the page after turning the setting on; the signed-in settings sync is debounced by
1.5 s, and on reload the profile's saved settings (still `selectableText: false`) replace
the local setting, so the Arabic line has no selectable paragraph. Adding a 2.5 s pause
after turning the setting on in a temporary copy of the check let the sync finish, and all
seven `ok -` steps passed. The repository's check was not changed by this note.

## Not verified

- Any real browser extension lookup, including Yomitan.
- Screen readers: NVDA, JAWS, VoiceOver, TalkBack.
- Tab keyboard navigation into or through the selectable paragraph (only Escape was
  exercised).
- Browsers other than Chrome 159.0.8154.112 on this Linux machine; Firefox, Safari, iOS and
  Android.
- Thai text (only Japanese and Arabic were exercised).
- Anything about the Play Store, production builds or real accounts.

## How to repeat

```bash
npm run test:signed-in selectable
```

It needs Java 21+ and Google Chrome. It runs a local Firebase emulator and a pretend
Gemini, so nothing leaves the computer.
