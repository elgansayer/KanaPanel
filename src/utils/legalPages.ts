/**
 * Static, accessible, crawler-friendly HTML legal pages required for
 * Google Play Store listing compliance (/privacy, /terms, /account-deletion).
 * Served directly by Express without requiring client-side JS execution.
 */

/** The look comes from the landing page's stylesheet, `site/style.css`. */
function renderLegalLayout(title: string, subtitle: string, bodyHtml: string): string {
  return `<!doctype html>
<html lang="en-GB">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${title}: KanaPanel</title>
  <meta name="description" content="${subtitle}" />
  <link rel="icon" href="/site/icon.png" />
  <link rel="stylesheet" href="/site/style.css" />
</head>
<body class="doc">
  <header class="top">
    <a class="brand" href="/"><img src="/site/icon.png" width="56" height="56" alt="" /> KanaPanel</a>
    <a class="button small" href="/app">Open the reader</a>
  </header>
  <main>
    <h1>${title}</h1>
    <p>${subtitle}</p>
    ${bodyHtml}
  </main>
  <footer>
    <ul>
      <li><a href="/privacy">Privacy</a></li>
      <li><a href="/terms">Terms</a></li>
      <li><a href="/account-deletion">Delete your account</a></li>
      <li><a href="/support">Help</a></li>
      <li><a href="https://github.com/elgansayer/KanaPanel" rel="noopener noreferrer">Source code</a></li>
    </ul>
  </footer>
</body>
</html>`;
}

export function renderNotFoundHtml(): string {
  return renderLegalLayout(
    'This page does not exist',
    'The address may be old or mistyped.',
    '<p>Go to the <a href="/">front page</a>, or <a href="/app">open the reader</a>.</p>'
  );
}

