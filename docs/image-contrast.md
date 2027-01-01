# Image contrast and inversion on the page artwork: what was measured

This note answers the research question of issue #99. It adds no behaviour: the reader code is
unchanged, no setting was added, and every filter below was injected into the page by the check
itself, on the artwork picture only. Everything here comes from `npm run test:signed-in contrast`
on 2027-01-01 and from the browser and runtime versions printed by this machine.

## What was run

- Command: `SCREENSHOTS="$PWD/docs/image-contrast" npm run test:signed-in contrast` (exit 0 on
  2027-01-01; every `ok -` step printed).
- Browser: Google Chrome 159.0.8154.112, driven by `playwright-core` at a 390x844 mobile viewport
  with `locale: 'en-GB'`.
- Node v24.15.0; OpenJDK 25.0.5.1 (the Firebase emulator).
- Local Firebase Auth and Firestore emulators and a pretend Gemini; nothing left the machine.
- The check is `tests/signed-in/contrast.mjs`. Its raw output is `docs/image-contrast/measurements.json`.

## Comics used

Both are KanaPanel's own work; no other publisher's comic was opened.

- **Colour:** `public/gallery/free-rainy-day-cat-ja`, panel 1 ("The Cat on a Rainy Day").
- **Black and white:** the same story as ink art, drawn by `mobile/store/sample-comic.mjs`
  (`drawPanels()`, 16 greys, lossless WebP). The check adds it to the copy of the gallery that
  `tests/signed-in/run.sh` makes, as `free-contrast-ink-ja`, and refuses to run inside a repository.

The two are the same drawing with different fills, so a difference between them is a difference
of colour, not of composition.

The first plan was to publish both through `data/gallery`, as `tests/signed-in/share.mjs` does.
That does not work on this machine today: `firestore.rules` does not allow the reader settings
`pageLayout` and `pageFit`, so creating the account profile is denied, the reader never becomes
"profile ready", and `/api/gallery` is never requested. `npm run test:signed-in share` fails in
the same way here. That is a separate defect; this note does not change it.

## What was measured, and how

For each comic the check opens panel 1 in the panel lightbox, presses `Zoom in` until
`lightbox-zoom-level` reads `200%`, scrolls the stage so the speech bubble is in the middle, and
then applies each filter in turn by setting the text of one `<style>` element that names only the
picture inside `lightbox-stage`.

Two crops are measured on each screenshot:

- **bubble:** the dialogue's `bbox` on the picture (the printed bubble, its outline and its text).
- **picture:** the part of the panel that is on screen at 200% in this window.

For each crop the check prints, from the lossless screenshot:

- `darkest` and `lightest`: the 1st and 99th percentile of WCAG relative luminance.
- `contrastRatio`: the WCAG ratio between those two percentiles.
- `meanChroma`, `maxChroma`, `colourfulShare`: `max(r,g,b) - min(r,g,b)`; "colourful" is above 0.1.
- `distinctColours`: colours counted in 64 levels per channel.
- `meanEdgeStep`: the mean absolute luminance step between neighbouring pixels, a proxy for how
  strongly thin strokes stand out. It is a proxy, not a legibility measure.

It also prints the picture's computed `filter`, how many other elements in the lightbox have a
filter, and the computed colours of the reader's own text.

## Measured results at 200% zoom

At 200% in a 390x844 window the picture is larger than the stage: **38.2% of the panel** was on
screen in every row below, and 98.6% (colour) and 99.5% (ink) of the bubble.

### Colour comic, `free-rainy-day-cat-ja` (bubble crop 234x236, picture crop 382x669)

| variant | CSS on the picture | bubble ratio | picture ratio | picture darkest / lightest | distinct colours | colourful share | mean edge step (bubble / picture) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| control | none | 18.42 | 18.42 | 0.007 / 1 | 1177 | 36.5% | 0.0437 / 0.0423 |
| grayscale | `grayscale(1)` | 18.42 | 18.42 | 0.007 / 1 | 59 | 0% | 0.0437 / 0.0423 |
| invert | `invert(1)` | 17.62 | 17.62 | 0 / 0.831 | 1176 | 36.5% | 0.0398 / 0.0400 |
| contrast | `contrast(1.5)` | 21 | 21 | 0 / 1 | 1490 | 36.7% | 0.0484 / 0.0529 |
| combined | `grayscale(1) invert(1) contrast(1.5)` | 21 | 21 | 0 / 1 | 64 | 0% | 0.0495 / 0.0493 |

