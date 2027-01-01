# OCR cost and accessibility

Production logs include process-wide usage totals after each 15-minute interval in which the figures changed. They contain model and feature names, source of payment, token counts, failed attempts, model fallbacks and cache counts. Keys, text, comic identifiers and account identifiers are excluded. Counts start over when the process restarts. Sum usage across instances using changes between reports from the same process. The USD estimates use the [standard paid-tier rates](https://aistudio.google.com/docs/pricing) checked on January 1, 2027. Compare them with billing before using them as a budget.

`ocr100PageEstimatedUsd` scales the reported server-key cost to 100 unique pages that completed in their own conversion jobs. It includes reported spend from failed parsing or model fallback attempts. Reader-key calls, cached pages, identical copies sharing an in-progress read and blank pages are excluded from the estimate. `ocrPageRetries` counts when the server tried reading a page again. The individual model rows count fallbacks within those attempts separately. Identical input images share one request per attempt in a job. Successful readings can also be reused for the same account, language and OCR prompt revision. Pages whose decoded pixels are uniformly at the same black or white extreme keep their position in the finished comic and skip model processing. No page is skipped on local OCR confidence.

## Discounted gallery experiment

Google's [Batch API](https://aistudio.google.com/docs/batch-api) advertises half the standard cost and targets completion within 24 hours. The API uses GenerateContent, so this experiment adapts the existing prompt and output schema to that format. The command accepts up to eight different bundled KanaPanel gallery editions and caps the inline request at 16 MB. It only reads bundled pages, and it does not modify the gallery or use reader credits.

```sh
npm run ocr:gallery-batch -- plan en free-cat-clock-en free-cat-clock-ar
npm run ocr:gallery-batch -- submit en free-cat-clock-en free-cat-clock-ar
npm run ocr:gallery-batch -- status <id>
```

`plan` prepares the request locally without credentials. Set `GEMINI_API_KEY` for `submit` and `status`. Only `submit` initiates paid processing. `status` returns the job state and, when available, the parsed page results and provider usage. Keep the receipts under `~/.cache/kanapanel/gallery-ocr-batches` through the experiment. If a submission fails before returning a job name, look up the display name printed by `status` in the provider project. Creation is non-idempotent, so the command blocks resubmission of that identical request.

A reader batch feature needs durable jobs with authenticated ownership checks, staged-page cleanup on expiry and account deletion, and reconciliation of uncertain submissions. A credit must be reserved once and either settled against a published comic or refunded once when conversion fails. The current synchronous upload releases temporary pages and settles credits before returning. Keep reader-provided keys out of job records and use page-level outcomes to offer retry for failed pages only.

## Local benchmark

Run `npm run ocr:benchmark` with Tesseract and its `eng`, `jpn`, `jpn_vert`, `tha` and `ara` trained data installed. Point `TESSDATA_PREFIX` at the trained data directory when needed. Optional arguments select bundled gallery editions in those four languages. The command measures panel matching at intersection-over-union of 0.5, reading order, and character error rate on the complete page and on known bubble crops. It removes whitespace and punctuation from the OCR comparison while keeping letters, marks and digits.

One run used Tesseract 5.5.0 and [tessdata_fast at 88169441a5](https://github.com/tesseract-ocr/tessdata_fast/tree/88169441a5a6de8aa40939d709b3db1ab4270774) on four editions of Momo's Clock. The existing panel detector matched all five panels in order in each edition. The trusted bubble crops approximate what the recognizer could achieve with already-correct text boxes.

| Edition | Full-page character error | Known bubble crop character error |
| --- | ---: | ---: |
| English | 83.6% | 0.0% |
| Japanese | 84.6% | 65.4% |
| Thai | 90.9% | 100.0% |
| Arabic | 90.6% | 58.5% |

This is one authored layout across four languages. It does not measure accuracy on scanned comics, dense captions or mixed-script pages. Text quality was too variable to replace cloud OCR. Before promoting a local path, compare it against the cloud conversion on representative owned pages for each enabled language. Measure missing dialogue, transcription and panel order, and verify that speaker assignment, readings and speech still work end to end.
