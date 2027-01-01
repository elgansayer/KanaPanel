# Selectable comic text: what was tested

This note records what was observed for the "Text you can select" view on 2027-01-01. It
adds no behaviour; the reader code is unchanged. Everything below comes from the
signed-in browser check and from `google-chrome --version` on this machine.

## What was run

- Command: `npm run test:signed-in selectable` (exit 0 on 2027-01-01; all `ok -` steps printed).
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
- The real `show-selectableText` switch in the Options window (`options-text` page) takes
  keyboard focus and Space turns it on, keeping the focus; it adds a selectable paragraph
  to each reader line.
- The Japanese line is one text node with no element children, `lang="ja"`, `dir="ltr"`,
  `user-select: text`, visible, and the page's copy of the selection is `ここにはない。`
  exactly.
- Tab moves between adjacent KanaPanel word buttons, Enter opens `inspection-window`,
  Escape closes it, the Save button still adds the word to the island, and the Listen and
  Translate buttons are still shown.
- KanaPanel's tokens for the Japanese line are `は` and `ない` separately; the selectable
  paragraph contains `はない` as one joined substring. No dictionary extension performed a
  lookup.
- The Arabic line is one text node with no element children, `lang="ar"`, `dir="rtl"`,
  `user-select: text`, visible, and the page's copy of the selection is `أوه، إنها تمطر.`
  in logical order.
- With the 200% text CSS applied by `tests/signed-in/largeText.mjs`, nothing is cut off or
  outside the screen with selectable lines on.
- Escape closed the Options window and word inspection when the check pressed it.
- The Arabic and 200% results are observed in the same unmodified command: it waits 3 s
  after changing the setting before the full page load to the Arabic comic, because the
  account settings sync is debounced by 1.5 s (the same wait `tests/signed-in/menus.mjs`
  uses). Without that wait, the reload replaced the unsaved choice with the account's old
  `selectableText: false`.

## Not verified

- Any real browser extension lookup, including Yomitan.
- Screen readers: NVDA, JAWS, VoiceOver, TalkBack.
- Tab navigation into the selectable paragraph itself (it is not focusable; the check only
  tabs between the word buttons and operates the setting switch with Space).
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
