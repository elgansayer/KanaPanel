import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

export const FREE_CLOUD_OCR_LIMIT = 1;

export type CreditPackId = 'pack_2' | 'pack_5' | 'pack_10' | 'pack_20';

export interface CreditPackDefinition {
  id: CreditPackId;
  credits: number;
  label: string;
  priceCents: number;
  priceDisplay: string;
  stripePriceEnvVar: string;
  popular?: boolean;
}

export const CREDIT_PACKS: readonly CreditPackDefinition[] = [
  {
    id: 'pack_2',
    credits: 2,
    label: '+2 Cloud AI Comics',
    priceCents: 199,
    priceDisplay: '$1.99',
    stripePriceEnvVar: 'STRIPE_PRICE_ID_2',
  },
  {
    id: 'pack_5',
    credits: 5,
    label: '+5 Cloud AI Comics',
    priceCents: 449,
    priceDisplay: '$4.49',
    stripePriceEnvVar: 'STRIPE_PRICE_ID_5',
    popular: true,
  },
  {
    id: 'pack_10',
    credits: 10,
    label: '+10 Cloud AI Comics',
    priceCents: 799,
    priceDisplay: '$7.99',
    stripePriceEnvVar: 'STRIPE_PRICE_ID_10',
  },
  {
    id: 'pack_20',
    credits: 20,
    label: '+20 Cloud AI Comics',
    priceCents: 1499,
    priceDisplay: '$14.99',
    stripePriceEnvVar: 'STRIPE_PRICE_ID_20',
  },
] as const;

/** The monthly plan: a pack that Stripe sells again each month until the reader stops it. Only on the website. */
export const MONTHLY_PLAN = { id: 'monthly', credits: 10, priceCents: 499, priceDisplay: '$4.99' } as const;

/** What a reader can give, in dollars. A tip adds nothing to the account. Only on the website. */
export const TIPS: readonly number[] = [3, 5, 10];

export function getCreditPackById(packId: string): CreditPackDefinition | null {
  return CREDIT_PACKS.find((p) => p.id === packId) ?? null;
}

export interface UserCloudCreditRecord {
  freeUsed: number;
  paidCredits: number;
  totalProcessed: number;
  updatedAt: string;
  /** Free tries left for pages that a paid conversion could not read, by a hash of their address. */
  pageRetries?: Record<string, number>;
  /** By Stripe's subscription ID. More than one only if somebody paid on two pages at the same time. */
  plans?: Record<string, PlanTerm>;
  /** A completed background conversion earned the next background conversion. */
  backgroundReward?: boolean;
}

export interface PlanTerm {
  /** When the next month is paid for, or when the plan ends if it is stopping. */
  until: string;
  stopping: boolean;
}

export interface CloudQuotaSnapshot {
  freeLimit: number;
  freeUsed: number;
  freeRemaining: number;
  paidCredits: number;
  totalRemaining: number;
  totalProcessed: number;
  isUnlimitedAdmin: boolean;
}

interface CreditGrant {
  uid: string;
  packId: CreditPackId | typeof MONTHLY_PLAN.id;
  credits: number;
  provider: 'stripe';
  grantedAt: string;
  /** Stripe's ID, which refunds and disputes name. */
  paymentIntent?: string;
  /** Credits this payment no longer pays for. */
  revoked?: number;
  /** How many were recovered from available or held credits. The others had been used. */
  taken?: number;
}

/** Money that went back to the buyer. */
interface PaymentReversal {
  /** The part that was refunded, from 0 to 1. */
  refunded: number;
  /** `open`: the bank took the money back. `won`: it came back to us, which is final. */
  dispute?: 'open' | 'won';
}

type BackgroundCreditSource = Exclude<CreditSource, 'retry'> | 'reward';

interface BackgroundCredit {
  owner: string;
  source: BackgroundCreditSource;
  status: 'reserved' | 'settled' | 'refunded';
  /** The payment grant that took this hold back while the job was outstanding. */
  revokedBy?: string;
  updatedAt: string;
  inlineUpload?: true;
}

