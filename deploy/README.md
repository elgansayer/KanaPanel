# Hosting kanapanel.com

The website and API run as one container, with a second container for the Cloudflare tunnel. No port is
opened on the server. The tunnel sends `kanapanel.com` to `http://app:3000`; Cloudflare redirects
`www.kanapanel.com` to it.

## Files on the server

Everything is in `~/website-ops/kanapanel-web/`:

| Path | Contents |
|---|---|
| `compose.yaml` | Copy of this folder's file |
| `.env` | `KANAPANEL_TAG`, the image version to run |
| `app.env` | `GEMINI_API_KEY`, `ADMIN_EMAILS`, `APP_URL`, `ALLOWED_ORIGINS`; to sell AI conversions also `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET` (mode 600) |
| `tunnel.env` | `TUNNEL_TOKEN` (mode 600) |
| `data/` | Uploaded comics, conversion counts, caches and two secrets. Owned by user ID 1000 |

Never commit the two secret files. `data/` is backed up every night, see below. If `data/private/upload-secret` is lost, new uploads get
different addresses and people can no longer delete their old ones. If `data/billing/account-secret` is lost, paid
credits no longer match their readers, and everyone gets a new free conversion.

## Release a new version

Once per computer, put the server's address in `~/.config/kanapanel/deploy.env`:

```bash
KANAPANEL_SSH=user@host
```

You also need Docker, Bun, SSH access to the server, and `gcloud auth login` with access to the Firebase project. Then:

```bash
npm run deploy
```

It releases the commit you are on, which must be pushed to `main` with nothing uncommitted. It
installs the packages in `bun.lock`, runs `.factory/verify.sh` and `npm run test:site`, publishes `firestore.rules` if they changed, builds the image here because the server is
short of memory, copies it over and restarts the app. If the app does not become healthy, the earlier version is
started again.

`npm run deploy:rules` publishes only the Firestore rules, and makes everybody in `ADMIN_EMAILS` an owner.

## Administrators

Administrators open `https://kanapanel.com/admin`, or **Administration** in the account menu of the website and the app.
They see every uploaded comic with its pictures, words and uploader, can stop sharing or delete it, answer reports, and
add other administrators by email address.

- **Owners** are the addresses in `ADMIN_EMAILS` in `app.env`. They also convert comics without limits. Nobody can remove
  them on `/admin`. After changing the list, run `npm run deploy:rules` and restart the app. To take the rights of an owner
  away, also delete `admins/<address>` in Firestore.
- **Other administrators** are added on `/admin` and kept in the Firestore collection `admins`. They pay for AI
  conversions like everybody else.

The administration page links to PostHog EU for opt-in usage counts and errors, and for reader-submitted problem
reports. Access to PostHog is managed there. `npm run reports` remains available for the same reports in the terminal.

Owners can browse accounts in the **Reader accounts** section. To enable it in production, give a dedicated service
account a custom IAM role with `firebaseauth.users.get` on the KanaPanel Firebase project. Set
`GOOGLE_APPLICATION_CREDENTIALS` in `app.env` to the path of its Application Default Credentials configuration
inside the container. Mount the configuration and any credential files it reads as read-only files accessible to
container user 1000. Keep them outside the repository and the backed-up `data/` directory. Restart the app after
setting the environment variable. Owners with access to the Firebase console can also open Authentication directly
from the administration page.

The address of whoever uploads is kept in `data/private/uploaders/` until their last comic or their account is deleted.
Readers who uploaded nothing since 29 December 2026 have none.

To go back by hand, put the earlier tag in `.env` on the server and run `docker compose up -d`.

## Change the Gemini key

Put the new key in `.env` in the project folder as `GEMINI_API_KEY=...`, then run `npm run deploy:key`. It checks
the key with Google, puts it on the server and restarts the app. Local development reads the same `.env`.

## Sell AI conversions

The website shows its packs when `STRIPE_SECRET_KEY` is in `app.env`. In Stripe, add a webhook to
`https://kanapanel.com/api/billing/stripe-webhook` with these events:

