# Add and organise comics

Open **My comics → Add a comic**. Use **Choose comic files**, drag files into the window, select **Choose a folder**, or open **Add from a link**. Add several documents at once. Each PDF or archive becomes a separate comic, and loose page images are grouped by folder and sorted by page name. A processed folder keeps its chapter structure.

## Review before adding

- Check the suggested title, creator, series, cover, language and reading direction. **Edit details** lets you correct them. For a publication date, enter the year, year and month, or full date, such as `2025`, `2025-07` or `2025-07-28`. KanaPanel keeps incomplete or invalid edits in the queue so you can correct them before saving. **Change cover** offers a page or an image you choose. **Skip identification** keeps the import as simple as possible.
- The queue shows pending, ready, failed and saved comics. Review individual items, use **Edit selected comics** to make shared changes, or add the selected comics together. You can pause, resume, retry a failed item, or cancel what remains.
- Duplicate warnings can come from identical files or matching details. Skip, keep both, update the existing details, or keep the new copy as another edition. After confirmation, KanaPanel can replace compatible pages on this device. For a different layout or an account-only comic, it saves the replacement as a preferred edition and keeps the earlier edition available. Both paths retain the earlier pages and reading data. **Undo replacement** is available in the queue.
- If the connection drops or you close KanaPanel, reopen **Add a comic** under the same profile to see unfinished imports. Choose **Retry** to review an interrupted upload. For an AI conversion already underway, select **Check for the finished conversion** and submit. KanaPanel checks for the saved result without sending the comic or using credits again. The import stays in recovery mode until the check finishes. If there is nothing to recover, review and approve a new conversion.
- Unfinished imports can be restored for seven days. Expired drafts are removed the next time the importer opens. KanaPanel keeps up to 500 drafts across its profiles and up to 480 MiB of original files. If the device cannot keep a file, finish that import before closing the window. **Cancel remaining imports** removes pending drafts and keeps any paid conversion already underway available for completion or recovery.

[Import preview](imports/import-preview.png) · [Batch queue](imports/import-queue.png) · [Import summary](imports/import-finished.png) · [RTL layout at 200% text](imports/import-rtl-200.png)

## Formats and limits

KanaPanel accepts PDF, image-based EPUB, CBZ, ZIP, PNG, JPEG, WebP, processed KanaPanel archives and folders, and Mokuro with matching page images. Text-only EPUBs, password-protected PDFs and encrypted archives cannot be imported. A direct file link must use HTTPS, allow downloads from the app, and lead to a file of up to 30 MiB without redirects.

Select an OPF metadata file alongside its comic. KanaPanel pairs it with a uniquely matching filename or folder. A file called `metadata.opf`, `content.opf` or `package.opf` can describe the only comic in its folder. OPF files supply details and stay on the device during AI conversion. Include the comic or page images as well.

Local PDF reading supports up to 96 MiB, 600 pages and 180 MiB of rendered images. Archives are limited to 5,000 entries and 300 MiB after unpacking. Split larger comics into chapters or volumes. Cloud AI conversion takes up to 240 pages. PDF conversion accepts up to 96 MiB on the web, and AI conversion in the store app has a 30 MiB upload limit.

## Privacy and cost

**Show the pages** is the explicit choice to open an imported PDF or image comic without AI. Signed-in readers on the web now default unprocessed PDFs and image archives to processing; already processed KanaPanel archives, Mokuro files and processed folders stay on **Show the pages**. KanaPanel reads embedded details and generates the first cover on the device. Choose whether to save a copy to your account. The store app starts with account sync unchecked for free imports. Community sharing is a separate choice on the web.

For supported page images, **Recognize page images offline** reads the text on your device without calling AI. Choose the text language and reading direction. The store app saves the result on the device. The browser exports a processed ZIP you can import later, without signing in or uploading it to your account. The browser may need an initial download of the selected language's recognition data. Local OCR offers every language KanaPanel knows, using the closest Tesseract language model or script fallback. See [the local OCR notes](local-ocr-benchmark.md) for measured accuracy and limits.

