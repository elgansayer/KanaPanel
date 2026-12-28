import {
  MONTHLY_PLAN,
  stripePaymentIntentId,
  type CloudCreditLedger,
  type CreditGrantOutcome,
  type PlanTerm,
} from './cloudCredits.ts';

/** The shape of the answers below. Without it, Stripe uses the version that the account was made with. */
const STRIPE_VERSION = '2026-12-16.endive';

type Json = Record<string, unknown>;
const child = (value: unknown, key: string) => (value as Json | null | undefined)?.[key];
/** Stripe gives an ID, or the whole object if it was asked to. */
const idOf = (value: unknown, prefix: string): string => {
  const id = value && typeof value === 'object' ? (value as Json).id : value;
  return typeof id === 'string' && new RegExp(`^${prefix}_[a-zA-Z0-9]{1,120}$`).test(id) ? id : '';
};

export interface PlanInvoice {
  accountId: string;
  invoiceId: string;
  paymentIntent?: string;
}

/** A paid month of the plan, or null for any other invoice. Needs `payments`, which Stripe sends only when asked. */
export function readPlanInvoice(invoice: Json): PlanInvoice | null {
  const accountId = child(child(child(invoice.parent, 'subscription_details'), 'metadata'), 'accountId');
  const invoiceId = idOf(invoice.id, 'in');
  if (invoice.status !== 'paid' || !invoiceId || typeof accountId !== 'string' || !accountId) return null;
  if (invoice.billing_reason !== 'subscription_create' && invoice.billing_reason !== 'subscription_cycle') return null;
  const payments = child(invoice.payments, 'data');
  const paid = Array.isArray(payments) ? payments.find((payment: Json) => payment.status === 'paid') : undefined;
  return { accountId, invoiceId, paymentIntent: stripePaymentIntentId(child(child(paid, 'payment'), 'payment_intent')) };
}

/** Whose plan it is and how long it runs. The term is null when it has ended or was never paid. */
export function readPlanTerm(subscription: Json): { accountId: string; term: PlanTerm | null } | null {
  const accountId = child(subscription.metadata, 'accountId');
  if (typeof accountId !== 'string' || !accountId) return null;
  if (!['active', 'past_due', 'unpaid', 'trialing', 'paused'].includes(String(subscription.status))) return { accountId, term: null };
  const items = child(subscription.items, 'data');
  const periodEnd = Number(child(Array.isArray(items) ? items[0] : undefined, 'current_period_end'));
  const cancelAt = Number(subscription.cancel_at ?? 0);
  const until = cancelAt || periodEnd;
  if (!(until > 0)) return { accountId, term: null };
  return {
    accountId,
    term: { until: new Date(until * 1000).toISOString(), stopping: cancelAt > 0 || subscription.cancel_at_period_end === true },
  };
}

/**
 * The monthly plan at Stripe. An event only says that something changed: what counts is what Stripe answers
 * afterwards, because events can arrive twice or in the wrong order.
 */
export class StripePlans {
  constructor(
    private readonly ledger: CloudCreditLedger,
    private readonly apiBase: string,
    private readonly secretKey: () => string
  ) {}

  private async request(method: 'GET' | 'POST' | 'DELETE', path: string, form?: Record<string, string>): Promise<Json | null> {
    const res = await fetch(`${this.apiBase}/v1/${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${this.secretKey()}`,
        'Stripe-Version': STRIPE_VERSION,
        ...(form ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}),
      },
      body: form && new URLSearchParams(form).toString(),
      signal: AbortSignal.timeout(15_000),
    });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`Stripe answered ${res.status} to ${method} ${path.split('?')[0]}`);
    return (await res.json()) as Json;
  }

  /** Adds the conversions of a paid month, once. Null if the invoice is not one. */
  async addPaidMonth(invoice: unknown): Promise<CreditGrantOutcome | null> {
    const id = idOf(invoice, 'in');
    if (!id) return null;
    const answer = await this.request('GET', `invoices/${id}?expand[]=payments`);
    const month = answer && readPlanInvoice(answer);
    if (!month) return null;
    const granted = this.ledger.grantPurchasedCredits({
      uid: month.accountId,
      packId: MONTHLY_PLAN.id,
      paymentRef: month.invoiceId,
      provider: 'stripe',
      paymentIntent: month.paymentIntent,
    });
    await this.refresh(child(child(answer.parent, 'subscription_details'), 'subscription'));
    return granted;
  }

  /** Asks Stripe how long a plan runs, and remembers it. */
  async refresh(subscription: unknown): Promise<void> {
    const id = idOf(subscription, 'sub');
    if (!id) return;
    const answer = await this.request('GET', `subscriptions/${id}`);
    if (answer) this.remember(id, answer);
  }

  /** Lets the plan end after the month that is paid for, or lets it go on after all. */
  async setStopping(accountId: string, stopping: boolean): Promise<void> {
    for (const id of this.ledger.planIds(accountId)) {
      const answer = await this.request('POST', `subscriptions/${id}`, { cancel_at_period_end: String(stopping) });
      if (answer) this.remember(id, answer);
      else this.ledger.setPlan(accountId, id, null);
    }
  }

  /** Ends the plan at once, for somebody who deletes their account. */
  async endNow(accountId: string): Promise<void> {
    for (const id of this.ledger.planIds(accountId)) {
      await this.request('DELETE', `subscriptions/${id}`);
      this.ledger.setPlan(accountId, id, null);
    }
  }

  private remember(id: string, subscription: Json): void {
    const plan = readPlanTerm(subscription);
    if (plan) this.ledger.setPlan(plan.accountId, id, plan.term);
  }
}
