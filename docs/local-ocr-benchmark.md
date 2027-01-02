# Local OCR benchmark and model notes

Run `node scripts/benchmark-local-ocr.mjs` to exercise the Tesseract.js engine used by browser OCR against KanaPanel's own sample comic and six KanaPanel-rendered known-text examples. It records exact transcription matches, recognizer confidence and elapsed time. Tesseract downloads trained data the first time it runs, so network access is needed for that first run.

The optional Python comparisons use separate environments and do not change the application dependencies. Generate the fixtures first with `node scripts/benchmark-local-ocr.mjs`, then prepare the CPU-only environments.

```sh
uv venv ~/.cache/kanapanel-ocr-benchmark/manga-venv --python 3.11
uv pip install --python ~/.cache/kanapanel-ocr-benchmark/manga-venv/bin/python \
  --index-strategy unsafe-best-match --index-url https://download.pytorch.org/whl/cpu \
  --extra-index-url https://pypi.org/simple \
  'torch==2.6.0+cpu' 'torchvision==0.21.0+cpu' 'manga-ocr==0.1.16'
~/.cache/kanapanel-ocr-benchmark/manga-venv/bin/python scripts/benchmark-manga-ocr.py

uv venv ~/.cache/kanapanel-ocr-benchmark/paddle-venv --python 3.11
uv pip install --python ~/.cache/kanapanel-ocr-benchmark/paddle-venv/bin/python \
  'paddlepaddle==3.3.1' 'paddleocr==3.4.1'
~/.cache/kanapanel-ocr-benchmark/paddle-venv/bin/python scripts/benchmark-paddleocr.py
```

Both scripts keep model weights and rendered fixtures under `~/.cache/kanapanel-ocr-benchmark`.

## Reproducible Colab CPU vs GPU benchmark (#216)

Regenerate and validate the standalone Colab notebook (no Drive mounts, secrets, or private uploads):

```sh
python3 scripts/generate-colab-ocr-notebook.py
python3 -m unittest scripts/test_colab_ocr_notebook.py
```

The checked-in notebook lives at [`docs/benchmarks/colab-ocr-benchmark.ipynb`](benchmarks/colab-ocr-benchmark.ipynb). It pins `paddlepaddle==3.3.1`, `paddleocr==3.4.1`, `pillow==11.1.0`, and `psutil==6.1.1`, loads only public KanaPanel gallery fixtures (with local in-repo fallback), separates cold model initialization from warm repeated inference, detects CUDA availability explicitly (reporting `unavailable` when no GPU is attached), and exports aggregate JSON and CSV results. Hosted Colab GPU numbers must not be extrapolated to phones.

## Result recorded 1 January 2027

Tesseract.js 6 with the `jpn` trained data was run on the five Japanese single-panel images produced by `mobile/store/sample-comic.mjs`. It returned **0 exact transcription matches out of 5**. Its mean confidence was also low. This small test does not measure text-region detection, reading order or other languages. It is enough to show that the current Tesseract path should not silently replace cloud OCR for Japanese comics.

The same run also tested one rendered line per script using system Noto fonts and language-specific trained data. Tesseract matched the known text exactly in Japanese, Korean, Arabic and English, and missed it in simplified Chinese and Thai. These are six synthetic single-line text bubbles with one line each, not a representative comic corpus. This evidence supports keeping cloud fallback available and measuring real reader pages before relying on local OCR by script.

PaddleOCR 3.4.1 with PP-OCRv5 server models, run on CPU with MKLDNN disabled, matched all six of those synthetic lines exactly. Average reported line confidence was 0.981. The complete run across the six synthetic lines and five sample comic panels took 246.7 seconds. PaddleOCR's default MKLDNN CPU path failed here with a Paddle runtime `NotImplementedError`; disabling MKLDNN allowed inference.

Manga OCR 0.1.16 with `kha-white/manga-ocr-base` matched none of the five KanaPanel sample comic panel transcripts and missed one glyph in the clean Japanese synthetic line. The reproducible run took 103.5 seconds on CPU. Tesseract matched none of the five sample comic panels.

PaddleOCR matched 2 of the same 5 sample comic panels, with mean confidence 0.806. The Japanese CPU run took 187 seconds. It detected text on all pages, but exact-match accuracy remained below half. High confidence did not ensure an exact transcription. This is too slow for a per-page mobile fallback without further optimization.


The Tesseract benchmark now repeats those five original sample panels as a second import and instruments a successful mock cloud fallback behind the same account-scoped image cache key. It ran local OCR 10 times total: 8.7 seconds for the first import and 4.1 seconds for the repeat, with trained data already cached. The first import had 0/5 exact local matches and therefore triggered 5 mock fallback calls; the repeated import had 5 cache hits and 0 extra mock calls. This uses an in-memory Map replay with a hash shaped like the production account/language/prompt/image key; it does not execute the production OcrPageCache or a cloud integration. The mock fallback uses exact-match ground truth as its oracle, not the production confidence threshold or consent choices, so these calls are illustrative rather than an estimate of actual fallback volume or a bill forecast. It demonstrates repeat-request avoidance only; it does not save the first-import model calls on these five pages. No provider token usage or rates are assumed, so dollar cost remains unknown. The whole benchmark run, including the six synthetic-language checks, took 21.6 seconds on this host.

