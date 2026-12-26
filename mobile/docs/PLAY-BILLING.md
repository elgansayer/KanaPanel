# Selling AI conversions in the Android app

From version 1.2.0 the Android app can sell the same packs as the website, through Google Play. Google does not
allow another way to pay in the app, and the app must not mention that the website sells packs too.

**Selling is off.** The packs appear only when both are true:

- the server has `GOOGLE_PLAY_SERVICE_ACCOUNT`, and
- Google Play has active products with the IDs below.

## How it works

1. `src/native/BuyConversions.tsx` asks Google Play for the packs and shows them with Google's prices, under
   *Add a comic > Read with AI*.
2. `PlayBillingPlugin.java` opens Google's payment sheet. It gives Google the reader's account code from
   `/api/upload/quota`.
3. The app sends the purchase to `/api/billing/play-verify`. The server asks Google whether it is paid and belongs to
   this reader, adds the conversions, and marks the purchase as used so that the pack can be bought again.
4. If the internet or the app stops in between, the app sends the purchase again at the next start. The server counts
   each purchase once. Google refunds a purchase that nobody marks as used within 3 days.
5. Every 6 hours the server reads Google's list of refunds and takes back conversions that were not used.

`npm run test:signed-in play` tests all of this with a pretend Google Play. `npm run test:android` checks that the app
goes on when Google Play does not answer. A real purchase can only be tested after the steps below.

## Products

One-time products, with multi-quantity off. The prices match `CREDIT_PACKS` in `src/utils/cloudCredits.ts`.

| Product ID | Name | Description | Price |
|---|---|---|---|
| `kanapanel_credits_2` | 2 AI conversions | Convert 2 chapters with AI, up to 40 pages each | 1.99 USD |
| `kanapanel_credits_5` | 5 AI conversions | Convert 5 chapters with AI, up to 40 pages each | 4.49 USD |
| `kanapanel_credits_10` | 10 AI conversions | Convert 10 chapters with AI, up to 40 pages each | 7.99 USD |
| `kanapanel_credits_20` | 20 AI conversions | Convert 20 chapters with AI, up to 40 pages each | 14.99 USD |

Google keeps a part of each price as its fee.

## To start selling

1. The payments profile exists already (*Manage account > Payments profile*). **Owner:** check that Google has a bank
   account to pay to, and accept the terms of the 15% service fee there. Without them Google keeps a larger part.
2. Upload the 1.2.0 bundle to internal testing, as in [PLAY-STORE.md](PLAY-STORE.md). Play Console lets nobody add
   products before a bundle with the billing permission is there (seen on 26 December 2026).
3. Add and activate the four products.
4. Make a service account in Google Cloud for this server only, and turn on the *Google Play Android Developer API* in its
   project. In Play Console, *Users and permissions*, invite it for KanaPanel only, with *View financial data, orders and
   cancellation survey responses* and *Manage orders and subscriptions*. New permissions can take a day to work.
5. Download its JSON key and run `npm run deploy:play -- KEY_FILE.json`. The script checks the key with Google, puts it on
   the server and never shows it. Delete the file afterwards.
6. Add the owner's address under *Settings > Licence testing*, install 1.2.0 from internal testing, and buy a pack with
   Google's test card, which costs nothing. The balance must go up at once.
7. Enter the answers for 1.2.0 from [PLAY-CONSOLE-ANSWERS.md](PLAY-CONSOLE-ANSWERS.md) and the new store text.
8. **Owner:** decide when to send it to Google for review.

To stop selling, make the products inactive in Play Console. Removing the setting from the server hides the packs
too, but purchases that are still open could then not be added.
