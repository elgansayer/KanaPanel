# Add and organise comics

Open **My comics → Add a comic**. Use **Choose comic files**, drag files into the window, select **Choose a folder**, or open **Add from a link**. Add several documents at once. Each PDF or archive becomes a separate comic, and loose page images are grouped by folder and sorted by page name. A processed folder keeps its chapter structure.

## Review before adding

- Check the suggested title, creator, series, cover, language and reading direction. **Edit details** lets you correct them. **Change cover** offers a page or an image you choose. **Skip identification** keeps the import as simple as possible.
- The queue shows pending, ready, failed and saved comics. Review individual items, use **Edit selected comics** to make shared changes, or add the selected comics together. You can pause, resume, retry a failed item, or cancel what remains.
- Duplicate warnings can come from identical files or matching details. Skip, keep both, update the existing details, or keep the new copy as another edition. After confirmation, KanaPanel can replace compatible pages on this device. For a different layout or an account-only comic, it saves the replacement as a preferred edition and keeps the earlier edition available. Both paths retain the earlier pages and reading data. **Undo replacement** is available in the queue.
- If the connection drops or you close KanaPanel, reopen **Add a comic** under the same profile to see unfinished imports. Choose **Retry** to review an interrupted upload. For an AI conversion already underway, select **Check for the finished conversion** and submit. KanaPanel checks for the saved result without sending the comic or using credits again. The import stays in recovery mode until the check finishes. If there is nothing to recover, review and approve a new conversion.
- Unfinished imports can be restored for seven days. Expired drafts are removed the next time the importer opens. KanaPanel keeps up to 500 drafts across its profiles and up to 480 MiB of original files. If the device cannot keep a file, finish that import before closing the window. **Cancel remaining imports** removes pending drafts and keeps any paid conversion already underway available for completion or recovery.

[Import preview](imports/import-preview.png) · [Batch queue](imports/import-queue.png) · [Import summary](imports/import-finished.png) · [RTL layout at 200% text](imports/import-rtl-200.png)

## Formats and limits

KanaPanel accepts PDF, image-based EPUB, CBZ, ZIP, PNG, JPEG, WebP, processed KanaPanel archives and folders, and Mokuro with matching page images. Text-only EPUBs, password-protected PDFs and encrypted archives cannot be imported. A direct file link must use HTTPS, allow downloads from the app, and lead to a file of up to 30 MiB without redirects.

Local PDF reading supports up to 96 MiB, 600 pages and 180 MiB of rendered images. Archives are limited to 5,000 entries and 300 MiB after unpacking. Split larger comics into chapters or volumes. Cloud AI conversion takes up to 240 pages. PDF conversion accepts up to 96 MiB on the web, and AI conversion in the store app has a 30 MiB upload limit.

## Privacy and cost

**Show the pages** opens an imported PDF or image comic without AI. KanaPanel reads embedded details and generates the first cover on the device. Choose whether to save a copy to your account. The store app starts with account sync unchecked for free imports. Community sharing is a separate choice on the web.

Under **Other matches**, choose a catalogue to search. [Wikidata](https://www.wikidata.org/wiki/Wikidata:Main_Page) and [Open Library](https://openlibrary.org/developers/api) each require a separate action. The selected catalogue receives the title you enter and can see your IP address. Other details are compared on your device. Open Library is used for individual lookups and factual details. Catalogue records vary by language and edition. You can review alternatives, edit the details or continue offline.

Catalogue covers are optional. KanaPanel checks the selected file on Wikimedia Commons and offers a download only if its record verifies [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/), with no attribution requirement or additional restrictions. It saves a small cover with the comic. Embedded covers, page thumbnails and custom covers remain available.

**Send cover to Gemini** requires sign-in and sends a small sample image through KanaPanel to Google Gemini after you choose that action. KanaPanel does not save that sample, and it uses no credits. Review the suggested title yourself. **Read with AI** is a separate, optional conversion of the pages. Review and approve the conversion cost before sending them. A regular conversion can use one KanaPanel credit, or Google bills your own Gemini key directly if you use one. AI conversions in the store app are also saved to your account.

For loose page images, **Smart** reads pages on the device first. Clear text stays in the comic. Three separate options — to send pages with no recognized text, pages with unclear text, or unclear lines with nearby clear text — are unchecked by default and each selected-page request uses one conversion when it calls AI. **Recognize page images offline** never calls AI and can export a processed ZIP without signing in or uploading it to your account. See [the local OCR notes](local-ocr-benchmark.md) for measured accuracy and limits.

When the operator enables background conversion, a signed-in reader converting page images can choose **Convert in the background**. It accepts up to 24 page images and uses one credit, or a free background conversion earned by a completed paid background conversion. Pages wait in a private Gemini batch that can take up to two days; open **Add a comic** again to save the finished comic privately or dismiss it. A failed conversion returns the credit or free conversion. See [the cost notes](ocr-cost-pilot.md) for the pilot limits.

## Update the library

Open a comic's details and choose **Find comic information** to review suggested changes. You can also select several comics for batch enrichment. Approve the changes you want to keep, or undo them from the review window. Manual edits are protected. Series entries group suggested volumes and chapters and show the next unread one.
