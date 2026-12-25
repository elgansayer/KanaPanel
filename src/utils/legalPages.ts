/**
 * Static, accessible, crawler-friendly HTML legal pages required for
 * Google Play Store listing compliance (/privacy, /terms, /account-deletion).
 * Served directly by Express without requiring client-side JS execution.
 */

function renderLegalLayout(title: string, subtitle: string, bodyHtml: string): string {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${title} — KanaPanel</title>
  <meta name="description" content="${subtitle}" />
  <meta name="theme-color" content="#000000" />
  <style>
    :root { color-scheme: dark; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background: #050505;
      color: #f4f4f5;
      line-height: 1.65;
      padding: 2rem 1.25rem 4rem;
    }
    main {
      max-width: 760px;
      margin: 0 auto;
    }
    header {
      border-bottom: 1px solid #27272a;
      padding-bottom: 1.25rem;
      margin-bottom: 2rem;
    }
    nav {
      display: flex;
      flex-wrap: wrap;
      gap: 0.75rem 1.25rem;
      margin-bottom: 1.25rem;
      font-size: 0.92rem;
    }
    a {
      color: #facc15;
      text-decoration: underline;
      text-underline-offset: 3px;
    }
    a:hover { color: #fef08a; }
    h1 {
      margin: 0 0 0.5rem;
      font-size: 2rem;
      line-height: 1.2;
      color: #ffffff;
    }
    h2 {
      margin: 2rem 0 0.65rem;
      font-size: 1.25rem;
      color: #ffffff;
    }
    p, li { color: #d4d4d8; font-size: 1rem; }
    ul, ol { padding-left: 1.35rem; }
    li { margin-bottom: 0.45rem; }
    .subtitle { color: #a1a1aa; margin: 0; }
    .card {
      background: #111113;
      border: 1px solid #27272a;
      border-radius: 12px;
      padding: 1.25rem 1.4rem;
      margin: 1.25rem 0;
    }
    .cta {
      display: inline-block;
      margin-top: 0.75rem;
      padding: 0.75rem 1.25rem;
      background: #ffffff;
      color: #050505;
      font-weight: 700;
      border-radius: 10px;
      text-decoration: none;
    }
    .cta:hover { background: #e4e4e7; color: #050505; }
    footer {
      margin-top: 3rem;
      padding-top: 1.25rem;
      border-top: 1px solid #27272a;
      font-size: 0.88rem;
      color: #a1a1aa;
    }
  </style>
</head>
<body>
  <main>
    <header>
      <nav aria-label="Legal navigation">
        <a href="/">Open KanaPanel App</a>
        <a href="/privacy">Privacy Policy</a>
        <a href="/terms">Terms of Use &amp; DMCA</a>
        <a href="/account-deletion">Account &amp; Data Deletion</a>
        <a href="/support">Support</a>
      </nav>
      <h1>${title}</h1>
      <p class="subtitle">${subtitle}</p>
    </header>
    ${bodyHtml}
    <footer>
      KanaPanel — Open-Source Accessible Japanese Manga &amp; PDF Reader ·
      <a href="https://github.com/elgansayer/KanaPanel" rel="noopener noreferrer">GitHub Repository</a>
    </footer>
  </main>
</body>
</html>`;
}

export function renderPrivacyPolicyHtml(): string {
  return renderLegalLayout(
    'Privacy Policy',
    'Last updated: December 2026 · For the KanaPanel website at kanapanel.com.',
    `
    <section class="card">
      <strong>Summary:</strong> KanaPanel is an open-source Japanese accessibility and reading study tool. We collect only the minimum account and study data needed to sync your reading progress, vocabulary cards, and comic uploads. We never sell personal data and never display ads.
    </section>

    <h2>1. Information We Collect</h2>
    <ul>
      <li><strong>Google Account Information (Sign-In):</strong> The website works only for signed-in readers. When you sign in with Google via Firebase Authentication, we receive your Firebase User ID (UID), display name, verified email address, and profile photo URL. Your email address is never displayed publicly in the Community Gallery.</li>
      <li><strong>Reading &amp; Study Data:</strong> Reading progress, bookmarks, display accessibility preferences (font size, theme, voice speed), and saved Language Island vocabulary/sentence cards are stored privately under your account in Google Cloud Firestore.</li>
      <li><strong>Uploaded Comics &amp; Community Metadata:</strong> When you upload a PDF, raw comic pages, or pre-processed Python folder, files are processed on our server and kept there, at long unguessable web addresses that we do not publish, until you delete the comic or your account. Any signed-in reader who has an exact address can open that file. If you opt into "Share with other readers", the title, creator attribution, source link, your public display name, and processed panels become visible to other readers.</li>
      <li><strong>Comics Read From a Link:</strong> When you paste a publisher link, our server fetches that episode, credits its author and publisher, and saves the link in your library. The fetched and converted pages are cached on our server without your account details, and other readers who paste the same link may receive the same copy. We do not list them publicly.</li>
      <li><strong>Cloud AI Processing Allowance &amp; Purchases:</strong> We track your Cloud AI comic processing credit balance (1 free conversion + optional one-time top-up packs) and verified Stripe or Google Play purchase transaction IDs to fulfill credits and prevent duplicate billing. Payment card numbers are handled exclusively by Stripe or Google Play and are never seen or stored by KanaPanel.</li>
      <li><strong>Your Own Keys (Optional):</strong> If you use your own key for Google Gemini, OpenAI, Anthropic, OpenRouter, Mistral, DeepSeek, Groq, xAI, ElevenLabs or Microsoft Azure, it is kept in your browser and removed when you sign out. For voices and translations, your browser sends the key and the text straight to that company, under its terms. Only a Gemini key also reaches our server, with the comics you convert; it is passed on to Google, and never saved or logged by us.</li>
      <li><strong>Your Own Computer or Device (Optional):</strong> You can choose the voice or translator of your device, or a program such as VOICEVOX or Ollama at an address you enter. The text then goes only there, not to us. These choices are kept on your device.</li>
    </ul>

    <h2>2. How We Use Information</h2>
    <ul>
      <li>Authenticate your account and enforce fair per-user Cloud AI quotas (translations, Japanese audio pronunciation, and PDF/image OCR).</li>
      <li>Sync your personal reading progress, bookmarks, and Language Island study cards across devices.</li>
      <li>Fulfill one-time Cloud AI processing credit packs and automatically refund credits if OCR processing fails.</li>
      <li>Respond to community safety reports and copyright / DMCA takedown requests.</li>
    </ul>

    <h2>3. Data Sharing &amp; Third-Party Processors</h2>
    <ul>
      <li><strong>Google Firebase &amp; Google Cloud:</strong> Authentication, Firestore database hosting, and Gemini AI processing (for OCR, Japanese word/sentence explanations, and text-to-speech pronunciation when requested by signed-in users).</li>
      <li><strong>Stripe / Google Play Billing:</strong> Secure payment processing when you choose to purchase an optional Cloud AI credit pack.</li>
      <li>We do <strong>not</strong> sell, rent, or broker user data to advertisers or third-party data brokers.</li>
    </ul>

    <p>Our server runs on rented hosting, and Cloudflare carries traffic between your browser and the server.</p>

    <h2>4. Data Security &amp; Retention</h2>
    <p>All traffic is encrypted in transit over HTTPS/TLS. Private user collections in Firestore are locked to the authenticated owner's verified UID. You may delete individual comics with <strong>Delete comic</strong>, under <strong>More</strong> (…) on the comic, which removes the uploaded files from our server, or permanently delete your entire account and associated data at any time.</p>

    <h2>5. Your Rights &amp; Account Deletion</h2>
    <p>You can delete your account and all synced personal data directly inside KanaPanel under <strong>Profile &amp; Privacy → Delete My Account</strong>, or follow our <a href="/account-deletion">Account &amp; Data Deletion guide</a>.</p>

    <h2>6. Contact &amp; Takedown Requests</h2>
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
    <p>KanaPanel is an open-source accessibility and Japanese reading study tool designed to convert manga dialogue into high-contrast spaced kana, provide dictionary/grammar explanations, and offer natural Japanese pronunciation audio.</p>

    <h2>2. Bring Your Own Content &amp; Copyright Responsibility</h2>
    <ul>
      <li>You may upload PDFs, comic pages, or locally processed Python folders only when you own the rights, have permission, or are using content lawfully permitted for personal study or open distribution.</li>
      <li>All artwork, characters, and story rights belong strictly to their original creators and publishers.</li>
      <li>Do not upload illegal, harmful, explicit, or unauthorized copyrighted material to the shared Community Gallery.</li>
    </ul>

    <h2>3. Reading From a Publisher Link</h2>
    <p>You can paste a link to an episode that a supported publisher offers free of charge, for your own accessible reading and study. KanaPanel names the author and publisher and links to the original page. It does not open paid episodes and does not add linked comics to the Community Gallery. Rights holders can ask us to block a title at the contact address in the <a href="/privacy">Privacy Policy</a>.</p>

    <h2>4. Moderation &amp; DMCA Takedown Policy</h2>
    <p>Every Community Gallery entry includes a <strong>Report / DMCA</strong> action. Creators can delete their own uploads at any time, and administrators review and remove reported or infringing content promptly.</p>

    <h2>5. Cloud AI Credits &amp; Unlimited Local Processing</h2>
    <ul>
      <li>Pre-processed Python manga folders can be uploaded <strong>unlimited times for free</strong> (subject only to fair anti-abuse rate limits).</li>
      <li>Each verified account includes <strong>1 free Cloud AI conversion</strong> (one chapter). You can also use your own Google Gemini key, which Google bills to you directly. Optional one-time credit packs (+2, +5, +10, or +20 comics) are offered strictly to help cover out-of-pocket cloud server and AI OCR costs.</li>
      <li>If Cloud AI OCR fails to process a comic due to a server error, your reserved credit is automatically refunded to your balance.</li>
      <li>Google Play purchases are subject to Google Play's billing and refund policies; web Stripe purchases follow applicable consumer refund laws.</li>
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
      <a class="cta" href="/?open=account-deletion">Open Account Deletion in KanaPanel →</a>
    </section>

    <h2>Steps to Delete Your Account</h2>
    <ol>
      <li>Open <a href="/?open=account-deletion">KanaPanel Account &amp; Privacy Settings</a> (or tap <strong>Profile &amp; Privacy</strong> in the app header/gallery).</li>
      <li>Sign in with the Google account you want to delete (if not already signed in).</li>
      <li>Select the <strong>Account</strong> tab and click <strong>Delete My Account</strong>, then confirm the deletion prompt.</li>
    </ol>

    <h2>Data Deleted Immediately</h2>
    <ul>
      <li>Your Firebase Authentication account record for KanaPanel.</li>
      <li>Your Firestore profile (<code>/users/{uid}</code>), display preferences, reading progress, bookmarks, Language Island vocabulary/sentence cards, and private synced series.</li>
      <li>Every comic file you uploaded, and any Community Gallery series made from them.</li>
      <li>Cached reading data stored in your browser's local storage / IndexedDB on the current device.</li>
    </ul>

    <h2>Data Retained for Legal &amp; Accounting Compliance</h2>
    <p>If you purchased an optional Cloud AI credit pack, Stripe or Google Play retains minimal billing receipts as required by tax and financial regulations. We also keep the number of free Cloud AI conversions used, stored by account ID, so that deleting an account does not reset it. No reading history or uploaded comics are kept.</p>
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
    <p>Open the <strong>Gallery</strong>, sign in, paste the address of a free episode and choose <strong>Make it readable</strong>. Reading the text can take a minute or two.</p>

    <h2>Upload your own comic</h2>
    <p>In the <strong>Gallery</strong>, choose the upload button and pick a PDF or page images.</p>

    <h2>Delete a comic</h2>
    <p>In the <strong>Gallery</strong>, choose <strong>Delete comic</strong> on its card.</p>

    <h2>Phone apps</h2>
    <p>Read the <a href="/app/privacy/">app privacy policy</a> or <a href="/app/account-deletion/">delete an app account</a>.</p>
    `
  );
}