export function renderPrivacyPolicyHtml(): string {
  return renderLegalLayout(
    'Privacy Policy',
    'Last updated: 1 January 2027 · For the KanaPanel website at kanapanel.com, made by Elgan Sayer.',
    `
    <section class="card">
      <strong>Summary:</strong> KanaPanel is an open-source comic reader for accessibility and language study. We collect only the minimum account and study data needed to sync your reading progress, vocabulary cards, and comic uploads. We never sell personal data and never display ads.
    </section>

    <h2>1. Information We Collect</h2>
    <ul>
      <li><strong>Google Account Information (Sign-In):</strong> The website works only for signed-in readers. When you sign in with Google via Firebase Authentication, we receive your Firebase User ID (UID), display name, verified email address, and profile photo URL. Your email address is never displayed publicly in the Community Gallery.</li>
      <li>When you sign in, the reader requests the latest KanaPanel comics and their descriptions in your menu language from our server. It downloads covers and comic files as you browse and read.</li>
      <li>KanaPanel keeps unfinished import files, details and references for retry in your browser, separated by profile. Nothing in this queue is sent until you choose an online action. Unfinished drafts expire after seven days and are removed the next time you open the importer. You can remove them by cancelling the imports or clearing the profile data in your browser. Checking for an already completed upload sends its operation reference to KanaPanel and does not send pages or use credits.</li>
      <li>Comic identification is optional. When you agree to a catalogue search, your device sends the title directly to the catalogue you choose, Wikidata or Open Library. That catalogue sees your IP address. Search results are cached separately in memory for up to 15 minutes. If you ask to check catalogue artwork, your device sends the catalogue image name to Wikimedia Commons and its image service. They can see your IP address. Only artwork listed as CC0 is offered. If you choose it as a cover, KanaPanel saves a small copy with your comic. Separately, signed-in readers can agree to send one reduced cover image through our server to Google Gemini to read the title. We do not save that sample on our server or use conversion credits.</li>
      <li><strong>Reading &amp; Study Data:</strong> Reading progress, bookmarks, display accessibility preferences (font size, theme, voice speed), and saved Language Island vocabulary/sentence cards are stored privately under your account in Google Cloud Firestore.</li>
      <li><strong>Uploaded Comics &amp; Community Metadata:</strong> When you upload a PDF, raw comic pages, or pre-processed Python folder, files are processed on our server and kept there, at long unguessable web addresses that we do not publish, until you delete the comic or your account. Any signed-in reader who has an exact address can open that file. We also keep your email address with your uploads until you delete them. The people who run KanaPanel can open every uploaded comic, also one that is not shared, and can see who uploaded it. They do this only to keep KanaPanel safe and lawful, and to help you when you ask. If you tick "Share with other readers" when you upload, the title, creator attribution, source link, your public display name, and processed panels become visible to other signed-in readers. It is not ticked unless you tick it.</li>
      <li><strong>Comics Read From a Link:</strong> When you paste a publisher link, our server fetches that episode, credits its author and publisher, and saves the link in your library. The fetched and converted pages are cached on our server without your account details, and other readers who paste the same link may receive the same copy. We do not list them publicly.</li>
      <li><strong>Cloud AI Processing Allowance &amp; Purchases:</strong> We track your Cloud AI comic processing credit balance (1 free conversion + optional one-time top-up packs), stored with a code made from your Google account ID with a secret key, and verified Stripe purchase transaction IDs to fulfill credits and prevent duplicate billing. Payment card numbers are handled exclusively by Stripe and are never seen or stored by KanaPanel.</li>
      <li><strong>Background conversion:</strong> If you choose this option, your page images wait in a private job on our server and go to Google Gemini in a batch. We remove staged images when the job ends, expires after two days or you delete your account. We request deletion of the Gemini batch when the job ends or you delete your account. Your reviewed details, cover and file fingerprint stay with the private job and are saved to your account with the comic. The finished comic is kept like other uploads, and the result stays in the background list until you save it or delete your account.</li>
      <li><strong>Offline dictionaries and comics.</strong> While signed in, you can see available offline dictionaries in Options. The list and any downloads use your KanaPanel session and send no comic text. Words found in a downloaded dictionary stay on your device. You can remove downloaded dictionaries in Options. When you use KanaPanel for an online word lookup, our server can check a dictionary before contacting Google Gemini. You can save and remove offline copies of comic chapter images and study text on your device.</li>
      <li><strong>Pronunciation practice (optional).</strong> You can give the web reader microphone access to record yourself and listen back. The recording stays in your browser's memory. It is discarded when you delete it, start a new attempt, close the practice guide or switch away from the tab. KanaPanel never uploads or saves your recording. The Android and iOS apps have no microphone access.</li>
      <li><strong>Your Own Keys (Optional):</strong> If you use your own key for Google Gemini, OpenAI, Anthropic, OpenRouter, Mistral, DeepSeek, Groq, xAI, ElevenLabs or Microsoft Azure, it is kept in your browser and removed when you sign out. For voices and translations, your browser sends the key and the text straight to that company, under its terms. Only a Gemini key also reaches our server, with the comics you convert; it is passed on to Google, and never saved or logged by us.</li>
      <li><strong>Your Own Computer or Device (Optional):</strong> You can choose the voice or translator of your device, or a program such as VOICEVOX or Ollama at an address you enter. The text then goes only there, not to us. These choices are kept on your device.</li>
      <li><strong>Local comic text recognition:</strong> On supported phones, Android ML Kit or Apple Vision reads page text and positions on your device. On the website, Tesseract.js reads page images in your browser. Page images and recognized text stay on your device during recognition. In Smart mode, a separate unchecked option can send unclear lines and up to two nearby clear lines from the same page as text to Google Gemini for OCR correction; page images are sent only if you separately allow image fallback. The website downloads Tesseract language data from tessdata.projectnaptha.com the first time you use a language and stores it in the browser. Android ML Kit may send Google technical diagnostics, but not comic pages or their text.</li>
      <li>To avoid requesting the same translation again, the reader keeps a limited cache of translated comic lines on this device. It is not synced to your account.</li>
    </ul>

    <h2>2. How We Use Information</h2>
    <ul>
      <li>Authenticate your account and enforce fair per-user Cloud AI quotas (translations, audio pronunciation, and PDF/image OCR).</li>
      <li>Sync your personal reading progress, bookmarks, and Language Island study cards across devices.</li>
      <li>Fulfill one-time Cloud AI processing credit packs and automatically refund credits if OCR processing fails.</li>
      <li>Check uploaded comics for illegal, harmful or unauthorized material, and respond to community safety reports and copyright / DMCA takedown requests.</li>
    </ul>

    <h2>3. Data Sharing &amp; Third-Party Processors</h2>
    <ul>
      <li><strong>Google Firebase &amp; Google Cloud:</strong> Authentication, Firestore database hosting, and Gemini AI processing (for OCR, translations of words, sentences and the lines of an open chapter, and text-to-speech pronunciation, when requested by signed-in users).</li>
      <li><strong>Stripe:</strong> Secure payment processing when you choose to buy a pack or to give a tip.</li>
      <li><strong>PostHog:</strong> Error reports, usage counts and problem reports, as described below.</li>
      <li>We do <strong>not</strong> sell, rent, or broker user data to advertisers or third-party data brokers.</li>
    </ul>

    <p>Our server runs on rented hosting, and Cloudflare carries traffic between your browser and the server.</p>

    <h2>4. Helping Us to Improve KanaPanel</h2>
    <p>Error reports and usage counts help us to find faults and to see what readers need. Both are off until KanaPanel has asked you and you have said yes. After that you can turn each one on or off at any time under <strong>Options, Help improve KanaPanel</strong>. KanaPanel works the same without them.</p>
    <ul>
      <li><strong>Error reports</strong> say what went wrong in KanaPanel's code and where, with the version of KanaPanel, your system, your browser and the language of the menus.</li>
      <li><strong>Usage counts</strong> say which languages, settings (such as text size, colours and letters) and features are used, which kind of comic was opened and in which language, and whether a sign-in or a conversion worked.</li>
    </ul>
    <p>They never contain your comics or their words, titles or file names, what you search for, your name, your email address or your account ID. They also have no number that would let us recognise you or your device later. Your answer, and the day when your settings were last counted, are kept on your device.</p>
    <p><strong>Report a problem.</strong> When you use this form, we receive what you write and the technical details that the form shows you. You can leave the details out. Please do not write private things in it.</p>
    <p>All of this goes to PostHog, a company that stores it for us in the European Union, in Germany, for up to one year. Like any request on the internet, it shows PostHog your IP address, which is not kept. Because the reports have no name or number, we cannot find yours by your account. To have a problem report deleted, tell us its day and what you wrote.</p>
    <p>KanaPanel uses no cookies for advertising or for counting. What keeps you signed in, and the comics, settings and places saved in your browser, are needed for the website to work.</p>

    <h2>5. Why We May Use Your Data</h2>
    <ul>
      <li><strong>To give you what you asked for:</strong> your account, saving your place and words, the online features, and what you buy.</li>
      <li><strong>Because you agreed:</strong> error reports and usage counts. You can take this back at any time in the options.</li>
      <li><strong>Because we have a fair reason:</strong> keeping KanaPanel safe, counting the free conversions, making backups, and dealing with problems and complaints that are reported to us.</li>
      <li><strong>Because the law asks for it:</strong> records of payments.</li>
    </ul>
    <p>Google, Stripe, Cloudflare, PostHog and the makers of AI are companies from outside the EU and the UK, or can use such companies. They can also handle data there, for example in the United States. Their contracts use the protection that EU and UK law asks for in that case, such as standard contractual clauses.</p>

    <h2>6. Data Security &amp; Retention</h2>
    <p>All traffic is encrypted in transit over HTTPS/TLS. Private user collections in Firestore are locked to the authenticated owner's verified UID. You may delete individual comics with <strong>Delete comic</strong>, under <strong>More</strong> (…) on the comic, which removes the uploaded files from our server, or permanently delete your entire account and associated data at any time. Our server is backed up every night, and deleted data can stay in those backups for up to 30 days.</p>
    <p>KanaPanel is for people aged 18 and over, because the AI services it uses ask for that.</p>

    <h2>7. Your Rights &amp; Account Deletion</h2>
    <p>You can ask for a copy of your data, also in a form that you can take to another service. You can ask us to correct or delete it, to stop using it, or to use less of it. Email <a href="mailto:elgan.sayer@gmail.com">elgan.sayer@gmail.com</a>. You can also complain to your data protection authority. In the UK, that is the <a href="https://ico.org.uk/make-a-complaint/">Information Commissioner's Office</a>. In the EU, it is <a href="https://www.edpb.europa.eu/about-edpb/about-edpb/members_en">the one in your country</a>.</p>
    <p>You can delete your account and all synced personal data directly inside KanaPanel under <strong>Account and privacy → Delete my account</strong>, or follow our <a href="/account-deletion">Account &amp; Data Deletion guide</a>.</p>

    <h2>8. Contact &amp; Takedown Requests</h2>
    <p>For privacy questions, data inquiries, or copyright/DMCA takedown requests, please use <strong>Report / DMCA</strong>, under <strong>More</strong> (…) on any shared comic, email <a href="mailto:elgan.sayer@gmail.com">elgan.sayer@gmail.com</a>, or open an issue on the <a href="https://github.com/elgansayer/KanaPanel/issues" rel="noopener noreferrer">KanaPanel GitHub repository</a>.</p>
    `
  );
}

