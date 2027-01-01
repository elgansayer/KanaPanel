# KanaPanel — Accessible Comic and Manga Reader

KanaPanel is an open-source, accessibility-first comic reader and study tool built for low-vision readers and language learners. It reads comics in almost any language and translates them into more than 250. It displays panels with large, high-contrast dialogue, tappable word by word, in the letters that the reader chooses (such as kana, kanji or rōmaji, Chinese characters, pinyin or zhuyin, Hangul or Latin letters), tap-to-inspect word translations, pronunciation audio, per-manga bookmarks, a personal **Language Island** vocabulary deck (with Anki/Renshuu Island Pack export), and a shared **Community Manga Gallery**.

## Processing a volume

The web reader accepts PDFs of up to 96 MiB and 240 pages per chapter. Split longer PDFs before uploading. The progress bar shows preparation, the percentage of pages attempted by OCR, and then panel cutting. In Panel Lab, right-click or open the reader menu and choose **Retry · Read with AI** for the current page or chapter. Normal AI billing applies. Previously cropped pages need a retained original for a retry. Failed retries keep the previous panels.

If the connection drops after an upload or AI conversion finishes, choose **Retry** for that comic in the open import
queue. KanaPanel can recover the completed work without sending the comic again or using another conversion. Reopen
**Add a comic** under the same profile to review pending imports after closing or reloading. See the
[import guide](docs/imports.md) for device storage limits and retry options.

## Key Features

- **First-run setup.** Choose a study language, theme, accent colour, menu text size and control size. The defaults are Standard controls and the device's text size. Optional study goals, levels and minutes can be edited later. Choose Compact, Comfortable, Spacious or Easy Reading presets and adjust controls, menu text, study text, translations and furigana independently. Options also offers themes, custom accent colours, grid or list libraries, and tablet and desktop reading layouts. Export appearance as JSON to share the supported display choices across devices.

- **Read From a Link:** Paste a link to a free episode on a supported publisher site (such as `https://tonarinoyj.jp/episode/...`). KanaPanel fetches the pages, reads the text, names the author and publisher, and links to the original page.
- **Cloud PDF & Raw Image Conversion (No Python Required):** Upload a `.pdf` chapter (up to 96 MiB / 240 pages) or raw page images (`.png`, `.jpg`, `.webp`) and the Node.js + Google Cloud backend rasterizes pages via Ghostscript (`-dSAFER`) and runs Gemini Vision batch OCR to generate the dialogue, its pronunciation, and translations into the reader's language automatically.
- **Optional Local Python OCR Pipeline:** Prefer offline GPU panel cropping with Magi v2 + MangaOCR? Run `pipeline/scrape.py` and `pipeline/process.py` on Linux or Google Colab and upload the processed folder directly.
- **Menus in Your Language:** The website and the app start in the language of the phone or browser, in more than 130 languages. `npm run menus` translates new texts.
- **Free Comics:** Short comics of our own in ten languages come with the website and the app. `npm run gallery` draws them.
- **Shared Community Gallery:** Filter by language and browse community uploads with original author credits, source explanations, and direct links to official publishers.
- **Accessibility-First Reading:** High-contrast themes (Dark HC, Yellow-on-Black, Light HC, Sepia), BIZ UDPGothic / Noto Sans JP typography, adjustable dialogue & translation font scales, and mobile pinch-to-zoom lightbox.
- **Aggressive Caching & Cost Protection:** Multi-layer memory + IndexedDB + disk caches ensure cached chapters, word translations, and audio clips play instantaneously without repeat API calls. Uncached AI translations, TTS synthesis, and cloud PDF OCR require verified Google sign-in and enforce per-user hourly/daily rate limits.

## Quick Start (Local Development)

1. Install dependencies:
   ```bash
   npm install
   ```
