# Selling AI conversions in the Android app

From version 1.2.0 the Android app can sell the same packs as the website, through Google Play. Google does not
allow another way to pay in the app, and the app must not mention that the website sells packs too.

**State on 27 December 2026:** both conditions below are met, and 1.2.0 is on the internal testing track, which only
the owner's two addresses can use. Everyone else has 1.1.0, which sells nothing. Nobody has bought a pack through
Google Play yet, not even with a test card.

The packs appear only when both are true:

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
| `kanapanel_credits_2` | 2 AI conversions | Convert 2 chapters of a comic with AI, up to 40 pages each | 1.99 USD |
| `kanapanel_credits_5` | 5 AI conversions | Convert 5 chapters of a comic with AI, up to 40 pages each | 4.49 USD |
| `kanapanel_credits_10` | 10 AI conversions | Convert 10 chapters of a comic with AI, up to 40 pages each | 7.99 USD |
| `kanapanel_credits_20` | 20 AI conversions | Convert 20 chapters of a comic with AI, up to 40 pages each | 14.99 USD |

Google keeps a part of each price as its fee.

## To start selling

Done on 27 December 2026:

- 1.2.0 (10200) is on internal testing. Play Console lets nobody add products before a bundle with the billing
  permission is there.
- The four products are active in 174 countries. Google worked out the local prices from the dollar prices.
- The service account `kanapanel-play-server` is in the Google Cloud project named KanaPanel. It has no Google Cloud
  roles. In Play Console it can use KanaPanel only: *View financial data* and *Manage orders and
  subscriptions*, with the two read-only permissions that Google ticks by itself.
- Its key is in `app.env` on the server. To replace it, make a new JSON key, run
  `npm run deploy:play -- KEY_FILE.json`, delete the file, and delete the old key in Google Cloud. The script checks the
  key with Google and never shows it. A new service account can get the answer 401 for the first minute.
- The owner's two addresses are licence testers, so test purchases cost them nothing.
- The new store text and data safety answers are saved and wait under *Publishing overview*.

Still to do:

1. **Owner:** install 1.2.0 from internal testing and buy a pack with Google's test card. The balance must go up at once.
2. **Owner:** agree to the terms of the International Age Rating Coalition (IARC), so that the content rating can be
   answered again with "users can buy digital goods: Yes". See [PLAY-CONSOLE-ANSWERS.md](PLAY-CONSOLE-ANSWERS.md).
3. **Owner:** in *Manage account > Payments profile*, check that Google has a bank account to pay to, and accept the terms
   of the 15% service fee. Without them Google keeps a larger part.
4. **Owner:** decide when 1.2.0 goes to the closed test and to Google for review. The store text and data safety answers
   that are waiting describe 1.2.0, so send them together with it.

To stop selling, make the products inactive in Play Console. Removing the setting from the server hides the packs
too, but purchases that are still open could then not be added.