On the web, **Smart** starts with local recognition on the device or browser. Clear text stays in the comic. Saving to your account requires confirmation to upload the page images and recognized text. Cloud assistance is a separate choice. Your fallback settings determine whether to send pages with missing or unclear text, or send unclear lines and nearby text for correction. Three separate options — to send pages with no recognized text, pages with unclear text, or unclear lines with nearby clear text — are unchecked by default, and each selected-page request uses one conversion when it calls AI. Local recognition is free. Review the conversion cost before approving any AI assistance.

For an unprocessed image archive, **Read with AI** first stores its pages and runs the server-side **Smart** path: server Tesseract local OCR first, then Gemini only for pages with missing or low-confidence text, when known. Stored chapters and tags are refreshed afterwards. If the local pass reads everything, the reserved conversion is returned. The same server Smart path is used by **Reprocess** on uploaded comics.

Under **Other matches**, choose a catalogue to search. [Wikidata](https://www.wikidata.org/wiki/Wikidata:Main_Page) and [Open Library](https://openlibrary.org/developers/api) each require a separate action. The selected catalogue receives the title you enter and can see your IP address. KanaPanel compares the results with your other details on the device. Open Library provides the title, primary author, first publication year and work identifier when available. Wikidata can offer richer details depending on the record. Catalogue coverage varies by language and edition. You can review alternatives, edit the details or continue offline.

Wikidata matches can offer optional cover artwork. KanaPanel checks the selected file on Wikimedia Commons and offers a download only if its record verifies [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/), with no attribution requirement or additional restrictions. It saves a small cover with the comic. Embedded covers, page thumbnails and custom covers remain available.

**Send cover to Gemini** requires sign-in and sends a small sample image through KanaPanel to Google Gemini after you choose that action. KanaPanel does not save that sample, and it uses no credits. Review the suggested title yourself. **Read with AI** is a separate, optional conversion of the pages. Review and approve the conversion cost before sending them. A regular conversion can use one KanaPanel credit, or Google bills your own Gemini key directly if you use one. AI conversions in the store app are also saved to your account.

When the operator enables background conversion on the web, a signed-in reader converting page images can choose **Convert in the background**. It accepts up to 24 page images. Check the quote and confirm before sending. The quote shows whether the job is free (using a background conversion earned by a completed paid background conversion) or costs one credit; a completed one-credit job earns a free background conversion. Pages go to a private Gemini batch that can take two days. Reopen **Add a comic** under the same account and choose **Save to your comics** when the result is ready, or save the finished comic privately or dismiss it. If conversion fails, KanaPanel returns the reserved credit or free conversion. See [the cost notes](ocr-cost-pilot.md) for the pilot limits.

## Update the library

Open a comic's details and choose **Find comic information** to review suggested changes. You can also select several comics for batch enrichment. Approve the changes you want to keep, or undo them from the review window. Manual edits are protected. Series entries group suggested volumes and chapters and show the next unread one.

## Process a comic again

Open a comic's **More** (…) menu and choose **Reprocess**.

- **Publisher-linked comics** re-run the publisher scrape and conversion pipeline from their source link.
- **Uploaded comics** reread the pages already stored on the server, with no re-upload needed:
  - **Smart** runs on-device/browser local OCR first. Only missing/unclear pages or lines are sent to Gemini when the visible fallback options are allowed.
  - **Read with AI** runs server-side Smart: server Tesseract local OCR first, Gemini only for missing or low-confidence pages.
- The sheet can be closed while work continues; the comic's gallery card shows **Reprocessing...** and progress when available.
- Finished chapters are written atomically, then language/tag inference and account records are refreshed. Damaged chapters are left untouched rather than partially rewritten.
- If the server restarts mid-job, the client stops polling, refreshes the comic, and shows a retry notice instead of hanging silently.
