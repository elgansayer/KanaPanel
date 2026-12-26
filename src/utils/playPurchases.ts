import crypto from 'crypto';

/** The app's ID on Google Play. Also in android/app/build.gradle. */
const PACKAGE = 'app.kanapanel.reader';
const TIMEOUT_MS = 15_000;

export interface PlayServiceAccount {
  client_email: string;
  private_key: string;
  token_uri: string;
}

/** Reads GOOGLE_PLAY_SERVICE_ACCOUNT: the JSON key file of a Google service account, as base64. */
export function readPlayServiceAccount(encoded: string): PlayServiceAccount | null {
  try {
    const { client_email, private_key, token_uri } = JSON.parse(
      Buffer.from(encoded, 'base64').toString('utf-8')
    ) as Record<string, unknown>;
    if (typeof client_email !== 'string' || typeof private_key !== 'string' || typeof token_uri !== 'string') return null;
    crypto.createPrivateKey(private_key); // Throws if it is damaged
    return { client_email, private_key, token_uri };
  } catch {
    return null;
  }
}

/** The name of a purchase in the credit ledger. A hash, because whoever has the token can ask Google about it. */
export const playPaymentId = (purchaseToken: string): string =>
  `play_${crypto.createHash('sha256').update(purchaseToken).digest('hex')}`;

export interface PlayPurchase {
  state: 'purchased' | 'cancelled' | 'pending';
  /** The reader that the app named when the payment sheet opened. */
  accountId: string;
}

/** Asks Google Play about purchases. Throws when Google does not answer or refuses the service account. */
export class GooglePlay {
  private accessToken: { value: string; expiresAt: number } | null = null;

  constructor(
    private readonly account: PlayServiceAccount,
    private readonly apiBase = 'https://androidpublisher.googleapis.com'
  ) {}

  /** Null if Google does not know this purchase. */
  async getPurchase(sku: string, purchaseToken: string): Promise<PlayPurchase | null> {
    const res = await this.request(this.purchasePath(sku, purchaseToken));
    if ([400, 404, 410].includes(res.status)) return null;
    if (!res.ok) throw new Error(`Google Play answered ${res.status} to a purchase check.`);
    const data = (await res.json()) as { purchaseState?: number; obfuscatedExternalAccountId?: string };
    return {
      state: data.purchaseState === 0 ? 'purchased' : data.purchaseState === 2 ? 'pending' : 'cancelled',
      accountId: data.obfuscatedExternalAccountId ?? '',
    };
  }

  /** Marks a purchase as used, so the pack can be bought again. Google refunds what nobody marks within 3 days. */
  async consume(sku: string, purchaseToken: string): Promise<void> {
    const res = await this.request(`${this.purchasePath(sku, purchaseToken)}:consume`, 'POST');
    if (!res.ok) throw new Error(`Google Play answered ${res.status} when a purchase was marked as used.`);
  }

  /** The purchases of the last 30 days that were refunded, cancelled or charged back. */
  async getVoidedTokens(): Promise<string[]> {
    const tokens: string[] = [];
    let page = '';
    do {
      const res = await this.request(`purchases/voidedpurchases?maxResults=1000${page && `&token=${encodeURIComponent(page)}`}`);
      if (!res.ok) throw new Error(`Google Play answered ${res.status} to a refund check.`);
      const data = (await res.json()) as {
        voidedPurchases?: Array<{ purchaseToken?: string }>;
        tokenPagination?: { nextPageToken?: string };
      };
      for (const { purchaseToken } of data.voidedPurchases ?? []) if (purchaseToken) tokens.push(purchaseToken);
      page = data.tokenPagination?.nextPageToken ?? '';
    } while (page);
    return tokens;
  }

  private purchasePath(sku: string, purchaseToken: string): string {
    return `purchases/products/${encodeURIComponent(sku)}/tokens/${encodeURIComponent(purchaseToken)}`;
  }

  private async request(path: string, method = 'GET'): Promise<Response> {
    return fetch(`${this.apiBase}/androidpublisher/v3/applications/${PACKAGE}/${path}`, {
      method,
      headers: { Authorization: `Bearer ${await this.getAccessToken()}` },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  }

  private async getAccessToken(): Promise<string> {
    if (this.accessToken && this.accessToken.expiresAt > Date.now()) return this.accessToken.value;
    const now = Math.floor(Date.now() / 1000);
    const encode = (part: object) => Buffer.from(JSON.stringify(part)).toString('base64url');
    const claim = `${encode({ alg: 'RS256', typ: 'JWT' })}.${encode({
      iss: this.account.client_email,
      scope: 'https://www.googleapis.com/auth/androidpublisher',
      aud: this.account.token_uri,
      iat: now,
      exp: now + 3600,
    })}`;
    const signature = crypto.sign('RSA-SHA256', Buffer.from(claim), this.account.private_key).toString('base64url');
    const res = await fetch(this.account.token_uri, {
      method: 'POST',
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion: `${claim}.${signature}`,
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`Google refused the Play service account (${res.status}).`);
    const { access_token, expires_in } = (await res.json()) as { access_token: string; expires_in: number };
    this.accessToken = { value: access_token, expiresAt: Date.now() + (expires_in - 60) * 1000 };
    return access_token;
  }
}