- `checkout.session.completed` and `checkout.session.async_payment_succeeded` add the conversions.
- `charge.refunded` and `charge.dispute.funds_withdrawn` remove those that are not used yet.
- `charge.dispute.funds_reinstated` gives them back.

A restricted key needs write access to Checkout Sessions.

Then run `npm run deploy:stripe`. It asks for the live key and the webhook's secret, checks the key with Stripe, puts
both on the server and restarts the app. To stop selling, remove both lines from `app.env` and run
`docker compose up -d` on the server. The prices are in `src/utils/cloudCredits.ts`.

A tip is a payment that adds nothing. Do not call it a donation: Stripe allows that word only for a charitable purpose.

The prices should stay low and still pay for themselves. Worked out on 28 December 2026: Gemini costs about 1 cent for a
page, so 20 to 35 cents for a usual chapter and about 40 cents for 40 pages. Stripe takes 2.9% and 30 cents. The rest
pays for the server, the voices, the word meanings and the free conversions. A chapter from a link can have 80 pages and
then costs about 80 cents.

The Android app sells nothing. It says in words that the website sells packs, and packs bought there work in the app.

### The monthly plan

The plan (10 conversions each month for $4.99) is built and tested, but not for sale. Before it is:

1. Add the events `invoice.paid`, `customer.subscription.updated` and `customer.subscription.deleted` to the webhook.
   Without them, somebody could pay each month and get conversions for the first month only.
2. Give a restricted key write access to Subscriptions, and read access to Invoices and Payment Intents.
3. Say in `src/utils/legalPages.ts`, `src/components/AccountLegalModal.tsx` and `site/index.html` that the plan renews by
   itself, how to stop it, what happens to unused conversions, and that deleting the account ends it.
4. Put `SELL_MONTHLY_PLAN=true` in `app.env` and release.

A reader stops the plan with one button in the upload window or under *Account, Profile*. Stripe takes 0.7% more for a
plan, so about $4.50 of $4.99 is left, and ten usual chapters cost $2 to $3.50.

## Backups

`npm run backup` copies `data/` from the server to `~/kanapanel-backups/` on this computer and keeps the newest 30.
`npm run backup -- --install` also does it every night at 03:30, or at the next start if the computer was off. Set
`KANAPANEL_BACKUP_DIR` to use another folder. The backup holds both secrets, so keep it private. It does not
hold what is in Firestore: accounts, reading places, bookmarks, saved words and saved panels.

To restore, stop the app on the server (`docker compose stop app`), move the damaged `data/` away, unpack a backup in
`~/website-ops/kanapanel-web/` with `tar -xzf`, and run `docker compose up -d`.

## Publish a free comic

Deploy the gallery reader once with the usual release process. Phone users need a version with this reader.
Subsequent episodes need only the publishing machine's existing SSH access. Signed-in readers see new
episodes first in their language after reloading or returning to the app. The bundled gallery still works
offline. Only bundle a story in a release if it needs to ship offline.

1. In a KanaPanel checkout with dependencies installed, run `npm run gallery:draft -- library-cat`.
   Use a fresh lowercase story ID. The command creates a separate editable copy at
   `~/.local/share/kanapanel/stories/library-cat`. Keep and back up this folder for future edits.
2. In that folder, add the story to `mobile/art/cat-stories.mjs` and its scenes to
   `mobile/art/make_gallery.py`. Run `npm run gallery`, inspect the rendered panels, and localize
   the title and panel descriptions with the cat comics skill. Use the same ID throughout.
3. Back in the checkout, run `npm run gallery:publish -- library-cat` for a local check.
   Add `--live` to publish. The command validates again and sends only this episode to the server.
   If SSH disconnects, check the server directory before retrying.
4. Reload `/app/comics` while signed in and open the episode. Check the title, first panel and speech.

The publisher stages files inside the app container's persistent volume, then renames the folder to
`data/gallery/library-cat`. Existing IDs cannot be overwritten. To withdraw it, move the whole folder
out of `data/gallery/` on the server. Cached copies can remain on devices. Use a new ID for a correction.
The signed-in reader uses `GET /api/gallery?language=th` and `/data/gallery/`. There is no HTTP write route.

## Install dictionaries