2. Copy `.env.example` to `.env` and set your own environment variables (never commit `.env` or private keys):
   ```bash
   cp .env.example .env
   ```
   - `GEMINI_API_KEY` — Server-side Gemini API key (never exposed to browser code)
   - `ADMIN_EMAILS` — Optional comma-separated list of the owners' verified email addresses (see `deploy/README.md`)
   - `ALLOWED_ORIGINS` — Optional comma-separated list of additional HTTPS CORS origins
   - `VITE_GITHUB_REPO_URL` — Optional public GitHub URL shown in the app
3. Start the full-stack dev server on port 3000:
   ```bash
   npm run dev
   ```
4. Run unit tests & type checks:
   ```bash
   npx tsx --test src/utils/*.test.ts
   npm run lint
   npm run build
   ```

To try a conversion, upload [`examples/rainy-day-cat.pdf`](examples/rainy-day-cat.pdf): two pages of KanaPanel's own
comic, "The Cat on a Rainy Day". `node mobile/store/sample-comic.mjs examples/rainy-day-cat.pdf` draws it again.

## Comment on the reader UI

Run `npm run dev:feedback` and open [the local reader](http://127.0.0.1:3000/app).
If port 3000 is busy, run `PORT=3300 npm run dev:feedback` and use that port in the URL.
Sign in as usual to reach the reader screens.

1. Click **Start feedback mode** in the bottom-right [Agentation](https://agentation.com/) toolbar.
2. Click an element, describe what you want changed and choose **Add**.
3. Choose **Copy feedback** and paste the Markdown into your coding agent. Include the screen size, language or
   text size when it matters. Review the copied text for private information before sharing.

The toolbar adds page and element details to each comment and saves comments in your browser. Leave **Webhook URL**
empty in the toolbar settings to keep feedback local until you share it. The toolbar is available in the local reader
during feedback sessions.

## Android and iOS apps

The store edition is built from this code with Capacitor. See [mobile/docs/BUILD.md](mobile/docs/BUILD.md) to build it and
[mobile/docs/PLAY-STORE.md](mobile/docs/PLAY-STORE.md) for the Google Play release record.

## Hosting the website

The front page is in `site/` and the reader is at `/app`. See [deploy/README.md](deploy/README.md) for the
server that runs <https://kanapanel.com>.

## Security & Public Repository Hygiene

- **Zero private keys in Git:** `.env`, `*.pem`, `*.key`, and service-account JSON files are gitignored. All Gemini API calls execute strictly server-side in `server.ts`.
- **Firebase Web Config:** `firebase-applet-config.json` contains only Firebase's public client SDK identifiers (`projectId`, `appId`, public Web API key), which are designed to be shipped in browser bundles and are protected by strict Firestore Security Rules (`firestore.rules`) plus server-side RS256 Firebase ID token verification (`src/utils/serverAuthGuard.ts`).
- **Firestore Security Rules:** User profiles, bookmarks, reading progress, and Language Island decks are strictly owner-isolated under `/users/{userId}/**`. Public community uploads live under `/communitySeries/{seriesId}` with public read access, verified owner-only writes, and zero email PII stored.

## Creator Attribution & Copyright Notice

KanaPanel ships no comics. Readers add their own: a publisher link, a PDF or images, or a folder made with the Python pipeline. Comics opened from a link show the author and publisher and link to the original page; they are not listed in the Community Gallery. All artwork, characters and stories belong to their authors and publishers. Please support them through the source link on each comic.

## Licence

KanaPanel's code is free software under the [GNU Affero General Public License, version 3](LICENSE). You may use, study,
change and share it. If you run a changed version as a website, you must offer its users your source code.

The licence does not cover comics that readers add. The fonts in `site/fonts/` have their own licence, in
[`site/fonts/LICENCE.txt`](site/fonts/LICENCE.txt).

Japanese pitch accent data is by Uros O. ([Kanjium](https://github.com/mifunetoshiro/kanjium)), under
[CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). A compact copy of the data ships with KanaPanel.
