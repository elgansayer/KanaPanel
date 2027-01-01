// Buys AI conversions from a pretend Stripe. Run with `npm run test:signed-in pay`.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import { chromium } from 'playwright-core';

const PORT = 3060;
const STRIPE_PORT = 3061;
const site = `http://127.0.0.1:${PORT}`;
const stripeSite = `http://127.0.0.1:${STRIPE_PORT}`;
const KEY = 'sk_test_pretend';
const WEBHOOK_SECRET = 'whsec_pretend';
const { projectId, firestoreDatabaseId } = JSON.parse(fs.readFileSync('firebase-applet-config.json', 'utf8'));
const step = (text) => console.log(`ok - ${text}`);

fs.mkdirSync('data/processed', { recursive: true });
fs.writeFileSync('data/processed/library.json', JSON.stringify({ default_series: '', series: [] }));

// --- Pretend Stripe: makes checkouts, and its payment page sends the buyer straight back ---
const sessions = new Map();
const subscriptions = new Map();
const invoices = new Map();
let stripeWorks = true;
/** Pays for a month of the plan, as Stripe does by itself. */
function payMonth(subscription) {
  const n = invoices.size + 1;
  subscription.items.data[0].current_period_end += 30 * 86_400;
  const invoice = {
    id: `in_pretend${n}`, status: 'paid', billing_reason: n === 1 ? 'subscription_create' : 'subscription_cycle',
    parent: { subscription_details: { metadata: subscription.metadata, subscription: subscription.id } },
    payments: { data: [{ status: 'paid', payment: { type: 'payment_intent', payment_intent: `pi_month000${n}` } }] },
  };
  invoices.set(invoice.id, invoice);
  return invoice;
}
let paymentStatus = 'paid';
const stripe = http.createServer(async (req, res) => {
  let body = '';
  for await (const part of req) body += part;
  const id = req.url.split('/').pop();
  if (req.url.startsWith('/pay/')) {
    res.writeHead(303, { Location: sessions.get(id).form.get('success_url').replace('{CHECKOUT_SESSION_ID}', id) }).end();
    return;
  }
  const answer = (status, json) => res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(json));
  if (req.headers.authorization !== `Bearer ${KEY}`) return answer(401, {});
  if (!stripeWorks) return answer(500, {});
  const [, kind, name] = /^\/v1\/(invoices|subscriptions)\/(\w+)/.exec(req.url) ?? [];
  if (kind === 'invoices') {
    const { payments, ...invoice } = invoices.get(name);
    return answer(200, req.url.endsWith('?expand[]=payments') ? { ...invoice, payments } : invoice);
  }
  if (kind) {
    const subscription = subscriptions.get(name);
    if (req.method === 'DELETE') subscription.status = 'canceled';
    if (req.method === 'POST') subscription.cancel_at_period_end = new URLSearchParams(body).get('cancel_at_period_end') === 'true';
    return answer(200, subscription);
  }
  if (req.method === 'POST' && req.url === '/v1/checkout/sessions') {
    const form = new URLSearchParams(body);
    const n = sessions.size + 1;
    const session = {
      id: `cs_test_pretend000${n}`,
      payment_intent: `pi_pretend000${n}`,
      payment_status: paymentStatus,
      client_reference_id: form.get('client_reference_id'),
      mode: form.get('mode'),
      metadata: Object.fromEntries([...form].flatMap(([key, value]) => (key.startsWith('metadata[') ? [[key.slice(9, -1), value]] : []))),
    };
    if (session.mode === 'subscription') {
      const subscription = {
        id: `sub_pretend${n}`, status: 'active', cancel_at: null, cancel_at_period_end: false,
        metadata: { accountId: form.get('subscription_data[metadata][accountId]') },
        items: { data: [{ current_period_end: Math.floor(Date.now() / 1000) }] },
      };
      subscriptions.set(subscription.id, subscription);
      session.payment_intent = null;
      session.invoice = payMonth(subscription).id;
    }
    sessions.set(session.id, { form, session });
    return answer(200, { ...session, url: `${stripeSite}/pay/${session.id}` });
  }
  return sessions.has(id) ? answer(200, sessions.get(id).session) : answer(404, {});
});
await new Promise((resolve) => stripe.listen(STRIPE_PORT, '127.0.0.1', resolve));