export function renderTermsOfUseHtml(): string {
  return renderLegalLayout(
    'Terms of Use & Copyright Notice',
    'Last updated: December 2026 · Rules for using KanaPanel, community uploads, and Cloud AI credits.',
    `
    <h2>1. Purpose of KanaPanel</h2>
    <p>KanaPanel is an open-source accessibility and language study tool designed to show the dialogue of comics in large, high-contrast text, translate it, explain its words, and read it aloud.</p>

    <h2>2. Bring Your Own Content &amp; Copyright Responsibility</h2>
    <ul>
      <li>You may upload PDFs, comic pages, or locally processed Python folders only when you own the rights, have permission, or are using content lawfully permitted for personal study or open distribution.</li>
      <li>All artwork, characters, and story rights belong strictly to their original creators and publishers.</li>
      <li>Do not upload illegal, harmful, explicit, or unauthorized copyrighted material to the shared Community Gallery.</li>
    </ul>

    <h2>3. Reading From a Publisher Link</h2>
    <p>You can paste a link to an episode that a supported publisher offers free of charge, for your own accessible reading and study. KanaPanel names the author and publisher and links to the original page. It does not open paid episodes and does not add linked comics to the Community Gallery. Rights holders can ask us to block a title at the contact address in the <a href="/privacy">Privacy Policy</a>.</p>

    <h2>4. Moderation &amp; DMCA Takedown Policy</h2>
    <p>Every Community Gallery entry includes a <strong>Report / DMCA</strong> action. Creators can delete their own uploads at any time, and administrators review and remove reported or infringing content promptly. Administrators can also open uploads that are not shared, and remove those that break these terms.</p>

    <h2>5. Cloud AI Credits &amp; Unlimited Local Processing</h2>
    <ul>
      <li>Pre-processed Python manga folders can be uploaded <strong>unlimited times for free</strong> (subject only to fair anti-abuse rate limits).</li>
      <li>Eligible background conversions use the credit price shown before submission. A successful background conversion that costs one credit earns one free background conversion. If no pages are converted, the credit or reward is returned.</li>
      <li>Each verified account includes <strong>1 free Cloud AI conversion</strong> (one chapter). You can also use your own Google Gemini key, which Google bills to you directly. On the website you can also buy one-time packs, which help pay for the AI and the server.</li>
      <li>A <strong>tip</strong> is a one-time payment that you choose to make. It adds nothing to your account.</li>
      <li>If Cloud AI OCR fails to process a comic due to a server error, your reserved credit is automatically refunded to your balance.</li>
      <li>Purchases follow the consumer refund laws that apply to you.</li>
    </ul>

    <h2>6. Service Availability</h2>
    <p>KanaPanel is maintained as an independent open-source project and is provided "as is" without warranties of uninterrupted uptime.</p>
    `
  );
}

