import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { afterEach, describe, it, mock } from 'node:test';
import { GooglePlay, playPaymentId, readPlayServiceAccount } from './playPurchases';

const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const account = {
  client_email: 'shop@example.test',
  private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
  token_uri: 'https://google.test/token',
};
const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64');

/** Answers like Google: `answers` by the end of the address. Returns what was asked. */
function pretendGoogle(answers: Record<string, [status: number, body: unknown]>) {
  const asked: Array<{ url: string; method: string; body: URLSearchParams | undefined }> = [];
  mock.method(globalThis, 'fetch', async (url: string, init: RequestInit = {}) => {
    asked.push({ url, method: init.method ?? 'GET', body: init.body as URLSearchParams | undefined });
    if (url === account.token_uri) return Response.json({ access_token: 'access', expires_in: 3600 });
    assert.equal((init.headers as Record<string, string>).Authorization, 'Bearer access');
    const found = Object.entries(answers).find(([end]) => url.endsWith(end));
    return Response.json(found?.[1][1] ?? {}, { status: found?.[1][0] ?? 500 });
  });
  return asked;
}

afterEach(() => mock.restoreAll());

describe('readPlayServiceAccount', () => {
  it('reads a key file and refuses anything else', () => {
    assert.deepEqual(readPlayServiceAccount(encode({ ...account, type: 'service_account' })), account);
    for (const wrong of ['', 'not base64', encode({}), encode({ ...account, private_key: 'damaged' })]) {
      assert.equal(readPlayServiceAccount(wrong), null);
    }
  });
});

describe('GooglePlay', () => {
  it('signs in once with a claim that Google can check', async () => {
    const asked = pretendGoogle({ '/tokens/abc': [200, { purchaseState: 0, obfuscatedExternalAccountId: 'g_1' }], ':consume': [204, null] });
    const play = new GooglePlay(account);
    assert.deepEqual(await play.getPurchase('kanapanel_credits_2', 'abc'), { state: 'purchased', accountId: 'g_1' });
    await play.consume('kanapanel_credits_2', 'abc').catch(() => {});
    const signIns = asked.filter((a) => a.url === account.token_uri);
    assert.equal(signIns.length, 1);
    const [header, claim, signature] = signIns[0].body!.get('assertion')!.split('.');
    assert.ok(crypto.verify('RSA-SHA256', Buffer.from(`${header}.${claim}`), publicKey, Buffer.from(signature, 'base64url')));
    const { iss, aud, scope, iat, exp } = JSON.parse(Buffer.from(claim, 'base64url').toString());
    assert.deepEqual([iss, aud, scope, exp - iat], [
      account.client_email, account.token_uri, 'https://www.googleapis.com/auth/androidpublisher', 3600,
    ]);
    assert.equal(asked[1].url, 'https://androidpublisher.googleapis.com/androidpublisher/v3/applications/app.kanapanel.reader/purchases/products/kanapanel_credits_2/tokens/abc');
    assert.equal(asked[2].method, 'POST');
  });

  it('tells an unpaid or unknown purchase from a Google that does not answer', async () => {
    pretendGoogle({
      '/tokens/later': [200, { purchaseState: 2 }],
      '/tokens/cancelled': [200, { purchaseState: 1 }],
      '/tokens/odd': [200, {}],
      '/tokens/unknown': [404, {}],
      '/tokens/forbidden': [403, {}],
    });
    const play = new GooglePlay(account);
    assert.equal((await play.getPurchase('sku', 'later'))?.state, 'pending');
    assert.equal((await play.getPurchase('sku', 'cancelled'))?.state, 'cancelled');
    assert.equal((await play.getPurchase('sku', 'odd'))?.state, 'cancelled');
    assert.equal(await play.getPurchase('sku', 'unknown'), null);
    await assert.rejects(play.getPurchase('sku', 'forbidden'), /403/);
  });

  it('reads every page of refunds', async () => {
    pretendGoogle({
      'maxResults=1000': [200, { voidedPurchases: [{ purchaseToken: 'a' }], tokenPagination: { nextPageToken: 'n/2' } }],
      'token=n%2F2': [200, { voidedPurchases: [{ purchaseToken: 'b' }] }],
    });
    assert.deepEqual(await new GooglePlay(account).getVoidedTokens(), ['a', 'b']);
  });

  it('names a purchase without showing its token', () => {
    assert.match(playPaymentId('secret-token'), /^play_[0-9a-f]{64}$/);
    assert.notEqual(playPaymentId('a'), playPaymentId('b'));
  });
});
