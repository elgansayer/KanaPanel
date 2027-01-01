import assert from 'node:assert/strict';
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { describe, it } from 'node:test';
import {
  buildAndroidAssetLinks,
  CloudCreditLedger,
  creditAccountId,
  CREDIT_PACKS,
  FREE_CLOUD_OCR_LIMIT,
  getCreditPackById,
  MONTHLY_PLAN,
  readStripeEvent,
  verifyStripeWebhookSignature,
} from './cloudCredits.ts';

function makeTempLedgerPath(): { dir: string; file: string } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kanapanel-credits-test-'));
  return { dir, file: path.join(dir, 'cloud_credits.json') };
}

describe('CloudCreditLedger', () => {
  it('grants 1 free Cloud AI conversion and blocks the 2nd until credits are purchased', () => {
    const { dir, file } = makeTempLedgerPath();
    try {
      const ledger = new CloudCreditLedger(file);
      assert.equal(FREE_CLOUD_OCR_LIMIT, 1);
      assert.equal(ledger.getQuota('user_abc').totalRemaining, 1);

      const first = ledger.reserveCredit('user_abc');
      assert.equal(first.ok && first.source, 'free');
      assert.equal(first.quota.totalRemaining, 0);
      assert.equal(ledger.reserveCredit('user_abc').ok, false);

      // Reload from disk to confirm persistence
      const reloaded = new CloudCreditLedger(file);
      assert.equal(reloaded.getQuota('user_abc').totalRemaining, 0);
      assert.equal(reloaded.getQuota('user_abc').freeUsed, 1);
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
      assert.equal(ledger.getQuota('user_refund').freeRemaining, 0);

      const afterRefund = ledger.refundCredit('user_refund', 'free');
      assert.equal(afterRefund.freeRemaining, 1);
      assert.equal(afterRefund.totalProcessed, 0);

      // Grant +2 paid pack, exhaust the free one, use 1 paid, refund 1 paid
      ledger.grantPurchasedCredits({
        uid: 'user_refund',
        packId: 'pack_2',
        paymentRef: 'cs_test_1',
        provider: 'stripe',
      });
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

  it('gives free tries only for the exact pages a paid conversion could not read', () => {
    const { dir, file } = makeTempLedgerPath();
    try {
      const ledger = new CloudCreditLedger(file);
      const source = (pages: string[]) => {
        const outcome = ledger.reservePages('reader', pages);
        return outcome.ok ? outcome.source : 'refused';
      };
      assert.equal(source(['/a', '/b', '/c']), 'free');
      assert.equal(source(['/b']), 'refused', 'nothing is free while the conversion still runs');
      ledger.settlePages('reader', 'free', ['/a', '/b', '/c'], ['/b', '/c']);
      assert.equal(source(['/a', '/b', '/c']), 'refused', 'pages that were read are not free again');
      assert.equal(source(['/other']), 'refused');

      assert.equal(new CloudCreditLedger(file).reservePages('reader', ['/b', '/c']).ok, true, 'kept on disk');
      assert.equal(source(['/b', '/c']), 'retry');
      ledger.settlePages('reader', 'retry', ['/b', '/c'], ['/c']);
      assert.equal(source(['/b']), 'refused', 'a page read on the second try is done');
      assert.deepEqual([source(['/c']), source(['/c']), source(['/c'])], ['retry', 'retry', 'refused']);
      ledger.refundPages('reader', 'retry', ['/c']);
      assert.equal(source(['/c']), 'retry', 'a try that read nothing is given back');
      ledger.settlePages('reader', 'retry', ['/c'], ['/c']);
      assert.equal(source(['/c']), 'refused', 'a failed try does not give new ones');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('gives a failed conversion its credit back, without free tries', () => {
    const { dir, file } = makeTempLedgerPath();
    try {
      const ledger = new CloudCreditLedger(file);
      for (let i = 0; i < 5; i += 1) {
        const outcome = ledger.reservePages('reader', ['/a']);
        assert.equal(outcome.ok && outcome.source, 'free');
        ledger.refundPages('reader', 'free', ['/a']);
      }
      assert.equal(ledger.getQuota('reader').totalRemaining, 1);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('keeps one free conversion and all paid credits when an account is deleted and made again', () => {
    const { dir, file } = makeTempLedgerPath();
    try {
      const secret = crypto.randomBytes(32);
      const account = creditAccountId('google-1', secret);
      assert.equal(account, creditAccountId('google-1', secret));
      assert.notEqual(account, creditAccountId('google-2', secret));
      assert.ok(!account.includes('google-1'));

      const ledger = new CloudCreditLedger(file);
      ledger.reserveCredit('old-uid');
      ledger.grantPurchasedCredits({ uid: 'old-uid', packId: 'pack_5', paymentRef: 'cs_1', provider: 'stripe' });
      ledger.adoptRecord('old-uid', account);
      assert.equal(ledger.getQuota(account).freeRemaining, 0);
      assert.equal(ledger.getQuota(account).paidCredits, 5);

      ledger.adoptRecord('new-uid', account);
      assert.equal(ledger.getQuota(account).totalRemaining, 5, 'a new user ID brings nothing new');
      // Stripe reports a purchase by user ID, and may do so twice
      for (let i = 0; i < 2; i += 1) {
        ledger.grantPurchasedCredits({ uid: 'new-uid', packId: 'pack_2', paymentRef: 'cs_2', provider: 'stripe' });
        ledger.adoptRecord('new-uid', account);
      }
      const saved = new CloudCreditLedger(file).getQuota(account);
      assert.deepEqual([saved.freeRemaining, saved.paidCredits], [0, 7]);
      assert.ok(!fs.readFileSync(file, 'utf-8').includes('"old-uid": {\n      "freeUsed"'));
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
        assert.equal(g1.quota.totalRemaining, 6);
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
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('takes back the credits of a refunded or disputed payment, whatever the order of the events', () => {
    const { dir, file } = makeTempLedgerPath();
    try {
      const ledger = new CloudCreditLedger(file);
      const buy = (uid: string, n: number) =>
        ledger.grantPurchasedCredits({
          uid, packId: 'pack_5', paymentRef: `cs_${n}`, provider: 'stripe', paymentIntent: `pi_test${n}`,
        });
      const paid = (uid: string) => new CloudCreditLedger(file).getQuota(uid).paidCredits;

      // Bought under a user ID, then moved to the reader's account
      buy('uid-a', 1);
      ledger.adoptRecord('uid-a', 'account-a');
      ledger.reversePayment('pi_test1', { refunded: 0.5 });
      assert.equal(paid('account-a'), 3, 'half of 5 is 2 whole credits');
      ledger.reversePayment('pi_test1', { refunded: 1 });
      ledger.reversePayment('pi_test1', { refunded: 0.5 });
      assert.equal(paid('account-a'), 0, 'an older event does not give credits back');
      assert.equal(paid('uid-a'), 0);

      // Used credits are not taken from another purchase, however often Stripe reports it
      buy('user-b', 2);
      for (let i = 0; i < 3; i += 1) ledger.reserveCredit('user-b'); // one free, two paid
      ledger.reversePayment('pi_test2', { dispute: 'open' });
      assert.equal(paid('user-b'), 0);
      buy('user-b', 3);
      ledger.reversePayment('pi_test2', { dispute: 'open' });
      assert.equal(paid('user-b'), 5);
      ledger.reversePayment('pi_test2', { dispute: 'won' });
      assert.equal(paid('user-b'), 8, 'only the three that were taken come back');
      ledger.reversePayment('pi_test2', { dispute: 'open' });
      assert.equal(paid('user-b'), 8, 'a won dispute is over');

      // The refund is reported before the purchase
      ledger.reversePayment('pi_test4', { refunded: 1 });
      buy('user-c', 4);
      buy('user-c', 4);
      assert.equal(paid('user-c'), 0);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('does not return a paid background hold reclaimed by a refund, once or after restart', () => {
    const { dir, file } = makeTempLedgerPath();
    try {
      const account = 'paid-reader';
      const ledger = new CloudCreditLedger(file);
      ledger.reserveCredit(account); // Free conversion used.
      ledger.grantPurchasedCredits({ uid: account, packId: 'pack_2', paymentRef: 'cs_paid', provider: 'stripe', paymentIntent: 'pi_hold_full' });
      assert.equal(ledger.reserveCredit(account).ok, true);
      assert.equal(ledger.reserveBackground(account, 'last-credit', 1, false), true);
      ledger.reversePayment('pi_hold_full', { refunded: 1 });

      const restarted = new CloudCreditLedger(file);
      restarted.refundBackground(account, 'last-credit');
      restarted.refundBackground(account, 'last-credit');
      assert.equal(restarted.getQuota(account).paidCredits, 0);
      assert.equal(restarted.getQuota(account).totalProcessed, 2);
      assert.equal(restarted.backgroundQuote(account, false), null);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('restores a held credit exactly once when a dispute is won before or after release', () => {
    for (const winBeforeRelease of [true, false]) {
      const { dir, file } = makeTempLedgerPath();
      try {
        const account = 'dispute-reader';
        const ledger = new CloudCreditLedger(file);
        ledger.reserveCredit(account);
        ledger.grantPurchasedCredits({ uid: account, packId: 'pack_2', paymentRef: 'cs_dispute', provider: 'stripe', paymentIntent: 'pi_hold_dispute' });
        assert.equal(ledger.reserveBackground(account, 'background-job', 1, false), true);
        ledger.reversePayment('pi_hold_dispute', { dispute: 'open' });
        assert.equal(ledger.getQuota(account).paidCredits, 0);

        const restarted = new CloudCreditLedger(file);
        if (winBeforeRelease) {
          restarted.reversePayment('pi_hold_dispute', { dispute: 'won' });
          assert.equal(restarted.getQuota(account).paidCredits, 1, 'the recovered hold stays reserved');
          restarted.refundBackground(account, 'background-job');
        } else {
          restarted.refundBackground(account, 'background-job');
          assert.equal(restarted.getQuota(account).paidCredits, 0, 'a failed disputed hold remains reclaimed');
          restarted.reversePayment('pi_hold_dispute', { dispute: 'won' });
        }
        restarted.reversePayment('pi_hold_dispute', { dispute: 'won' });
        restarted.refundBackground(account, 'background-job');
        assert.equal(new CloudCreditLedger(file).getQuota(account).paidCredits, 2);
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    }
  });

  it('counts a job completed during a dispute as used and grants no extra conversion', () => {
    const { dir, file } = makeTempLedgerPath();
    try {
      const account = 'settled-reader';
      const ledger = new CloudCreditLedger(file);
      ledger.reserveCredit(account);
      ledger.grantPurchasedCredits({ uid: account, packId: 'pack_2', paymentRef: 'cs_settled', provider: 'stripe', paymentIntent: 'pi_hold_settled' });
      assert.equal(ledger.reserveBackground(account, 'background-job', 1, false), true);
      ledger.reversePayment('pi_hold_settled', { dispute: 'open' });
      ledger.settleBackground(account, 'background-job', ['/unread-page']);
      assert.equal(ledger.backgroundQuote(account, false), null);
      assert.equal(ledger.reservePages(account, ['/unread-page']).ok, false);
      ledger.reversePayment('pi_hold_settled', { dispute: 'won' });
      assert.equal(new CloudCreditLedger(file).getQuota(account).paidCredits, 1);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('adds each paid month once, takes a refunded one back, and keeps the plan when the user ID changes', () => {
    const { dir, file } = makeTempLedgerPath();
    try {
      const ledger = new CloudCreditLedger(file);
      const month = (n: number) =>
        ledger.grantPurchasedCredits({ uid: 'g_a', packId: MONTHLY_PLAN.id, paymentRef: `in_${n}`, provider: 'stripe', paymentIntent: `pi_month${n}` });
      assert.equal(month(1).ok, true);
      month(1);
      month(2);
      assert.equal(ledger.getQuota('g_a').paidCredits, 2 * MONTHLY_PLAN.credits, 'what is left of a month stays');
      ledger.reversePayment('pi_month2', { refunded: 1 });
      assert.equal(ledger.getQuota('g_a').paidCredits, MONTHLY_PLAN.credits);

      const now = Date.parse('2027-01-10');
      const until = '2027-01-28T00:00:00.000Z';
      assert.equal(ledger.getPlan('g_a', now), null);
      ledger.setPlan('g_a', 'sub_1', { until, stopping: false });
      ledger.reserveCredit('g_a');
      ledger.grantPurchasedCredits({ uid: 'new-uid', packId: 'pack_2', paymentRef: 'cs_1', provider: 'stripe' });
      ledger.adoptRecord('new-uid', 'g_a');
      const reloaded = new CloudCreditLedger(file);
      assert.deepEqual(reloaded.getPlan('g_a', now), { until, stopping: false });

      // Two plans, paid for on two pages at the same time
      reloaded.setPlan('g_a', 'sub_2', { until, stopping: true });
      assert.equal(reloaded.getPlan('g_a', now)?.stopping, false, 'the plan that goes on counts');
      assert.deepEqual(reloaded.planIds('g_a'), ['sub_1', 'sub_2']);
      reloaded.setPlan('g_a', 'sub_1', null);
      assert.equal(reloaded.getPlan('g_a', now)?.stopping, true);
      assert.equal(reloaded.getPlan('g_a', Date.parse('2027-01-29')), null, 'a stopped plan is over after its last day');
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

describe('readStripeEvent', () => {
  const session = {
    id: 'cs_test_1', payment_status: 'paid', payment_intent: 'pi_test1', metadata: { uid: 'u1', packId: 'pack_2' },
  };
  const read = (type: string, object: Record<string, unknown>) => readStripeEvent({ type, data: { object } });

  it('gives credits only when the money has arrived', () => {
    const grant = { type: 'grant', uid: 'u1', packId: 'pack_2', sessionId: 'cs_test_1', paymentIntent: 'pi_test1' };
    assert.deepEqual(read('checkout.session.completed', session), grant);
    assert.equal(read('checkout.session.completed', { ...session, payment_status: 'unpaid' }), null);
    assert.deepEqual(read('checkout.session.async_payment_succeeded', session), grant);
    assert.equal(read('checkout.session.async_payment_failed', { ...session, payment_status: 'unpaid' }), null);
    assert.equal(read('checkout.session.completed', { ...session, metadata: {} }), null, 'something else was sold');
  });

  it('understands refunds and disputes', () => {
    const payment = { payment_intent: 'pi_test1' };
    assert.deepEqual(read('charge.refunded', { ...payment, amount: 200, amount_refunded: 50 }), {
      type: 'reverse', paymentIntent: 'pi_test1', refunded: 0.25,
    });
    assert.deepEqual(read('charge.dispute.funds_withdrawn', payment), { type: 'reverse', paymentIntent: 'pi_test1', dispute: 'open' });
    assert.deepEqual(read('charge.dispute.funds_reinstated', payment), { type: 'reverse', paymentIntent: 'pi_test1', dispute: 'won' });
    assert.equal(read('charge.refunded', { amount: 200, amount_refunded: 50 }), null);
    assert.equal(read('invoice.paid', payment), null);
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
