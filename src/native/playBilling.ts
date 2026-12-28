import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { getFirebaseAuthHeaders } from '../firebase';
import type { CloudQuotaStatus } from '../types/reader';
import { resolveApiUrl } from '../utils/profileStorage';
import { msg, t } from '../i18n/messages';

export interface PlayProduct {
  sku: string;
  /** In the reader's own money, as Google Play writes it. */
  price: string;
}

interface PlayPurchase {
  sku: string;
  token: string;
  /** The reader chose to pay later, for example in cash at a shop. */
  pending: boolean;
}

interface PlayBillingPlugin {
  products(options: { skus: string[] }): Promise<{ products: PlayProduct[] }>;
  /** Fails with the code `cancelled`, `owned` (bought before, but not finished) or `failed`. */
  buy(options: { sku: string; accountId: string }): Promise<{ purchases: PlayPurchase[] }>;
  unfinished(): Promise<{ purchases: PlayPurchase[] }>;
  addListener(event: 'purchased', listener: () => void): Promise<PluginListenerHandle>;
}

export const PlayBilling = registerPlugin<PlayBillingPlugin>('PlayBilling');

/** Only the Android app has it: see `PlayBillingPlugin.java`. */
export const hasPlayBilling = Capacitor.isPluginAvailable('PlayBilling');

export interface FinishedPurchases {
  added: number;
  /** A payment that has not arrived yet. */
  pending: boolean;
  /** The balance after the last pack that the server accepted. */
  quota?: CloudQuotaStatus;
}

/** Lets the server check each purchase with Google and add its conversions. Safe to repeat. */
async function finish(purchases: PlayPurchase[]): Promise<FinishedPurchases> {
  const result: FinishedPurchases = { added: 0, pending: purchases.some((p) => p.pending) };
  let problem = '';
  for (const { sku, token } of purchases.filter((p) => !p.pending)) {
    try {
      const res = await fetch(resolveApiUrl('/api/billing/play-verify'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(await getFirebaseAuthHeaders()) },
        body: JSON.stringify({ sku, purchaseToken: token }),
      });
      const data = (await res.json()) as {
        creditsAdded?: number;
        pending?: boolean;
        quota?: CloudQuotaStatus;
        error?: string;
      };
      if (!res.ok) problem = data.error || msg('KanaPanel could not check the purchase.');
      result.added += data.creditsAdded ?? 0;
      result.pending ||= Boolean(data.pending);
      result.quota = data.quota ?? result.quota;
    } catch {
      problem =
        msg('Google Play has your payment, but KanaPanel could not be reached. Your conversions are added the next time you open the app. Do not pay again.');
    }
  }
  if (problem && !result.quota) throw new Error(problem);
  return result;
}

/** Finishes what was paid for while the internet or the app stopped, or in a shop. */
export async function finishPurchases(): Promise<FinishedPurchases> {
  return finish((await PlayBilling.unfinished()).purchases);
}

/** Opens Google's payment sheet. Null if the reader closed it. */
export async function buyPack(sku: string, accountId: string): Promise<FinishedPurchases | null> {
  let purchases: PlayPurchase[];
  try {
    ({ purchases } = await PlayBilling.buy({ sku, accountId }));
  } catch (err) {
    const { code } = err as { code?: string };
    if (code === 'cancelled') return null;
    if (code === 'owned') return finishPurchases();
    console.error('Google Play did not sell the pack:', err);
    throw new Error('Google Play could not open the payment. Nothing was paid. Please try again later.');
  }
  return finish(purchases);
}

/** What to tell the reader, or an empty text if nothing happened. */
export function describePurchases({ added, pending }: FinishedPurchases): string {
  if (added > 0) return t('AI conversions added: {count}. Thank you, this helps pay for the AI and the server.', { count: added });
  return pending
    ? t('Google Play is waiting for your payment. Your conversions are added when it arrives and you open KanaPanel.')
    : '';
}