The server logs model attempts and known input/output token totals for image OCR and text-only correction separately. Correction logs report requested pages, not claims of successful corrections. Per-call dollars are reported only when usage metadata and operator-supplied rates are both available. Requests using a reader-owned key are marked as reader-owned and do not contribute to KanaPanel's server-cost estimate.

The sample comic test fixture uses the panel images, not full pages, so its result is a first smoke test rather than a representative corpus benchmark. Run the command again after changing trained data or preprocessing and compare the JSON output. Add more KanaPanel-owned examples with verified transcripts before making a broader accuracy claim.

## Engine and model license review

- [Tesseract.js](https://github.com/naptha/tesseract.js) lists Apache-2.0 for its JavaScript wrapper. Its OCR engine is a WebAssembly build of [Tesseract](https://github.com/tesseract-ocr/tesseract), also Apache-2.0. Review the license for each trained-data file separately before redistributing it. The test downloads `jpn` at runtime and does not bundle it.
- [Manga OCR](https://github.com/kha-white/manga-ocr) source code and its [base model card](https://huggingface.co/kha-white/manga-ocr-base) list Apache-2.0. It is focused on Japanese text recognition, so it still needs integration and quality tests for the speech-bubble regions and page layout used by KanaPanel.
- [PaddleOCR](https://github.com/PaddlePaddle/PaddleOCR) lists Apache-2.0 for its source. The tested [PP-OCRv5 server detector](https://huggingface.co/PaddlePaddle/PP-OCRv5_server_det), [server recognizer](https://huggingface.co/PaddlePaddle/PP-OCRv5_server_rec), and [English](https://huggingface.co/PaddlePaddle/en_PP-OCRv5_mobile_rec), [Korean](https://huggingface.co/PaddlePaddle/korean_PP-OCRv5_mobile_rec), [Thai](https://huggingface.co/PaddlePaddle/th_PP-OCRv5_mobile_rec), and [Arabic](https://huggingface.co/PaddlePaddle/arabic_PP-OCRv5_mobile_rec) recognizers list Apache-2.0 on their model cards. The tested weights were downloaded to the local benchmark cache and are not bundled in KanaPanel.

Manga OCR and PaddleOCR were installed only in an isolated cache environment for these tests. The Python environments, model weights, generated fixtures and Tesseract trained data are kept outside the repository. The test scripts do not add Python OCR libraries to KanaPanel dependencies.

## Current upload, reprocess and language behavior

- Signed-in readers on the web default unprocessed PDFs and image archives to processing. Already processed KanaPanel archives, Mokuro files and processed folders stay on **Show the pages**.
- Raw page images selected through the general upload picker use **Smart** mode automatically unless the reader already chose a mode. Smart runs local OCR first (native OCR on supported phones, browser Tesseract.js otherwise). Sending pages with no recognized text or unclear text to Gemini requires separate unchecked choices; each selected-page request uses one conversion, and confident local lines are retained. Offline mode never calls AI and can export a processed comic ZIP without signing in or uploading it to the account.
- Image archives uploaded with **Read with AI**, and uploaded comics processed with **More → Reprocess**, use the shared **server Smart** path: store or reuse the pages, run server-side Tesseract local OCR, then call Gemini only for pages with missing or low-confidence text (when enabled and credits are available). The reserved conversion is refunded when no AI call is made. No AI call can run without a successful reservation.
- Local OCR offers **every language KanaPanel knows**. It uses a direct Tesseract model where one exists and falls back by script otherwise (`src/utils/localOcrLanguages.ts`); the server uses the same mapping and caches trained data under `data/cache/tesseract` (`KANAPANEL_TESSDATA_URL` overrides the download URL). Browser OCR still downloads the selected trained data on first use, so offline browser recognition needs that language data already on the device.
- The benchmark above is small and not representative; Tesseract did not reliably read the five tested comic panels. Local Smart keeps AI fallback opt-in, and server Smart uses AI only as a fallback. Offline mode makes no accuracy claim for an untested language or page style.

Run the browser benchmark command again to reproduce the recorded baseline (with dependencies installed, trained data cached under `~/.cache/kanapanel-ocr-benchmark/tesseract`, on this host):

```sh
node scripts/benchmark-local-ocr.mjs
```

The run prints 0/5 exact Japanese sample-panel matches, 4/6 synthetic script matches, and the elapsed time. It does not require a Gemini key.