async function webhook(type, object, secret = WEBHOOK_SECRET) {
  const body = JSON.stringify({ id: 'evt_1', type, data: { object } });
  const time = Math.floor(Date.now() / 1000);
  const signature = crypto.createHmac('sha256', secret).update(`${time}.${body}`).digest('hex');
  const res = await fetch(`${site}/api/billing/stripe-webhook`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Stripe-Signature': `t=${time},v1=${signature}` },
    body,
  });
  return res.status;
}

let server;
let serverLog = '';
async function startServer(settings = '') {
  fs.writeFileSync(
    '.env',
    `GEMINI_API_KEY=server-test-key-000000000000\nSTRIPE_SECRET_KEY=${KEY}\nSTRIPE_WEBHOOK_SECRET=${WEBHOOK_SECRET}\nSTRIPE_API_BASE=${stripeSite}\n${settings}`
  );
  server = spawn('npx', ['tsx', 'server.ts'], {
    env: { ...process.env, ADMIN_EMAILS: '', PORT: String(PORT), NODE_ENV: 'development', DISABLE_HMR: 'true', FIREBASE_AUTH_EMULATOR_HOST: '127.0.0.1:9099', VITE_FIREBASE_EMULATORS: 'true' },
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: true,
  });
  for (const stream of [server.stdout, server.stderr]) stream.on('data', (d) => (serverLog += d));
  for (let i = 0; ; i += 1) {
    if (await fetch(`${site}/api/health`).then((r) => r.ok, () => false)) break;
    assert.ok(i < 120, `the server did not start:\n${serverLog}`);
    await new Promise((r) => setTimeout(r, 500));
  }
}
async function stopServer() {
  process.kill(-server.pid);
  while (await fetch(`${site}/api/health`).then(() => true, () => false)) await new Promise((r) => setTimeout(r, 100));
}
// The first answer of the local Firestore can take longer than the 10 s that the app waits
const firestoreReady = fetch(`http://127.0.0.1:8085/v1/projects/${projectId}/databases/${firestoreDatabaseId}/documents/users`, {
  headers: { Authorization: 'Bearer owner' },
});
const browser = await chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome' });