KanaPanel can look up definitions by comic language and the reader's translation language.
Source languages include English, Japanese, Chinese, Korean, Thai, Arabic, Spanish, French,
German, Italian, Portuguese, Czech, Greek, Indonesian, Dutch, Polish, Russian, Turkish and
Vietnamese. Both Chinese scripts use the same headword index. A missing pack or entry uses the
reader's usual translation service in their chosen language.

Get Wiktionary JSONL data from the [Kaikki download page](https://kaikki.org/dictionary/rawdata.html)
and record each Wiktionary dump date. The compressed full English download is about 3 GB.
To build definitions in another language, use the raw data for that Wiktionary edition. The
download page lists editions including French, German, Italian, Portuguese and Spanish.

Build the indexes on a workstation with Node and KanaPanel's dependencies installed. Choose an
output directory without an existing copy of the pairs you are building. List the source language
codes you want to build, and pass `--target` for glosses in languages other than English.

```bash
curl -fL https://kaikki.org/dictionary/raw-wiktextract-data.jsonl.gz -o wiktionary.jsonl.gz
npx tsx scripts/build-dictionaries.ts 2026-10-01 wiktionary.jsonl.gz dictionaries en ja zh ko th ar
npx tsx scripts/build-dictionaries.ts 2026-10-01 wiktionary.jsonl.gz dictionaries es fr de it pt nl pl ru
curl -fL https://kaikki.org/dictionary/downloads/fr/fr-extract.jsonl.gz -o wiktionary-fr.jsonl.gz
npx tsx scripts/build-dictionaries.ts 2026-12-01 wiktionary-fr.jsonl.gz dictionaries en ja es fr --target=fr --skip-invalid-lines
```

Replace the example dates with those shown for the downloads. The French dump dated 2026-12-01 has
malformed records. Use `--skip-invalid-lines` for affected dumps and record the count the importer prints.
The importer accepts per-language JSONL when available. It indexes definitions, listed spellings and inflections and records the original
Wiktionary headwords and edition for attribution. It creates a sharded server index and a downloadable
pack of up to about 24 MiB for each source and definition language pair.

Copy the built language directories into `data/dictionaries/` in the deployment directory so
the app can read `/app/data/dictionaries/<source>/pack.json` for English definitions and
`/app/data/dictionaries/localized/<target>/<source>/pack.json` for other definitions. Keep the
shards and snapshot next to each pack. Set `KANAPANEL_DICTIONARIES_DIR` in `app.env` if you use a different path inside the container.
Leave all files readable by container user 1000. When updating, stage a full directory, replace
the old directory and restart the app to clear its in-memory index. No data migration is
required. Downloads return 404 when the requested source and definition language pair has no installed pack.

Definitions and forms are adapted from [Wiktionary](https://www.wiktionary.org/),
extracted by [Wiktextract](https://github.com/tatuylonen/wiktextract) through
[Kaikki](https://kaikki.org/dictionary/), and remain available under
[CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). The UI links the originating
entries and carries attribution into saved vocabulary and exports. The importer does not use
quotations, usage examples or audio from the source.

## Background conversion pilot

Set `KANAPANEL_BACKGROUND_OCR=1` in `app.env` to accept background image uploads for signed-in readers. Leave it unset to keep accepting only foreground conversions. Pending jobs still reconcile when submissions are disabled. The pilot uses the server Gemini key, accepts up to 24 image pages and enforces the provider inline size limit. A completed conversion that costs one credit earns one free background conversion if the credit is valid when the job completes. If a Stripe dispute is open at completion, the job consumes the credit and the reward is skipped. A later dispute win restores any unused credits from the purchase and leaves that completed job without a reward. The same mounted `data/` directory must be available across app restarts. Keep one app instance, as with the existing credit ledger.

Start with test accounts. Check the advertised price, a restart during a pending job, completion and private import, and the returned credit after a failed job. Ready results stay available for private import until claimed or the account is deleted. Temporary input and job receipts are under `data/private/background-ocr/`; keep this directory private. A provider submission without a receipt is looked up by its unique display name before further processing. Uncertain requests are never automatically sent twice. If the app cannot reconcile the job in two days, it returns the credit and removes staged pages.