interface PersistedLedgerFile {
  version: 1;
  users: Record<string, UserCloudCreditRecord>;
  processedPaymentRefs: Record<string, CreditGrant>;
  /** By `paymentIntent`. Kept without a grant too, because Stripe may report a refund before the purchase. */
  reversals: Record<string, PaymentReversal>;
  background: Record<string, BackgroundCredit>;
}

/** `retry`: a paid conversion could not read these pages, so they are read again for free. */
export type CreditSource = 'admin' | 'free' | 'paid' | 'retry';
const FREE_RETRIES_PER_PAGE = 3;
const MAX_REMEMBERED_PAGES = 1000;

const pageHashes = (addresses: string[]) => [
  ...new Set(addresses.map((address) => crypto.createHash('sha256').update(address).digest('base64url').slice(0, 22))),
];

/**
 * The name of a reader in the ledger: a keyed hash of their Google account ID. Their Firebase user ID
 * would not do, because it changes when they delete their KanaPanel account and sign in again, which
 * gave them a new free conversion.
 */
export function creditAccountId(googleId: string, secret: Buffer): string {
  if (!googleId) throw new Error('A Google account ID is required.');
  return `g_${crypto.createHmac('sha256', secret).update(`credits:${googleId}`).digest('base64url')}`;
}

export type CreditReserveOutcome =
  | { ok: true; source: CreditSource; quota: CloudQuotaSnapshot }
  | { ok: false; quota: CloudQuotaSnapshot };

export type CreditGrantOutcome =
  | { ok: true; alreadyProcessed: boolean; creditsAdded: number; quota: CloudQuotaSnapshot }
  | { ok: false; error: string };

/**
 * Server-authoritative ledger enforcing:
 * - 1 free Cloud AI comic conversion per Google account (see `creditAccountId`)
 * - Paid credit top-up packs (+2, +5, +10, +20) and the monthly plan, verified strictly server-side
 * - Idempotent payment ref tracking so duplicate Stripe webhooks / Play verifications never double-credit
 * - Atomic disk persistence with mode 0o600
 */
export class CloudCreditLedger {
  private readonly filePath: string;
  private state: PersistedLedgerFile = {
    version: 1,
    users: {},
    processedPaymentRefs: {},
    reversals: {},
    background: {},
  };

  constructor(filePath: string) {
    this.filePath = path.resolve(filePath);
    this.loadFromDisk();
  }

  private loadFromDisk(): void {
    try {
      if (!fs.existsSync(this.filePath)) return;
      const raw = JSON.parse(fs.readFileSync(this.filePath, 'utf-8')) as Partial<PersistedLedgerFile>;
      if (raw && typeof raw === 'object') {
        this.state = {
          version: 1,
          users: raw.users && typeof raw.users === 'object' ? { ...raw.users } : {},
          processedPaymentRefs:
            raw.processedPaymentRefs && typeof raw.processedPaymentRefs === 'object'
              ? { ...raw.processedPaymentRefs }
              : {},
          reversals: raw.reversals && typeof raw.reversals === 'object' ? { ...raw.reversals } : {},
          background: raw.background && typeof raw.background === 'object' ? { ...raw.background } : {},
        };
      }
    } catch {
      // Preserve clean empty state on corrupted/unreadable file
      this.state = { version: 1, users: {}, processedPaymentRefs: {}, reversals: {}, background: {} };
    }
  }