try {
  await startServer();
  await firestoreReady;
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  context.setDefaultTimeout(15_000);
  // After a restart of the server, a busy computer needs long for the first page
  context.setDefaultNavigationTimeout(60_000);
  let tab = await context.newPage();
  await tab.goto(`${site}/app`);
  await tab.getByTestId('gate-sign-in').click();
  await tab.getByTestId('account-btn').waitFor();
  // The window asks for the balance each time it opens
  const left = async (count) => {
    if (await tab.getByTestId('cloud-quota-summary').count()) await tab.keyboard.press('Escape');
    else await tab.getByRole('button', { name: 'My comics' }).last().click();
    await tab.getByTestId('cloud-quota-summary').waitFor({ state: 'detached' });
    await tab.getByTestId('open-upload-pipeline-btn').click();
    await tab.getByText(`AI conversions left: ${count}`, { exact: true }).waitFor();
  };
  const buy = async (credits) => {
    await tab.getByTestId(`buy-credit-pack-${credits}`).click();
    await tab.waitForURL((url) => url.href.startsWith(`${site}/app`) && !url.search && url.pathname !== '/app/comics');
    return [...sessions.values()].at(-1);
  };

  // --- Buying a pack ---
  await left(1);
  if (process.env.SCREENSHOTS) await tab.screenshot({ path: `${process.env.SCREENSHOTS}/pay-packs.png` });
  const first = await buy(5);
  await tab.getByText('AI conversions added: 5').waitFor();
  assert.equal(first.form.get('mode'), 'payment');
  assert.equal(first.form.get('line_items[0][price_data][unit_amount]'), '449');
  assert.equal(first.form.get('line_items[0][price_data][currency]'), 'usd');
  await left(6);
  assert.equal(await webhook('checkout.session.completed', first.session), 200);
  assert.equal(await webhook('checkout.session.completed', first.session, 'whsec_wrong'), 400);
  await left(6);
  step('a pack is paid for on Stripe\'s page and counted once');

  // --- A bank debit, paid after the buyer has gone ---
  paymentStatus = 'unpaid';
  const slow = await buy(2);
  await tab.getByText('Your bank has not confirmed the payment yet.').waitFor();
  assert.equal(await webhook('checkout.session.completed', slow.session), 200);
  await left(6);
  slow.session.payment_status = 'paid';
  assert.equal(await webhook('checkout.session.async_payment_succeeded', slow.session), 200);
  await left(8);
  step('a slow payment is counted when the money arrives');

  // --- Money that goes back ---
  const refund = { payment_intent: first.session.payment_intent, amount: 449, amount_refunded: 449 };
  assert.equal(await webhook('charge.refunded', refund), 200);
  assert.equal(await webhook('charge.refunded', refund), 200);
  await left(3);
  const dispute = { payment_intent: slow.session.payment_intent };
  await webhook('charge.dispute.funds_withdrawn', dispute);
  await left(1);
  await webhook('charge.dispute.funds_reinstated', dispute);
  await left(3);
  // The return address still works, but the refunded pack does not come back
  await tab.goto(`${site}/app?billing=success&session_id=${first.session.id}`);
  await tab.getByText('Your AI conversions were added already').waitFor();
  await left(3);
  step('a refund or a dispute takes the conversions back');

  // --- Tips ---
  const pay = async (testId) => {
    await tab.getByTestId(testId).click();
    await tab.waitForURL((url) => url.href.startsWith(`${site}/app`) && !url.search && url.pathname !== '/app/comics');
    return [...sessions.values()].at(-1);
  };
  paymentStatus = 'paid';
  await tab.getByText('Give a tip').click();
  if (process.env.SCREENSHOTS) await tab.getByTestId('tips').screenshot({ path: `${process.env.SCREENSHOTS}/pay-tips.png` });
  const tip = await pay('tip-5');
  await tab.getByText('Thank you for your tip!').waitFor();
  assert.equal(tip.form.get('line_items[0][price_data][unit_amount]'), '500');
  assert.equal(await webhook('checkout.session.completed', tip.session), 200);
  await left(3);
  step('a tip is paid once and adds nothing');

  // --- The monthly plan, which is off unless a setting turns it on ---
  assert.equal(await tab.getByTestId('buy-monthly-plan').count(), 0, 'the plan is not for sale');
  const asked = tab.waitForRequest((request) => request.url().endsWith('/api/upload/quota'));
  await left(3);
  const { authorization } = await (await asked).allHeaders();
  const refused = await fetch(`${site}/api/billing/create-checkout-session`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: authorization },
    body: JSON.stringify({ packId: 'monthly' }),
  });
  assert.equal(refused.status, 400);
  assert.equal(subscriptions.size, 0);
  step('nobody can buy the monthly plan while it is off');

  // Keep the signed-in browser context and open a fresh page once the server restarts.
  await tab.close();
  await stopServer();
  await startServer('SELL_MONTHLY_PLAN=true\n');
  tab = await context.newPage();
  await tab.goto(`${site}/app`);
  await tab.getByTestId('account-btn').waitFor();
  await left(3);
  const plan = await pay('buy-monthly-plan');
  await tab.getByText('AI conversions added: 10').waitFor();
  assert.equal(plan.form.get('line_items[0][price_data][unit_amount]'), '499');
  assert.equal(plan.form.get('line_items[0][price_data][recurring][interval]'), 'month');
  const subscription = [...subscriptions.values()][0];
  assert.match(subscription.metadata.accountId, /^g_[\w-]{43}$/);
  const firstMonth = [...invoices.values()][0];
  assert.equal(await webhook('checkout.session.completed', plan.session), 200);
  assert.equal(await webhook('invoice.paid', firstMonth), 200);
  await left(13);
  await tab.getByText('You get 10 more AI conversions on').waitFor();
  assert.equal(await tab.getByTestId('buy-monthly-plan').count(), 0, 'nobody pays for the plan twice');
  if (process.env.SCREENSHOTS) {
    await tab.getByTestId('monthly-plan').scrollIntoViewIfNeeded();
    await tab.screenshot({ path: `${process.env.SCREENSHOTS}/pay-plan.png` });
  }
  const secondMonth = payMonth(subscription);
  stripeWorks = false;
  assert.equal(await webhook('invoice.paid', secondMonth), 500, 'Stripe must send it again');
  await left(13);
  stripeWorks = true;
  assert.equal(await webhook('invoice.paid', secondMonth), 200);
  assert.equal(await webhook('invoice.paid', secondMonth), 200);
  await left(23);
  await webhook('charge.refunded', { payment_intent: 'pi_month0002', amount: 499, amount_refunded: 499 });
  await left(13);
  step('the monthly plan adds its conversions once for each month, and a refund takes them back');

  await tab.getByRole('button', { name: 'Stop the monthly plan' }).click();
  await tab.getByText('Your plan ends on').waitFor();
  await tab.waitForFunction(() => document.activeElement?.textContent.startsWith('Your plan ends on'));
  assert.equal(subscription.cancel_at_period_end, true);
  await tab.getByRole('button', { name: 'Keep the monthly plan' }).click();
  await tab.getByText('You get 10 more AI conversions on').waitFor();
  assert.equal(subscription.cancel_at_period_end, false);
  await tab.evaluate(() => (document.documentElement.style.fontSize = '32px'));
  assert.equal(await tab.evaluate(() => Math.max(0, document.documentElement.scrollWidth - innerWidth)), 0, 'large text fits');
  if (process.env.SCREENSHOTS) await tab.screenshot({ path: `${process.env.SCREENSHOTS}/pay-plan-large.png` });
  await tab.evaluate(() => (document.documentElement.style.fontSize = ''));
  await tab.goto(`${site}/app?open=account`);
  await tab.getByRole('button', { name: 'Stop the monthly plan' }).click();
  await tab.getByText('Your plan ends on').waitFor();
  subscription.status = 'canceled';
  assert.equal(await webhook('customer.subscription.deleted', subscription), 200);
  await tab.goto(`${site}/app`);
  await tab.getByTestId('account-btn').waitFor();
  await left(13);
  assert.equal(await tab.getByTestId('monthly-plan').count(), 0);
  step('one button stops the plan, in the upload window and in the account window');

  // --- Deleting the account ends the plan ---
  await pay('buy-monthly-plan');
  await tab.getByText('AI conversions added: 10').waitFor();
  const last = [...subscriptions.values()].at(-1);
  await tab.goto(`${site}/app?open=account-deletion`);
  await tab.getByTestId('start-delete-account-btn').click();
  await tab.getByLabel(/^Type DELETE/).fill('DELETE');
  await tab.getByTestId('confirm-delete-account-btn').click();
  await tab.getByTestId('gate-sign-in').waitFor();
  assert.equal(last.status, 'canceled', 'nobody pays for an account that is gone');
  step('deleting the account ends the plan at once');
} catch (err) {
  console.error(serverLog.slice(-3000));
  for (const c of browser.contexts()) for (const t of c.pages()) {
    if (process.env.SCREENSHOTS) await t.screenshot({ path: `${process.env.SCREENSHOTS}/pay-failure.png` });
    console.error(t.url(), (await t.locator('body').innerText()).slice(0, 800));
  }
  throw err;
} finally {
  await browser.close();
  stripe.close();
  stripe.closeAllConnections();
  process.kill(-server.pid);
}
