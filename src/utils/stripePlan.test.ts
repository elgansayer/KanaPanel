import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readPlanInvoice, readPlanTerm } from './stripePlan.ts';

const invoice = {
  id: 'in_1',
  status: 'paid',
  billing_reason: 'subscription_cycle',
  parent: { subscription_details: { metadata: { accountId: 'g_a' }, subscription: 'sub_1' } },
  payments: {
    data: [
      { status: 'canceled', payment: { type: 'payment_intent', payment_intent: 'pi_old' } },
      { status: 'paid', payment: { type: 'payment_intent', payment_intent: 'pi_1' } },
    ],
  },
};

test('only a paid invoice of the plan is a month', () => {
  assert.deepEqual(readPlanInvoice(invoice), { accountId: 'g_a', invoiceId: 'in_1', paymentIntent: 'pi_1' });
  assert.equal(readPlanInvoice({ ...invoice, payments: undefined })?.paymentIntent, undefined);
  assert.equal(readPlanInvoice({ ...invoice, status: 'open' }), null);
  assert.equal(readPlanInvoice({ ...invoice, billing_reason: 'subscription_update' }), null);
  assert.equal(readPlanInvoice({ ...invoice, billing_reason: 'manual', parent: null }), null);
  assert.equal(readPlanInvoice({}), null);
});

test('how long a plan runs', () => {
  const seconds = Date.parse('2027-01-28T00:00:00Z') / 1000;
  const until = '2027-01-28T00:00:00.000Z';
  const subscription = {
    status: 'active', metadata: { accountId: 'g_a' }, cancel_at: null, cancel_at_period_end: false,
    items: { data: [{ current_period_end: seconds }] },
  };
  assert.deepEqual(readPlanTerm(subscription), { accountId: 'g_a', term: { until, stopping: false } });
  assert.deepEqual(readPlanTerm({ ...subscription, cancel_at_period_end: true })?.term, { until, stopping: true });
  assert.deepEqual(readPlanTerm({ ...subscription, cancel_at: seconds, items: undefined })?.term, { until, stopping: true });
  assert.equal(readPlanTerm({ ...subscription, status: 'past_due' })?.term?.stopping, false, 'it can still be stopped');
  assert.equal(readPlanTerm({ ...subscription, status: 'canceled' })?.term, null);
  assert.equal(readPlanTerm({ ...subscription, metadata: {} }), null, 'not a plan of KanaPanel');
});