### Black-and-white comic, `free-contrast-ink-ja` (bubble crop 202x311, picture crop 382x669)

| variant | CSS on the picture | bubble ratio | picture ratio | picture darkest / lightest | distinct colours | colourful share | mean edge step (bubble / picture) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| control | none | 18.88 | 18.88 | 0.0056 / 1 | 64 | 0% | 0.0727 / 0.1162 |
| grayscale | `grayscale(1)` | 18.88 | 18.88 | 0.0056 / 1 | 64 | 0% | 0.0727 / 0.1162 |
| invert | `invert(1)` | 18.10 | 18.10 | 0 / 0.855 | 64 | 0% | 0.0559 / 0.0817 |
| contrast | `contrast(1.5)` | 21 | 21 | 0 / 1 | 64 | 0% | 0.0749 / 0.1169 |
| combined | `grayscale(1) invert(1) contrast(1.5)` | 21 | 21 | 0 / 1 | 64 | 0% | 0.0681 / 0.0994 |

### What the numbers say

- **Grayscale does nothing to the black-and-white comic and takes the colour out of the colour
  one.** On the ink comic every number is unchanged. On the colour comic the colourful share falls
  from 36.5% to 0%, distinct colours from 1177 to 59, and the luminance range, the ratio and the
  edge step stay where they were. Grayscale changes hue, not lightness.
- **Coloured clues are what grayscale removes.** Pairing every pixel of the unfiltered picture with
  the same pixel of the grayscale picture, 49 pairs of colours of the colour comic end up within
  0.05 relative luminance of each other, and those colours cover 22.4% of the crop. Two of them:
  the pale ground `rgb(213,222,228)` and the yellow window `rgb(255,226,122)` are 114 apart in
  sRGB but their greys are 0.030 apart; the red umbrella `rgb(228,69,58)` and a dark grey
  `rgb(101,103,104)` are 139 apart in sRGB but their greys are 0.003 apart. On the ink comic the
  same count is 0, because there is no colour to lose.
- **Inversion lowers the measured contrast of black ink on white paper.** The ratio falls from
  18.88 to 18.10 on the ink comic and from 18.42 to 17.62 on the colour one, and the mean edge step
  of the ink picture falls from 0.1162 to 0.0817. The arithmetic is visible in the percentiles: the
  unfiltered ink is 0.0056 against 1 (a step of 0.994), the inverted ink is 0 against 0.855 (a step
  of 0.855). Inversion does turn the white bubble black: the middle luminance of the bubble crop
  went from 1.000 to 0.000 in both comics.
- **`contrast(1.5)` raises the ratio to the maximum 21 in both comics**, because the darkest and
  lightest pixels are pushed to pure black and pure white. It also raised the mean edge step
  (0.0423 to 0.0529 on the colour picture), and it did not remove colour.
- **The combined filter behaves like inversion plus contrast on a grey picture**: ratio 21, no
  colour, and on the ink comic a lower edge step than contrast alone (0.0994 against 0.1169).

### The reader's own text is not touched

In every variant of both comics the reader's text kept the same computed colours: the line under
the panel in the stream is `rgb(255, 255, 255)` on `rgb(0, 0, 0)` (ratio 21, 28px) and the line in
the lightbox is `rgb(255, 230, 0)` on `rgb(0, 0, 0)` (ratio 16.57, 18px). No other element in the
lightbox had a filter in any variant.

With the 200% text of `tests/signed-in/largeText.mjs` applied, the lightbox line became 36px, kept
ratio 16.57 on black, was not cut off, and its area did not scroll.

### Negative control

With nothing injected the picture's computed `filter` is `none` and no other element in the
lightbox has a filter. With a filter injected, the picture's computed `filter` equals the CSS that
was injected, the count of other filtered elements does not change, and the reader's text colours
are identical to the control's. The check also asserts that grayscale leaves at most 0.05 chroma on
the picture, so a filter that failed to reach the picture would fail the run.

## Screenshots

