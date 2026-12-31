# Segmentation quality of `lineWords()`

This note records what `lineWords()` in `src/utils/comicLine.ts` returns today for one
Thai, one Arabic and one Japanese line, before any word counting is built on top of it.
It changes nothing: `lineWords`, `wordsWithoutSpaces` and `src/utils/japaneseLanguage.ts`
are untouched. The probe that captures these lists is
`src/utils/segmentationQuality.test.ts`.

## Thai

Fixture: `หนาวใช่ไหม กลับบ้านกันเถอะ!` with `spaced_kana`
`หนาว ใช่ไหม กลับบ้าน กันเถอะ!` (`lang` `th`).

Branch: `th` is written without spaces, so `wordsWithoutSpaces` uses the AI's
`spaced_kana` when it differs from the text and removes to the same bare text; otherwise
it falls back to `Intl.Segmenter`. The AI-spaced path splits on spaces, then
`WORD_IN_PUNCTUATION` separates out the trailing `!`.

Token list (surface / kana / isPunctuation / spaceAfter):

- `หนาว` / `หนาว` / false / false
- `ใช่ไหม` / `ใช่ไหม` / false / true
- `กลับบ้าน` / `กลับบ้าน` / false / false
- `กันเถอะ` / `กันเถอะ` / false / false
- `!` / `!` / true / false

On the `Intl.Segmenter` fallback (`ฉันหิว` with `spaced_kana` equal to the text) the
current Node build returns `ฉัน` and `หิว`; the test asserts only that the non-punctuation
kana joins back to the text without spaces, because ICU data can differ between builds.

Stable enough to count as vocabulary: **conditional**. The AI-spaced path gives whole
words, but the device fallback depends on ICU data and on whether the AI's spacing matched
the printed text, so the same line can split differently on another build.

## Arabic

Fixture: `أين قبعتي؟` (`lang` `ar`, `spaced_kana` the same text).

Branch: `ar` is not in `NO_WORD_SPACES`, so `wordsOf` splits on whitespace and then
`WORD_IN_PUNCTUATION` splits off the trailing `؟`.

Token list:

- `أين` / `أين` / false / true
- `قبعتي` / `قبعتي` / false / false
- `؟` / `؟` / true / false

Stable enough to count as vocabulary: **no**. Arabic is split on whitespace only, so
clitics and attached particles stay on the whitespace token (here `قبعتي` stays whole),
and any punctuation is removed as a separate token rather than normalized.

## Japanese

Fixture: `猫です。` with `spaced_kana` `ねこ です。` (`lang` `ja`).

Branch: `language === JAPANESE`, so `lineWords` calls `resolveDialogueTokens`, which
normalizes the spaced kana and may replace `surface` with a dictionary kanji from
`lookupWordGloss` and add `romaji`.

Token list:

- `ねこ` / `ねこ` / false / true
- `です。` / `です。` / false / false

Stable enough to count as vocabulary: **conditional**. The dictionary lookup can turn a
kana surface into kanji, while punctuation stays attached inside a non-punctuation token
(`です。`) and morphological healing merges change where word boundaries fall.
