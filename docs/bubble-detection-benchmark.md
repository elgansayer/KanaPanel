# Speech-bubble and caption detection benchmark (#215)

This benchmark generates an owned, redistributable multi-layout comic corpus split into separate `tuning` (1 page) and `evaluation` (7 pages) subsets under `~/.cache/kanapanel-bubble-benchmark/`.

## Layouts covered (evaluation split)

| Fixture | Layout | Script | Direction | Regions |
| --- | --- | --- | --- | --- |
| `eval-rtl-vertical-ja` | `rtl-vertical` | `ja` | `vertical` | 3 |
| `eval-ltr-horizontal-en` | `ltr-horizontal` | `en` | `horizontal` | 3 |
| `eval-overlapping-bubbles` | `overlapping-bubbles` | `en` | `horizontal` | 2 |
| `eval-borderless-text` | `borderless-text` | `es` | `horizontal` | 2 |
| `eval-narration-caption` | `narration-caption` | `en` | `horizontal` | 2 |
| `eval-text-outside-bubble` | `text-outside-bubble` | `en` | `horizontal` | 2 |
| `eval-low-contrast` | `low-contrast` | `en` | `horizontal` | 2 |

## Reproduce

```sh
npx tsx --test scripts/bubbleDetectionMetrics.test.ts
npx tsx scripts/benchmark-bubble-detection.mjs
```

## Measured baseline (ordering and geometry harness, IoU threshold 0.5)

Default execution evaluates KanaPanel's `buildLocalOcrChapter` bbox normalization and reading-order sorting against shuffled ground-truth detections (no cloud or downloaded OCR models required):

| Subset | Pages | Precision | Recall | Missed text | Truncation | Order accuracy | CER | Mean ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Evaluation overall | 7 | 1.0 | 1.0 | 0.0 | 0.0 | 1.0 | 0.0 | 7.20 |
| `ja` (`rtl-vertical`) | 1 | 1.0 | 1.0 | 0.0 | 0.0 | 1.0 | 0.0 | 13.73 |
| `en` (5 layouts) | 5 | 1.0 | 1.0 | 0.0 | 0.0 | 1.0 | 0.0 | 6.12 |
| `es` (`borderless-text`) | 1 | 1.0 | 1.0 | 0.0 | 0.0 | 1.0 | 0.0 | 6.05 |

## Scope and limitations

- The default run verifies the metric harness and KanaPanel's reading-order/geometry sorting only; it does **not** measure live OCR text-detector recall or recognition accuracy on real comics.
- Live recognizer comparison against Tesseract.js / PaddleOCR / ground-truth crops requires downloaded language models (and separate handwritten/real-world artwork fixtures) and should be recorded separately when those models are evaluated.
- Keep `tuning` fixtures separate from `evaluation` fixtures when adjusting box merging, vertical column clustering, or full-page recovery thresholds in #167/#186.