`docs/image-contrast/` holds one screenshot per comic and variant, plus one per comic with 200%
reader text, and the raw measurements:

- `free-rainy-day-cat-ja-{control,grayscale,invert,contrast,combined}.jpg`
- `free-contrast-ink-ja-{control,grayscale,invert,contrast,combined}.jpg`
- `free-rainy-day-cat-ja-control-bigtext.jpg`, `free-contrast-ink-ja-control-bigtext.jpg`
- `measurements.json`

They are the whole 390x844 window, saved as JPEG (quality 90) to keep the folder under 1 MB. The
numbers above were taken from the lossless screenshot before it was saved, so they are not read
back from these files.

## Not verified, and what the numbers do not prove

- **No low-vision reader was asked.** Nothing here says that a filter makes a page easier to read
  for a particular person. The numbers describe pixels; legibility is a human judgement.
- **One panel of one story, drawn by KanaPanel.** The art is flat colour with clean outlines and
  16-grey screentone. A scanned comic with paper grain, halftone or a grey cast can behave
  differently, especially under `contrast(1.5)`, which clips.
- **Only 38.2% of each panel was on screen at 200%** in this window; the picture crop is that part.
  The bubble crop is the whole bubble.
- **`contrast(1.5)` reaching 21 is clipping, not extra detail.** The percentiles are at pure black
  and pure white; mid-tones may have been pushed together.
- **`meanEdgeStep` is a proxy.** It measures how much luminance changes between neighbouring
  pixels, which is not the same as how well a thin stroke is seen.
- **The pairs reported for grayscale depend on the definitions in the check** (40 apart in sRGB,
  0.05 in relative luminance, one colour with chroma 0.1 or more, each at least 0.04% of the crop).
  They are a way of counting, not a threshold for acceptability.
- **Browsers other than Chrome 159.0.8154.112 on this Linux machine**, screen readers, and the
  Android and iOS apps were not exercised. CSS filters on an image are cheap on a desktop GPU; on a
  phone, a filter on a large picture may cost frame rate, and that was not measured.
- Nothing about the Play Store, production builds or real accounts.

## Recommendation

The measurements support a small control set, and they argue for where it should live.

**Controls.** An artwork filter is worth offering as one setting with three states plus an
off state, rather than three independent switches:

1. **Off** (today's behaviour).
2. **Greyscale.** Keeps the luminance range and the edge strength of both comics exactly as they
   are, and takes the colour away. On a black-and-white comic it changes nothing at all, so it
   should be offered as a choice and never applied by default.
3. **Inverted.** This is the one that changes the page most for a reader who needs a dark page: the
   white bubble becomes black. It slightly lowers the measured contrast of black ink on white
   paper, so it should be presented as a choice, not as "more contrast".
4. **Inverted and greyscale, with contrast raised** (the combined variant). Measured as ratio 21
   with no colour.

A single "contrast" slider was not tested beyond `contrast(1.5)`; that value already clips the
extremes on this art, so a slider needs its own measurement before it is offered.

**Where it should live.** A quick toggle in the Options window (`src/components/AccessibilityControls.tsx`,
page `'colours'`, opened through `src/components/DisplayDrawer.tsx`) is the right place for the
first step, because the reader has to be able to change it while looking at the page, and the
Options window is already where the high-contrast themes are. The per-comic preferences of #51
(`src/utils/comicPreferences.ts`, which today remembers `viewMode`, `fit` and `showTranslation`)
are the right place for the second step: a reader who wants one comic inverted and another as it is
would otherwise have to change the setting at every comic. The measurements do not decide between
them, and nothing here was implemented; the choice belongs to the implementation issue.

What the measurements do settle is that the artwork and the reader's own text can be treated
separately: the text area is drawn by the reader and was not affected by any of these filters, so
an artwork filter never has to touch the text, and the text keeps its own contrast whatever the
artwork does.

## How to repeat

```bash
SCREENSHOTS="$PWD/docs/image-contrast" npm run test:signed-in contrast
```

It needs Java 21+ and Google Chrome, runs a local Firebase emulator and a pretend Gemini, and
works on a copy of the repository, so nothing leaves the computer and the repository's own
`public/gallery` and `src/gallery.json` are not touched.
