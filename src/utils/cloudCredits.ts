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
  playSku: string;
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
    playSku: 'kanapanel_credits_2',
    stripePriceEnvVar: 'STRIPE_PRICE_ID_2',
  },
  {
    id: 'pack_5',
    credits: 5,
    label: '+5 Cloud AI Comics',
    priceCents: 449,
    priceDisplay: '$4.49',
    playSku: 'kanapanel_credits_5',
    stripePriceEnvVar: 'STRIPE_PRICE_ID_5',
    popular: true,
  },
  {
    id: 'pack_10',
    credits: 10,
    label: '+10 Cloud AI Comics',
    priceCents: 799,
    priceDisplay: '$7.99',
    playSku: 'kanapanel_credits_10',
    stripePriceEnvVar: 'STRIPE_PRICE_ID_10',
  },
  {
    id: 'pack_20',
    credits: 20,
    label: '+20 Cloud AI Comics',
    priceCents: 1499,
    priceDisplay: '$14.99',
    playSku: 'kanapanel_credits_20',
    stripePriceEnvVar: 'STRIPE_PRICE_ID_20',
  },
] as const;

export function getCreditPackById(packId: string): CreditPackDefinition | null {
  return CREDIT_PACKS.find((p) => p.id === packId) ?? null;
}

export function getCreditPackByPlaySku(sku: string): CreditPackDefinition | null {
  return CREDIT_PACKS.find((p) => p.playSku === sku) ?? null;
}

export interface UserCloudCreditRecord {
  freeUsed: number;
  paidCredits: number;
  totalProcessed: number;
  updatedAt: string;
  /** Free retries left for chapters that were paid for, by `series/chapter`. */
  chapterRetries?: Record<string, number>;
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

interface PersistedLedgerFile {
  version: 1;
  users: Record<string, UserCloudCreditRecord>;
  processedPaymentRefs: Record<
    string,
    {
      uid: string;
      packId: CreditPackId;
      credits: number;
      provider: 'stripe' | 'google-play';
      grantedAt: string;
    }
  >;
}

/** `retry`: the chapter was already paid for and is read again to fill in pages that failed. */
export type CreditSource = 'admin' | 'free' | 'paid' | 'retry';
const FREE_RETRIES_PER_CHAPTER = 3;
const MAX_REMEMBERED_CHAPTERS = 200;

export type CreditReserveOutcome =
  | { ok: true; source: CreditSource; quota: CloudQuotaSnapshot }
  | { ok: false; quota: CloudQuotaSnapshot };

export type CreditGrantOutcome =
  | { ok: true; alreadyProcessed: boolean; creditsAdded: number; quota: CloudQuotaSnapshot }
  | { ok: false; error: string };

/**
 * Server-authoritative ledger enforcing:
 * - 1 free Cloud AI comic conversion per verified user UID
 * - Paid credit top-up packs (+2, +5, +10, +20) verified strictly server-side
 * - Idempotent payment ref tracking so duplicate Stripe webhooks / Play verifications never double-credit
 * - Atomic disk persistence with mode 0o600
 */
export class CloudCreditLedger {
  private readonly filePath: string;
  private state: PersistedLedgerFile = {
    version: 1,
    users: {},
    processedPaymentRefs: {},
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
        };
      }
    } catch {
      // Preserve clean empty state on corrupted/unreadable file
      this.state = { version: 1, users: {}, processedPaymentRefs: {} };
    }
  }

  private persistToDisk(): void {
    const dir = path.dirname(this.filePath);
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const tmpPath = `${this.filePath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(this.state, null, 2), {
      encoding: 'utf-8',
      mode: 0o600,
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
        chapterRetries: { ...existing.chapterRetries },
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

  /** Takes a credit for a chapter, or uses one of the free retries of a chapter already paid for. */
  reserveChapter(uid: string, chapterKey: string, isAdmin = false): CreditReserveOutcome {
    const rec = this.ensureRecord(uid);
    const retries = rec.chapterRetries?.[chapterKey] ?? 0;
    if (isAdmin || retries < 1) return this.reserveCredit(uid, isAdmin, chapterKey);
    this.setRetries(rec, chapterKey, retries - 1);
    this.state.users[uid] = rec;
    this.persistToDisk();
    return { ok: true, source: 'retry', quota: this.toSnapshot(rec, false) };
  }

  refundChapter(uid: string, chapterKey: string, source: CreditSource, isAdmin = false): CloudQuotaSnapshot {
    const rec = this.ensureRecord(uid);
    this.setRetries(rec, chapterKey, source === 'retry' ? (rec.chapterRetries?.[chapterKey] ?? 0) + 1 : 0);
    this.state.users[uid] = rec;
    if (source !== 'retry') return this.refundCredit(uid, source, isAdmin);
    this.persistToDisk();
    return this.toSnapshot(rec, isAdmin);
  }

  private setRetries(rec: UserCloudCreditRecord, chapterKey: string, retries: number): void {
    const others = Object.entries(rec.chapterRetries ?? {}).filter(([key]) => key !== chapterKey);
    if (retries > 0) others.push([chapterKey, retries]);
    rec.chapterRetries = Object.fromEntries(others.slice(-MAX_REMEMBERED_CHAPTERS));
  }

  reserveCredit(uid: string, isAdmin = false, chapterKey?: string): CreditReserveOutcome {
    const rec = this.ensureRecord(uid);
    if (chapterKey && !isAdmin && this.toSnapshot(rec, false).totalRemaining > 0) {
      this.setRetries(rec, chapterKey, FREE_RETRIES_PER_CHAPTER);
    }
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
    packId: CreditPackId;
    paymentRef: string;
    provider: 'stripe' | 'google-play';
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

    const pack = getCreditPackById(params.packId);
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
    };
    this.persistToDisk();

    return {
      ok: true,
      alreadyProcessed: false,
      creditsAdded: pack.credits,
      quota: this.toSnapshot(rec, Boolean(params.isAdmin)),
    };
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
