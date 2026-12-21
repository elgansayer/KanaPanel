import assert from 'node:assert/strict';
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { describe, it } from 'node:test';
import {
  buildAndroidAssetLinks,
  CloudCreditLedger,
  CREDIT_PACKS,
  FREE_CLOUD_OCR_LIMIT,
  getCreditPackById,
  getCreditPackByPlaySku,
  verifyStripeWebhookSignature,
} from './cloudCredits.ts';

function makeTempLedgerPath(): { dir: string; file: string } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kanapanel-credits-test-'));
  return { dir, file: path.join(dir, 'cloud_credits.json') };
}

describe('CloudCreditLedger', () => {
  it('grants exactly 2 free Cloud AI uploads and blocks the 3rd until credits are purchased', () => {
    const { dir, file } = makeTempLedgerPath();
    try {
      const ledger = new CloudCreditLedger(file);
      assert.equal(FREE_CLOUD_OCR_LIMIT, 2);

      const initial = ledger.getQuota('user_abc');
      assert.equal(initial.freeRemaining, 2);
      assert.equal(initial.paidCredits, 0);
      assert.equal(initial.totalRemaining, 2);

      const first = ledger.reserveCredit('user_abc');
      assert.equal(first.ok, true);
      if (first.ok) {
        assert.equal(first.source, 'free');
        assert.equal(first.quota.freeRemaining, 1);
        assert.equal(first.quota.totalRemaining, 1);
      }

      const second = ledger.reserveCredit('user_abc');
      assert.equal(second.ok, true);
      if (second.ok) {
        assert.equal(second.source, 'free');
        assert.equal(second.quota.freeRemaining, 0);
        assert.equal(second.quota.totalRemaining, 0);
      }

      // 3rd upload MUST be rejected server-side
      const third = ledger.reserveCredit('user_abc');
      assert.equal(third.ok, false);
      assert.equal(third.quota.totalRemaining, 0);

      // Reload from disk to confirm persistence
      const reloaded = new CloudCreditLedger(file);
      assert.equal(reloaded.getQuota('user_abc').totalRemaining, 0);
      assert.equal(reloaded.getQuota('user_abc').freeUsed, 2);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('refunds reserved free or paid credit when Cloud OCR fails', () => {
    const { dir, file } = makeTempLedgerPath();
    try {
      const ledger = new CloudCreditLedger(file);
      const r1 = ledger.reserveCredit('user_refund');
      assert.equal(r1.ok, true);
      assert.equal(ledger.getQuota('user_refund').freeRemaining, 1);

      const afterRefund = ledger.refundCredit('user_refund', 'free');
      assert.equal(afterRefund.freeRemaining, 2);
      assert.equal(afterRefund.totalProcessed, 0);

      // Grant +2 paid pack, exhaust free 2, use 1 paid, refund 1 paid
      ledger.grantPurchasedCredits({
        uid: 'user_refund',
        packId: 'pack_2',
        paymentRef: 'cs_test_1',
        provider: 'stripe',
      });
      ledger.reserveCredit('user_refund');
      ledger.reserveCredit('user_refund');
      const paidUse = ledger.reserveCredit('user_refund');
      assert.equal(paidUse.ok, true);
      if (paidUse.ok) {
        assert.equal(paidUse.source, 'paid');
        assert.equal(paidUse.quota.paidCredits, 1);
      }
      const paidRefund = ledger.refundCredit('user_refund', 'paid');
      assert.equal(paidRefund.paidCredits, 2);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('grants +2/+5/+10/+20 credit packs idempotently so duplicate webhooks never double-credit', () => {
    const { dir, file } = makeTempLedgerPath();
    try {
      const ledger = new CloudCreditLedger(file);
      assert.deepEqual(
        CREDIT_PACKS.map((p) => p.credits),
        [2, 5, 10, 20]
      );

      const g1 = ledger.grantPurchasedCredits({
        uid: 'user_buyer',
        packId: 'pack_5',
        paymentRef: 'cs_live_unique_999',
        provider: 'stripe',
      });
      assert.equal(g1.ok, true);
      if (g1.ok) {
        assert.equal(g1.alreadyProcessed, false);
        assert.equal(g1.creditsAdded, 5);
        assert.equal(g1.quota.paidCredits, 5);
        assert.equal(g1.quota.totalRemaining, 7);
      }

      // Duplicate webhook with identical session ID must NOT grant again
      const gDup = ledger.grantPurchasedCredits({
        uid: 'user_buyer',
        packId: 'pack_5',
        paymentRef: 'cs_live_unique_999',
        provider: 'stripe',
      });
      assert.equal(gDup.ok, true);
      if (gDup.ok) {
        assert.equal(gDup.alreadyProcessed, true);
        assert.equal(gDup.creditsAdded, 0);
        assert.equal(gDup.quota.paidCredits, 5);
      }

      assert.equal(getCreditPackById('pack_20')?.credits, 20);
      assert.equal(getCreditPackByPlaySku('kanapanel_credits_10')?.id, 'pack_10');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('allows admins unlimited Cloud AI uploads without deducting free/paid quota', () => {
    const { dir, file } = makeTempLedgerPath();
    try {
      const ledger = new CloudCreditLedger(file);
      for (let i = 0; i < 5; i += 1) {
        const res = ledger.reserveCredit('admin_uid', true);
        assert.equal(res.ok, true);
        if (res.ok) {
          assert.equal(res.source, 'admin');
          assert.equal(res.quota.isUnlimitedAdmin, true);
        }
      }
      assert.equal(ledger.getQuota('admin_uid', true).freeUsed, 0);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('verifyStripeWebhookSignature', () => {
  const secret = 'whsec_test_secret_12345';
  const payload = JSON.stringify({ id: 'evt_1', type: 'checkout.session.completed' });

  function sign(body: string, ts: number, sec = secret): string {
    const sig = crypto.createHmac('sha256', sec).update(`${ts}.${body}`, 'utf-8').digest('hex');
    return `t=${ts},v1=${sig}`;
  }

  it('accepts valid HMAC-SHA256 signatures within 5-minute replay window', () => {
    const now = 1_750_000_000;
    const header = sign(payload, now - 30);
    const result = verifyStripeWebhookSignature(payload, header, secret, now);
    assert.equal(result.ok, true);
  });

  it('rejects tampered payloads, wrong secrets, missing headers, and expired timestamps', () => {
    const now = 1_750_000_000;
    const validHeader = sign(payload, now);

    assert.equal(verifyStripeWebhookSignature(payload + ' ', validHeader, secret, now).ok, false);
    assert.equal(verifyStripeWebhookSignature(payload, sign(payload, now, 'wrong'), secret, now).ok, false);
    assert.equal(verifyStripeWebhookSignature(payload, undefined, secret, now).ok, false);
    assert.equal(verifyStripeWebhookSignature(payload, sign(payload, now - 600), secret, now).ok, false);
  });
});

describe('buildAndroidAssetLinks', () => {
  it('returns valid TWA Digital Asset Links JSON for valid package + SHA-256 fingerprint', () => {
    const fp = 'AA:BB:CC:DD:EE:FF:00:11:22:33:44:55:66:77:88:99:AA:BB:CC:DD:EE:FF:00:11:22:33:44:55:66:77:88:99';
    const links = buildAndroidAssetLinks('app.kanapanel.reader', fp);
    assert.equal(links.length, 1);
    assert.equal(links[0].target.package_name, 'app.kanapanel.reader');
    assert.deepEqual(links[0].target.sha256_cert_fingerprints, [fp]);
  });

  it('returns empty array when package or fingerprint is missing or invalid', () => {
    assert.deepEqual(buildAndroidAssetLinks('', 'AA:BB'), []);
    assert.deepEqual(buildAndroidAssetLinks('invalid package!', 'AA:BB'), []);
    assert.deepEqual(buildAndroidAssetLinks('app.kanapanel.reader', 'not-a-sha256'), []);
  });
});
