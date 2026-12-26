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
  if (req.method === 'POST' && req.url === '/v1/checkout/sessions') {
    const form = new URLSearchParams(body);
    const n = sessions.size + 1;
    const session = {
      id: `cs_test_pretend000${n}`,
      payment_intent: `pi_pretend000${n}`,
      payment_status: paymentStatus,
      client_reference_id: form.get('client_reference_id'),
      metadata: { uid: form.get('metadata[uid]'), packId: form.get('metadata[packId]') },
    };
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

fs.writeFileSync(
  '.env',
  `GEMINI_API_KEY=server-test-key-000000000000\nSTRIPE_SECRET_KEY=${KEY}\nSTRIPE_WEBHOOK_SECRET=${WEBHOOK_SECRET}\nSTRIPE_API_BASE=${stripeSite}\n`
);
const server = spawn('npx', ['tsx', 'server.ts'], {
  env: { ...process.env, ADMIN_EMAILS: '', PORT: String(PORT), NODE_ENV: 'development', DISABLE_HMR: 'true', FIREBASE_AUTH_EMULATOR_HOST: '127.0.0.1:9099', VITE_FIREBASE_EMULATORS: 'true' },
  stdio: ['ignore', 'pipe', 'pipe'],
  detached: true,
});
// The first answer of the local Firestore can take longer than the 10 s that the app waits
const firestoreReady = fetch(`http://127.0.0.1:8085/v1/projects/${projectId}/databases/${firestoreDatabaseId}/documents/users`, {
  headers: { Authorization: 'Bearer owner' },
});
let serverLog = '';
for (const stream of [server.stdout, server.stderr]) stream.on('data', (d) => (serverLog += d));
const browser = await chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome' });

try {
  for (let i = 0; ; i += 1) {
    if (await fetch(`${site}/api/health`).then((r) => r.ok, () => false)) break;
    assert.ok(i < 60, `the server did not start:\n${serverLog}`);
    await new Promise((r) => setTimeout(r, 500));
  }
  await firestoreReady;
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  context.setDefaultTimeout(15_000);
  const tab = await context.newPage();
  await tab.goto(`${site}/app`);
  await tab.getByTestId('gate-sign-in').click();
  await tab.getByTestId('account-btn').waitFor();
  // The window asks for the balance each time it opens
  const left = async (count) => {
    if (await tab.getByTestId('cloud-quota-summary').count()) await tab.keyboard.press('Escape');
    else await tab.getByRole('button', { name: 'My comics' }).last().click();
    await tab.getByTestId('cloud-quota-summary').waitFor({ state: 'detached' });
    await tab.getByTestId('open-upload-pipeline-btn').click();
    await tab.getByText(`${count} AI conversion${count === 1 ? '' : 's'} left`, { exact: true }).waitFor();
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
  await tab.getByText('Added +5 Cloud AI comic uploads').waitFor();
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
  await tab.getByText('already active on your account').waitFor();
  await left(3);
  step('a refund or a dispute takes the conversions back');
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