  private persistToDisk(): void {
    const dir = path.dirname(this.filePath);
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const tmpPath = `${this.filePath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(this.state, null, 2), {
      encoding: 'utf-8',
      mode: 0o600,
      flush: true,
    });
    fs.renameSync(tmpPath, this.filePath);
  }

  private ensureRecord(uid: string): UserCloudCreditRecord {
    const existing = this.state.users[uid];
    if (existing) {
      return {
        freeUsed: Math.max(0, Math.min(FREE_CLOUD_OCR_LIMIT, Math.floor(existing.freeUsed || 0))),
        paidCredits: Math.max(0, Math.floor(existing.paidCredits || 0)),
        totalProcessed: Math.max(0, Math.floor(existing.totalProcessed || 0)),
        updatedAt: existing.updatedAt || new Date().toISOString(),
        pageRetries: { ...existing.pageRetries },
        ...(existing.plans ? { plans: { ...existing.plans } } : {}),
        ...(existing.backgroundReward === true && { backgroundReward: true }),
      };
    }
    return {
      freeUsed: 0,
      paidCredits: 0,
      totalProcessed: 0,
      updatedAt: new Date().toISOString(),
    };
  }

  private toSnapshot(record: UserCloudCreditRecord, isAdmin: boolean): CloudQuotaSnapshot {
    const freeRemaining = Math.max(0, FREE_CLOUD_OCR_LIMIT - record.freeUsed);
    const totalRemaining = isAdmin ? 999999 : freeRemaining + record.paidCredits;
    return {
      freeLimit: FREE_CLOUD_OCR_LIMIT,
      freeUsed: record.freeUsed,
      freeRemaining,
      paidCredits: record.paidCredits,
      totalRemaining,
      totalProcessed: record.totalProcessed,
      isUnlimitedAdmin: isAdmin,
    };
  }

  getQuota(uid: string, isAdmin = false): CloudQuotaSnapshot {
    const rec = this.ensureRecord(uid);
    return this.toSnapshot(rec, isAdmin);
  }

  /**
   * Moves what is stored under a Firebase user ID to the reader's Google account: records from before
   * December 2026, and purchases that Stripe reported by user ID.
   */
  adoptRecord(uid: string, accountId: string): void {
    if (uid === accountId || !Object.hasOwn(this.state.users, uid)) return;
    const from = this.ensureRecord(uid);
    const to = this.ensureRecord(accountId);
    this.state.users[accountId] = {
      freeUsed: Math.max(from.freeUsed, to.freeUsed),
      paidCredits: from.paidCredits + to.paidCredits,
      totalProcessed: from.totalProcessed + to.totalProcessed,
      updatedAt: new Date().toISOString(),
      pageRetries: { ...from.pageRetries, ...to.pageRetries },
      ...(from.plans || to.plans ? { plans: { ...from.plans, ...to.plans } } : {}),
      ...((from.backgroundReward || to.backgroundReward) && { backgroundReward: true }),
    };
    delete this.state.users[uid];
    for (const reservation of Object.values(this.state.background)) {
      if (reservation.owner === uid) reservation.owner = accountId;
    }
    for (const grant of Object.values(this.state.processedPaymentRefs)) {
      if (grant.uid === uid) grant.uid = accountId;
    }
    this.persistToDisk();
  }

  backgroundQuote(uid: string, isAdmin: boolean): 0 | 1 | null {
    const rec = this.ensureRecord(uid);
    if (isAdmin || rec.backgroundReward) return 0;
    return rec.freeUsed < FREE_CLOUD_OCR_LIMIT || rec.paidCredits > 0 ? 1 : null;
  }

  /** Debits the quoted credit or consumes a reward in the same write as the receipt. */
  reserveBackground(uid: string, id: string, quote: 0 | 1, isAdmin: boolean): boolean {
    const previous = this.state.background[id];
    if (previous) return previous.owner === uid && previous.status === 'reserved';
    if (this.backgroundQuote(uid, isAdmin) !== quote) return false;
    const rec = this.ensureRecord(uid);
    const source: BackgroundCreditSource = isAdmin ? 'admin' : rec.backgroundReward ? 'reward'
      : rec.freeUsed < FREE_CLOUD_OCR_LIMIT ? 'free' : 'paid';
    if (source === 'free') rec.freeUsed++;
    if (source === 'paid') rec.paidCredits--;
    if (source === 'reward') delete rec.backgroundReward;
    rec.totalProcessed++;
    this.saveBackground(id, rec, { owner: uid, source, status: 'reserved', updatedAt: '' });
    return true;
  }

  /** Holds a credit for a recoverable synchronous upload without consuming a background reward. */
  reserveUploadCredit(uid: string, id: string, isAdmin: boolean): CreditReserveOutcome {
    const rec = this.ensureRecord(uid);
    const prior = this.state.background[id];
    if (prior && (!prior.inlineUpload || prior.owner !== uid || prior.status !== 'refunded')) {
      return { ok: false, quota: this.toSnapshot(rec, isAdmin) };
    }
    const source = isAdmin ? 'admin' : rec.freeUsed < FREE_CLOUD_OCR_LIMIT ? 'free' : rec.paidCredits > 0 ? 'paid' : null;
    if (!source) return { ok: false, quota: this.toSnapshot(rec, isAdmin) };
    if (source === 'free') rec.freeUsed++;
    if (source === 'paid') rec.paidCredits--;
    rec.totalProcessed++;
    this.saveBackground(id, rec, { owner: uid, source, status: 'reserved', updatedAt: '', inlineUpload: true });
    return { ok: true, source, quota: this.toSnapshot(rec, isAdmin) };
  }

  interruptedUploadCredits(): Array<{ id: string; accountId: string }> {
    return Object.entries(this.state.background).flatMap(([id, hold]) =>
      hold.inlineUpload && hold.status === 'reserved' ? [{ id, accountId: hold.owner }] : []);
  }

  settleBackground(uid: string, id: string, failedPages: string[]): void {
    const receipt = this.state.background[id];
    if (!receipt || receipt.owner !== uid || receipt.status !== 'reserved') return;
    const rec = this.ensureRecord(uid);
    if (!receipt.inlineUpload && !receipt.revokedBy && (receipt.source === 'paid' || receipt.source === 'free')) rec.backgroundReward = true;
    if (!receipt.revokedBy && receipt.source !== 'admin') {
      const retries = rec.pageRetries ?? {};
      for (const hash of pageHashes(failedPages)) retries[hash] = FREE_RETRIES_PER_PAGE;
      rec.pageRetries = Object.fromEntries(Object.entries(retries).slice(-MAX_REMEMBERED_PAGES));
    }
    this.saveBackground(id, rec, { ...receipt, status: 'settled' });
  }

  refundBackground(uid: string, id: string): void {
    const receipt = this.state.background[id];
    if (!receipt || receipt.owner !== uid || receipt.status !== 'reserved') return;
    const rec = this.ensureRecord(uid);
    if (receipt.source === 'free') rec.freeUsed = Math.max(0, rec.freeUsed - 1);
    if (receipt.source === 'paid' && !receipt.revokedBy) rec.paidCredits++;
    if (receipt.source === 'reward') rec.backgroundReward = true;
    rec.totalProcessed = Math.max(0, rec.totalProcessed - 1);
    this.saveBackground(id, rec, { ...receipt, status: 'refunded' });
  }

  pruneBackgroundReceipts(now = Date.now()): void {
    const cutoff = now - 14 * 24 * 60 * 60 * 1000;
    const previous = this.state;
    const entries = Object.entries(previous.background);
    const keep = entries.filter(([, receipt]) => receipt.status === 'reserved' || Date.parse(receipt.updatedAt) >= cutoff);
    if (keep.length === entries.length) return;
    this.state = { ...previous, background: Object.fromEntries(keep) };
    try {
      this.persistToDisk();
    } catch (error) {
      this.state = previous;
      throw error;
    }
  }

  private saveBackground(id: string, record: UserCloudCreditRecord, receipt: BackgroundCredit): void {
    const previous = this.state;
    const updatedAt = new Date().toISOString();
    const { revokedBy, ...finishedReceipt } = receipt;
    const grant = revokedBy && previous.processedPaymentRefs[revokedBy];
    // A revoked hold that finished was used. A revoked hold that failed remains reclaimed by the payment.
    const processedPaymentRefs = revokedBy && grant && receipt.status === 'settled'
      ? { ...previous.processedPaymentRefs, [revokedBy]: { ...grant, taken: Math.max(0, (grant.taken ?? 0) - 1) } }
      : previous.processedPaymentRefs;
    this.state = {
      ...previous,
      users: { ...previous.users, [receipt.owner]: { ...record, updatedAt } },
      background: { ...previous.background, [id]: { ...finishedReceipt, updatedAt } },
      processedPaymentRefs,
    };
    try {
      this.persistToDisk();
    } catch (error) {
      this.state = previous;
      throw error;
    }
  }

  /** Remembers how long a monthly plan runs. Null when it has ended. */
  setPlan(accountId: string, subscriptionId: string, term: PlanTerm | null): void {
    const rec = this.ensureRecord(accountId);
    const { [subscriptionId]: _before, ...plans } = rec.plans ?? {};
    if (term) plans[subscriptionId] = term;
    this.state.users[accountId] = { ...rec, plans, updatedAt: new Date().toISOString() };
    this.persistToDisk();
  }

  planIds(accountId: string): string[] {
    return Object.keys(this.ensureRecord(accountId).plans ?? {});
  }

  /** The monthly plan of a reader, or null. Of two plans, the one that goes on counts. */
  getPlan(accountId: string, now = Date.now()): PlanTerm | null {
    const running = Object.values(this.ensureRecord(accountId).plans ?? {}).filter(
      (plan) => !plan.stopping || Date.parse(plan.until) > now
    );
    return running.find((plan) => !plan.stopping) ?? running[0] ?? null;
  }

  /** Takes a credit for reading these pages, or a free try if every one of them still has one. */
  reservePages(uid: string, pages: string[], isAdmin = false): CreditReserveOutcome {
    const rec = this.ensureRecord(uid);
    const retries = rec.pageRetries ?? {};
    const hashes = pageHashes(pages);
    if (isAdmin || hashes.length === 0 || !hashes.every((hash) => retries[hash] > 0)) {
      return this.reserveCredit(uid, isAdmin);
    }
    for (const hash of hashes) retries[hash] -= 1;
    this.saveRetries(uid, rec, retries);
    return { ok: true, source: 'retry', quota: this.toSnapshot(rec, false) };
  }

  /** Records which pages a conversion could not read. Only a credit gives free tries, a try does not. */
  settlePages(uid: string, source: CreditSource, pages: string[], failedPages: string[]): void {
    if (source === 'admin') return;
    const rec = this.ensureRecord(uid);
    const failed = pageHashes(failedPages);
    const done = pageHashes(pages).filter((hash) => !failed.includes(hash));
    const retries = Object.fromEntries(Object.entries(rec.pageRetries ?? {}).filter(([hash]) => !done.includes(hash)));
    if (source !== 'retry') for (const hash of failed) retries[hash] = FREE_RETRIES_PER_PAGE;
    this.saveRetries(uid, rec, retries);
  }

  /** Gives back what `reservePages` took, for a conversion that read nothing. */
  refundPages(uid: string, source: CreditSource, pages: string[], isAdmin = false): CloudQuotaSnapshot {
    if (source !== 'retry') return this.refundCredit(uid, source, isAdmin);
    const rec = this.ensureRecord(uid);
    const retries = rec.pageRetries ?? {};
    for (const hash of pageHashes(pages)) retries[hash] = (retries[hash] ?? 0) + 1;
    this.saveRetries(uid, rec, retries);
    return this.toSnapshot(rec, isAdmin);
  }

  private saveRetries(uid: string, rec: UserCloudCreditRecord, retries: Record<string, number>): void {
    const left = Object.entries(retries).filter(([, tries]) => tries > 0);
    rec.pageRetries = Object.fromEntries(left.slice(-MAX_REMEMBERED_PAGES));
    this.state.users[uid] = rec;
    this.persistToDisk();
  }

  reserveCredit(uid: string, isAdmin = false): CreditReserveOutcome {
    const rec = this.ensureRecord(uid);
    if (isAdmin) {
      rec.totalProcessed += 1;
      rec.updatedAt = new Date().toISOString();
      this.state.users[uid] = rec;
      this.persistToDisk();
      return { ok: true, source: 'admin', quota: this.toSnapshot(rec, true) };
    }

    if (rec.freeUsed < FREE_CLOUD_OCR_LIMIT) {
      rec.freeUsed += 1;
      rec.totalProcessed += 1;
      rec.updatedAt = new Date().toISOString();
      this.state.users[uid] = rec;
      this.persistToDisk();
      return { ok: true, source: 'free', quota: this.toSnapshot(rec, false) };
    }

    if (rec.paidCredits > 0) {
      rec.paidCredits -= 1;
      rec.totalProcessed += 1;
      rec.updatedAt = new Date().toISOString();
      this.state.users[uid] = rec;
      this.persistToDisk();
      return { ok: true, source: 'paid', quota: this.toSnapshot(rec, false) };
    }

    return { ok: false, quota: this.toSnapshot(rec, false) };
  }

  refundCredit(uid: string, source: Exclude<CreditSource, 'retry'>, isAdmin = false): CloudQuotaSnapshot {
    const rec = this.ensureRecord(uid);
    rec.totalProcessed = Math.max(0, rec.totalProcessed - 1);
    if (source === 'free') {
      rec.freeUsed = Math.max(0, rec.freeUsed - 1);
    } else if (source === 'paid') {
      rec.paidCredits += 1;
    }
    rec.updatedAt = new Date().toISOString();
    this.state.users[uid] = rec;
    this.persistToDisk();
    return this.toSnapshot(rec, isAdmin);
  }

  grantPurchasedCredits(params: {
    uid: string;
    packId: CreditPackId | typeof MONTHLY_PLAN.id;
    paymentRef: string;
    provider: 'stripe';
    paymentIntent?: string;
    isAdmin?: boolean;
  }): CreditGrantOutcome {
    const cleanUid = params.uid.trim();
    const cleanRef = params.paymentRef.trim();
    if (!cleanUid || !/^[a-zA-Z0-9_-]{2,128}$/.test(cleanUid)) {
      return { ok: false, error: 'Invalid user ID.' };
    }
    if (!cleanRef || cleanRef.length > 256) {
      return { ok: false, error: 'Invalid payment reference.' };
    }

    const pack = params.packId === MONTHLY_PLAN.id ? MONTHLY_PLAN : getCreditPackById(params.packId);
    if (!pack) {
      return { ok: false, error: 'Unknown credit pack.' };
    }

    const refKey = `${params.provider}:${cleanRef}`;
    const existingGrant = this.state.processedPaymentRefs[refKey];
    if (existingGrant) {
      // Idempotent — never grant credits twice for the same verified transaction
      const rec = this.ensureRecord(cleanUid);
      return {
        ok: true,
        alreadyProcessed: true,
        creditsAdded: 0,
        quota: this.toSnapshot(rec, Boolean(params.isAdmin)),
      };
    }

    const rec = this.ensureRecord(cleanUid);
    rec.paidCredits += pack.credits;
    rec.updatedAt = new Date().toISOString();
    this.state.users[cleanUid] = rec;
    this.state.processedPaymentRefs[refKey] = {
      uid: cleanUid,
      packId: pack.id,
      credits: pack.credits,
      provider: params.provider,
      grantedAt: rec.updatedAt,
      ...(params.paymentIntent ? { paymentIntent: params.paymentIntent } : {}),
    };
    if (params.paymentIntent) this.applyReversal(params.paymentIntent);
    this.persistToDisk();

    return {
      ok: true,
      alreadyProcessed: false,
      creditsAdded: pack.credits,
      quota: this.getQuota(cleanUid, Boolean(params.isAdmin)),
    };
  }

  /**
   * Takes back the credits of a payment that was refunded or disputed, and returns them if the dispute
   * is won. Stripe and Google Play repeat what they report, and Stripe mixes up the order, so the result
   * depends only on what has been reported, not on when.
   */
  reversePayment(paymentIntent: string, change: { refunded?: number; dispute?: 'open' | 'won' }): void {
    if (!/^(pi|play)_[a-zA-Z0-9_]{4,120}$/.test(paymentIntent)) return;
    const known = Object.hasOwn(this.state.reversals, paymentIntent)
      ? this.state.reversals[paymentIntent]
      : { refunded: 0 };
    const refunded = Math.min(1, Math.max(known.refunded, change.refunded ?? 0));
    const dispute = known.dispute === 'won' ? 'won' : (change.dispute ?? known.dispute);
    if (refunded === known.refunded && dispute === known.dispute) return;
    const previous = this.state;
    this.state = {
      ...previous,
      reversals: { ...previous.reversals, [paymentIntent]: { refunded, dispute } },
      users: { ...previous.users },
      processedPaymentRefs: { ...previous.processedPaymentRefs },
      background: { ...previous.background },
    };
    try {
      this.applyReversal(paymentIntent);
      this.persistToDisk();
    } catch (error) {
      this.state = previous;
      throw error;
    }
  }

  private applyReversal(paymentIntent: string): void {
    const reversal = Object.hasOwn(this.state.reversals, paymentIntent) && this.state.reversals[paymentIntent];
    const found = Object.entries(this.state.processedPaymentRefs).find(([, grant]) => grant.paymentIntent === paymentIntent);
    if (!reversal || !found) return;
    const [ref, grant] = found;
    const target = reversal.dispute === 'open' ? grant.credits : Math.floor(grant.credits * reversal.refunded);
    const revoked = grant.revoked ?? 0;
    let taken = grant.taken ?? 0;
    const rec = this.ensureRecord(grant.uid);
    const holds = Object.entries(this.state.background).filter(([, hold]) =>
      hold.owner === grant.uid && hold.source === 'paid' && hold.status === 'reserved'
    );
    if (target > revoked) {
      const available = Math.min(rec.paidCredits, target - revoked);
      const reclaimed = holds.filter(([, hold]) => !hold.revokedBy).slice(0, target - revoked - available);
      for (const [id, hold] of reclaimed) this.state.background[id] = { ...hold, revokedBy: ref };
      rec.paidCredits -= available;
      taken += available + reclaimed.length;
    } else if (target < revoked) {
      const restored = Math.max(0, taken - target);
      const unblocked = holds.filter(([, hold]) => hold.revokedBy === ref).slice(0, restored);
      for (const [id, { revokedBy: _revocation, ...hold }] of unblocked) this.state.background[id] = hold;
      rec.paidCredits += restored - unblocked.length;
      taken -= restored;
    }
    rec.updatedAt = new Date().toISOString();
    this.state.users[grant.uid] = rec;
    this.state.processedPaymentRefs[ref] = { ...grant, revoked: target, taken };
  }
}

export type StripeEventAction =
  | { type: 'grant'; uid: string; packId: CreditPackId; sessionId: string; paymentIntent?: string }
  | { type: 'reverse'; paymentIntent: string; refunded?: number; dispute?: 'open' | 'won' };

/** Stripe gives the ID of a payment, or the whole payment if it was asked to. */
export function stripePaymentIntentId(value: unknown): string | undefined {
  const id = value && typeof value === 'object' ? (value as Record<string, unknown>).id : value;
  return typeof id === 'string' && id.startsWith('pi_') ? id : undefined;
}

/** What a Stripe event means for the ledger, or null if it means nothing. */
export function readStripeEvent(event: Record<string, unknown>): StripeEventAction | null {
  const object = ((event.data as Record<string, unknown> | undefined)?.object ?? {}) as Record<string, unknown>;
  const paymentIntent = stripePaymentIntentId(object.payment_intent);
  switch (event.type) {
    case 'checkout.session.completed':
    // A bank debit is paid some days after the checkout
    case 'checkout.session.async_payment_succeeded': {
      const metadata = (object.metadata ?? {}) as Record<string, unknown>;
      const uid = metadata.uid ?? object.client_reference_id;
      const pack = getCreditPackById(String(metadata.packId ?? ''));
      if (object.payment_status !== 'paid' || !pack) return null;
      if (typeof uid !== 'string' || !uid || typeof object.id !== 'string' || !object.id) return null;
      return { type: 'grant', uid, packId: pack.id, sessionId: object.id, paymentIntent };
    }
    case 'charge.refunded': {
      const amount = Number(object.amount);
      const refunded = Number(object.amount_refunded);
      if (!paymentIntent || !(amount > 0) || !(refunded > 0)) return null;
      return { type: 'reverse', paymentIntent, refunded: refunded / amount };
    }
    case 'charge.dispute.funds_withdrawn':
      return paymentIntent ? { type: 'reverse', paymentIntent, dispute: 'open' } : null;
    case 'charge.dispute.funds_reinstated':
      return paymentIntent ? { type: 'reverse', paymentIntent, dispute: 'won' } : null;
    default:
      return null;
  }
}

/**
 * Verifies a Stripe Webhook `Stripe-Signature` header using HMAC-SHA256
 * with constant-time comparison and a 5-minute replay tolerance window.
 */
export function verifyStripeWebhookSignature(
  rawBody: Buffer | string,
  signatureHeader: string | undefined,
  webhookSecret: string,
  nowSeconds = Math.floor(Date.now() / 1000),
  toleranceSeconds = 300
): { ok: true; timestamp: number } | { ok: false; reason: string } {
  const secret = webhookSecret.trim();
  if (!secret) {
    return { ok: false, reason: 'Webhook secret not configured.' };
  }
  if (!signatureHeader || typeof signatureHeader !== 'string') {
    return { ok: false, reason: 'Missing Stripe-Signature header.' };
  }

  let timestamp = 0;
  const v1Signatures: string[] = [];

  for (const part of signatureHeader.split(',')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const value = part.slice(idx + 1).trim();
    if (key === 't') {
      const parsed = Number.parseInt(value, 10);
      if (Number.isFinite(parsed) && parsed > 0) timestamp = parsed;
    } else if (key === 'v1' && /^[a-f0-9]{64}$/i.test(value)) {
      v1Signatures.push(value.toLowerCase());
    }
  }

  if (!timestamp || v1Signatures.length === 0) {
    return { ok: false, reason: 'Malformed Stripe-Signature header.' };
  }

  if (Math.abs(nowSeconds - timestamp) > toleranceSeconds) {
    return { ok: false, reason: 'Webhook signature timestamp outside replay tolerance.' };
  }

  const bodyText = Buffer.isBuffer(rawBody) ? rawBody.toString('utf-8') : rawBody;
  const expectedHex = crypto
    .createHmac('sha256', secret)
    .update(`${timestamp}.${bodyText}`, 'utf-8')
    .digest('hex');
  const expectedBuf = Buffer.from(expectedHex, 'hex');

  for (const candidateHex of v1Signatures) {
    const candidateBuf = Buffer.from(candidateHex, 'hex');
    if (
      candidateBuf.length === expectedBuf.length &&
      crypto.timingSafeEqual(candidateBuf, expectedBuf)
    ) {
      return { ok: true, timestamp };
    }
  }

  return { ok: false, reason: 'Invalid Stripe webhook signature.' };
}

/**
 * Validates and builds the `/.well-known/assetlinks.json` payload for Google Play Store
 * Trusted Web Activity (TWA) domain verification.
 */
export function buildAndroidAssetLinks(
  packageNameRaw: string | undefined,
  fingerprintsRaw: string | undefined
): Array<{
  relation: string[];
  target: { namespace: string; package_name: string; sha256_cert_fingerprints: string[] };
}> {
  const packageName = (packageNameRaw || '').trim();
  if (!packageName || !/^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z][a-zA-Z0-9_]*)+$/.test(packageName)) {
    return [];
  }

  const fingerprints = (fingerprintsRaw || '')
    .split(',')
    .map((fp) => fp.trim().toUpperCase())
    .filter((fp) => /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(fp));

  if (fingerprints.length === 0) return [];

  return [
    {
      relation: ['delegate_permission/common.handle_all_urls'],
      target: {
        namespace: 'android_app',
        package_name: packageName,
        sha256_cert_fingerprints: fingerprints,
      },
    },
  ];
}
