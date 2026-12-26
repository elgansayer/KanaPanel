// Succeeds only if Google Play accepts the service account whose key is in KEY_FILE. Used by deploy-play.sh.
import fs from 'node:fs';
import { GooglePlay, readPlayServiceAccount } from '../src/utils/playPurchases';

const account = readPlayServiceAccount(fs.readFileSync(process.env.KEY_FILE ?? '').toString('base64'));
if (!account) throw new Error('This is not the key file of a service account.');
await new GooglePlay(account).getVoidedTokens();