export function renderAccountDeletionHtml(): string {
  return renderLegalLayout(
    'Account & Data Deletion',
    'How to permanently delete your KanaPanel account and synced cloud data at any time.',
    `
    <section class="card">
      <strong>Instant In-App Self-Service Deletion</strong>
      <p>You can permanently delete your KanaPanel account and all personal cloud data in under 30 seconds directly inside the app — no support ticket required.</p>
      <a class="button" href="/app?open=account-deletion">Open Account Deletion in KanaPanel</a>
    </section>

    <h2>Steps to Delete Your Account</h2>
    <ol>
      <li>Open <a href="/app?open=account-deletion">KanaPanel Account &amp; Privacy Settings</a> (or tap your photo at the top of KanaPanel).</li>
      <li>Sign in with the Google account you want to delete (if not already signed in).</li>
      <li>Choose <strong>Account and privacy</strong>, then <strong>Delete my account</strong>, then confirm the deletion prompt.</li>
    </ol>

    <h2>Data Deleted Immediately</h2>
    <ul>
      <li>Your Firebase Authentication account record for KanaPanel.</li>
      <li>Your Firestore profile (<code>/users/{uid}</code>), display preferences, reading progress, bookmarks, Language Island vocabulary/sentence cards, and private synced series.</li>
      <li>Every comic file you uploaded, and any Community Gallery series made from them.</li>
      <li>Cached reading data stored in your browser's local storage / IndexedDB on the current device.</li>
    </ul>

    <h2>Data Retained for Legal &amp; Accounting Compliance</h2>
    <p>If you paid for a pack or a tip, Stripe retains minimal billing receipts as required by tax and financial regulations. We also keep the number of Cloud AI conversions used, stored with a code made from your Google account ID, so that deleting an account does not reset it. No reading history or uploaded comics are kept, except in backups of our server, for up to 30 days.</p>
    `
  );
}

export function renderSupportHtml(): string {
  return renderLegalLayout(
    'Support',
    'Get help with the KanaPanel website and apps.',
    `
    <section class="card">
      <p>Email <a href="mailto:elgan.sayer@gmail.com">elgan.sayer@gmail.com</a>. Say which device you use and what happened.</p>
      <p>You can also <a href="https://github.com/elgansayer/KanaPanel/issues" rel="noopener noreferrer">report a problem on GitHub</a>. GitHub reports are public.</p>
    </section>

    <h2>Read from a link</h2>
    <p>In the reader, open <strong>My comics</strong>, paste the address of a free episode and choose <strong>Read this link</strong>. Reading the text can take a minute or two.</p>

    <h2>Upload your own comic</h2>
    <p>In <strong>My comics</strong>, choose <strong>Upload a PDF or images</strong>.</p>

    <h2>Delete a comic</h2>
    <p>In <strong>My comics</strong>, open the <strong>…</strong> menu of the comic and choose <strong>Delete comic</strong>.</p>

    <h2>Phone apps</h2>
    <p>Read the <a href="/app/privacy/">app privacy policy</a> or <a href="/app/account-deletion/">delete an app account</a>.</p>
    `
  );
}
