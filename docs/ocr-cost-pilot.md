# OCR cost and accessibility

Production logs include process-wide usage totals after each 15-minute interval in which the figures changed. They contain model and feature names, source of payment, token counts, failed attempts, fallbacks and cache counts. Keys, text, comic identifiers and account identifiers are excluded. Counts start over when the process restarts. Sum usage across instances using changes between reports from the same process. The USD estimates use the [standard paid-tier rates](https://aistudio.google.com/docs/pricing) checked on January 1, 2027. Compare them with billing before using them as a budget.

Each model and feature row reports `pricedAttempts` and `reportedUsd` for server-key requests with known rates and usage. `estimatedUsd` requires a price for every attempt in that row. A request that fails before returning usage still counts as an attempt, and its cost stays unknown. Reader-key requests report usage counts only. `fallbackAttempts` counts attempts on an alternate model, and `fallbacks` counts alternatives such as browser speech and the switch from OCR text correction to page images. Model call and retry counts cover calls made by KanaPanel. The Gemini SDK handles its own HTTP retries and reports combined token usage for successful automatic continuations.

The administrator's 30-day AI cost report at `/api/admin/ai-costs` includes background OCR in its daily spend and priced or unpriced attempt totals. That lane uses Gemini Helium in Batch API mode, with discounted rates. `batchSavingsUsd` gives its estimated discount relative to standard rates. Background batch results stay separate from the synchronous model rows and 100-page calculation in the logs.

## 100-page OCR baseline

`ocr100PageEstimatedUsd` is 100 times the known server-key OCR spend divided by `ocrUniquePagesCompleted`. Spend includes failed parsing, page retries and model fallbacks when their usage is known. The page count excludes reader-key calls, cached pages, identical copies sharing an in-progress read and blank pages. If some costs are unknown, `ocr100PageReportedUsd` still shows the scaled portion covered by known costs, and the complete estimate stays empty. `ocrPageRetries` counts when the server tried reading a page again. The individual model rows count model fallbacks within those attempts separately.

For a reproducible reference, use the four-page Gemini 3.5 Flash-Lite pilot below. It returned four pages at a reported $0.01102. Scaling that sample assumes 100 uncached pages with the same token use per page and no retries or fallbacks. It covers the page OCR calls. Other services such as speech are tracked in their own rows.

```sh
node -e 'console.log((100 * 0.01102 / 4).toFixed(4))'
```

This gives **$0.2755 per 100 pages**. Use the benchmark command below to repeat the measurement on the bundled pages with a Gemini API key.

Identical input images share one request per attempt in a job. Successful readings can also be reused for the same account, language and OCR prompt revision. Pages whose decoded pixels are uniformly at the same black or white extreme keep their position in the finished comic and skip model processing. No page is skipped on local OCR confidence.

## Discounted gallery experiment

Google's [Batch API](https://aistudio.google.com/docs/batch-api) advertises half the standard cost and targets completion within 24 hours. The API uses GenerateContent, so this experiment adapts the existing prompt and output schema to that format. The command accepts up to eight different bundled KanaPanel gallery editions and caps the inline request at 16 MB. It only reads bundled pages, and it does not modify the gallery or use reader credits.

```sh
npm run ocr:gallery-batch -- plan en free-cat-clock-en free-cat-clock-ar
npm run ocr:gallery-batch -- submit en free-cat-clock-en free-cat-clock-ar
npm run ocr:gallery-batch -- status <id>
```

`plan` prepares the request locally without credentials. Set `GEMINI_API_KEY` for `submit` and `status`. Only `submit` initiates paid processing. `status` returns the job state and, when available, the parsed page results and provider usage. Keep the receipts under `~/.cache/kanapanel/gallery-ocr-batches` through the experiment. If a submission fails before returning a job name, look up the display name printed by `status` in the provider project. Creation is non-idempotent, so the command blocks resubmission of that identical request.

## Reader background conversion

Reader background conversion is implemented behind `KANAPANEL_BACKGROUND_OCR=1` and uses the server Gemini key, so it is unavailable when a reader supplies their own key. It accepts raw page-image uploads of up to 24 pages, resizes them to 1000-pixel-wide JPEGs inside the provider's inline request limit, and prepares one Gemini Batch request with the same page-reading prompt, response schema and thinking level as the foreground conversion. PDFs are not supported.

Durable job receipts under `data/private/background-ocr/` hold the owner, account, quoted price, phase, page count and reviewed comic metadata, but no reader keys or provider credentials. Staged pages and receipts are removed when a job finishes, is dismissed, expires or the account is deleted, and completed comics remain available for private import until claimed or deleted. Uncertain provider submissions are looked up by their unique display name before any retry; the same directory must be mounted across app restarts and only one app instance may run, as with the credit ledger.

A background conversion reserves one credit (the free conversion or a paid credit) or a reward once, before submission, and the UI checks that the quoted price still matches before accepting the upload. A completed conversion that cost a free or paid credit awards one free background conversion for the next eligible background job. Failed, expired, cancelled or deleted jobs refund the hold once; a Stripe dispute that is open at completion consumes the credit and skips the reward, and a later dispute win restores any unused purchase credits without adding a reward. Page-level failures are recorded so the existing free retries can read those pages again. The pilot is default off and remains off until the live provider validation in #213 checks delivery, billing and reward behavior.

## Selective local OCR and safe fallback

Raw page images selected through the general upload picker use Smart mode automatically when the reader is signed in and online, unless they chose another mode. Smart reads pages on the device with browser Tesseract.js or the platform native recognizer, retries up to eight low-confidence regions per page locally at 2x resolution, and never calls a cloud service during that pass. Confident local lines stay in the comic. Three separate, unchecked options allow sending only pages with no recognized text, pages with unclear text, or text-only corrections for unclear lines that have at least two nearby clear lines. The selected-pages request sends only the pages or lines needed, merges AI lines without duplicating confident local text or geometry, and keeps confident local lines. One selected-pages request uses one conversion; a request that performs no model call is refunded, and a failure refunds the unused conversion. Offline mode never calls AI and can export a processed comic ZIP without signing in or uploading it to an account.

Local OCR never silently replaces cloud OCR. The benchmark below and the [local OCR benchmark](local-ocr-benchmark.md) show why: Tesseract.js matched none of the five Japanese sample comic panels, handled only four of six synthetic script lines, and PaddleOCR and Manga OCR were also too slow or too inaccurate to replace cloud reading on the tested pages. No page is skipped in the cloud path based on local OCR confidence; Smart only offers page-level fallback after the reader opts in, and pages that already have a cached reading or identical duplicate input are reused as described above.

## Local benchmark

Run `npm run ocr:benchmark` with Tesseract and its `eng`, `jpn`, `jpn_vert`, `tha` and `ara` trained data installed. Point `TESSDATA_PREFIX` at the trained data directory when needed. Optional arguments select bundled gallery editions in those four languages. The command measures panel matching at intersection-over-union of 0.5, reading order, and character error rate on the complete page and on known bubble crops. It removes whitespace and punctuation from the OCR comparison while keeping letters, marks and digits.

One run used Tesseract 5.5.0 and [tessdata_fast at 88169441a5](https://github.com/tesseract-ocr/tessdata_fast/tree/88169441a5a6de8aa40939d709b3db1ab4270774) on four editions of Momo's Clock. The existing panel detector matched all five panels in order in each edition, using right-to-left order for Japanese and Arabic and left-to-right order for English and Thai. The command was rerun on 1 January 2027 with the same trained data and reproduced the same 20/20 panel order and the error rates below. The trusted bubble crops approximate what the recognizer could achieve with already-correct text boxes.

| Edition | Full-page character error | Known bubble crop character error |
| --- | ---: | ---: |
| English | 83.6% | 0.0% |
| Japanese | 84.6% | 65.4% |
| Thai | 90.9% | 100.0% |
| Arabic | 90.6% | 58.5% |

This is one authored layout across four languages. It does not measure accuracy on scanned comics, dense captions, vertical or mixed-script pages, or reading-order mistakes inside a panel. Text quality was too variable to replace cloud OCR. Before promoting a local path, compare it against the cloud conversion on representative owned pages for each enabled language. Measure missing dialogue, transcription and panel order, and verify that speaker assignment, readings and speech still work end to end. The larger held-out fixtures, diverse layout comparison and live provider measurements remain tracked in #212–#216; no paid background batch has been submitted yet in this repository, so the actual Batch discount and delivery time are not measured here.

### PaddleOCR comparison

The local benchmark has a PaddleOCR option. Install `paddleocr==3.3.1` and
`paddlepaddle==3.2.0` in a Python 3.12 environment with the [PaddleOCR CPU setup](https://www.paddleocr.ai/v3.3.1/en/quick_start.html).

```sh
npm run ocr:benchmark -- --paddle /path/to/venv/bin/python
```

The first run downloads the PP-OCRv5 mobile detector and recognizers for the selected languages. The Japanese edition uses the server recognition model locally. No page image is sent to the model distributor. The script reports the page and bubble-crop inference times separately from initialization and model download.

A four-thread CPU run on a Ryzen 9 7950X3D used the same owned gallery images and 1000-pixel-wide input as the Tesseract test.

| Edition | PaddleOCR full-page character error | PaddleOCR known bubble crop character error | Full-page inference |
| --- | ---: | ---: | ---: |
| English | 0.0% | 43.6% | 7.8 s |
| Japanese | 7.7% | 96.2% | 29.1 s |
| Thai | 0.0% | 53.0% | 10.1 s |
| Arabic | 3.8% | 52.8% | 19.9 s |

The full-page pipeline detects text lines. The known-crop result passes an entire bubble to a single-line recognizer, which can miss lines in a multiline bubble. The character comparison also penalizes different reading order. PaddleOCR supplies text and boxes. A complete KanaPanel conversion still needs comic reading order, speaker assignment, readings and an accessible result. These fixtures cover one authored layout and give no processor or memory estimate for the production server.

## Comparing Gemini OCR models

Use `npm run ocr:benchmark -- --gemini` to send the four owned clock editions to Gemini Helium, Gemini 3.5 Flash-Lite and Gemini 3.1 Flash-Lite. Set `GEMINI_API_KEY` in the process environment. The command performs input token checks, caps generation, and uses estimates derived from the [Gemini Developer API paid rates](https://aistudio.google.com/docs/pricing). It permits at most four fixed gallery pages and reserves less than $0.25 at those rates. API spend and latency are reported per page. An attempt without provider usage has an unknown cost.

The same page-reading instruction and response schema are used for all three models, including English translations when appropriate. Character error is measured on the source transcriptions. Panel matching uses an intersection-over-union threshold of 0.5 and measures order as returned by the model. A rate or quality decision also needs speaker, reading and translation checks on varied layouts.

The January 1, 2027 pilot produced these results. Every returned page had all five expected dialogue lines and 0% normalized transcription error. Helium returned no usable result or token report for the English page. The pilot used the SDK's default continuation behavior. The benchmark command now disables continuation and automatic retries to keep future runs bounded.

| Model | Pages returned | Panels matched on returned pages | Pages with complete panel order | Reported-token estimate |
| --- | ---: | ---: | ---: | ---: |
| Gemini Helium | 3/4 | 15/15 | 3/3 | $0.03394, plus 1 unknown request |
| Gemini 3.5 Flash-Lite | 4/4 | 20/20 | 4/4 | $0.01102 |
| Gemini 3.1 Flash-Lite | 4/4 | 18/20 | 3/4 | $0.00660 |

The known usage across the pilot was $0.05155 at standard paid rates. On the same three pages Helium returned, Gemini 3.5 Flash-Lite had the same panel matches and used 75% less in reported-token estimates. Its four requests took 2.6–4.1 seconds. Gemini 3.1 Flash-Lite took 1.8–3.3 seconds and missed two panel matches on the Japanese edition. Keep the production model order while checking these outcomes on a larger set of owned layouts and accessibility tasks.
