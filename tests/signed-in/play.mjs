// Buys AI conversions in the phone app from a pretend Google Play. Run with `npm run test:signed-in play`.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import { chromium } from 'playwright-core';

const PORT = 3070;
const GOOGLE_PORT = 3071;
const site = `http://127.0.0.1:${PORT}`;
const google = `http://127.0.0.1:${GOOGLE_PORT}`;
const { projectId, firestoreDatabaseId } = JSON.parse(fs.readFileSync('firebase-applet-config.json', 'utf8'));
const step = (text) => console.log(`ok - ${text}`);

fs.mkdirSync('data/processed', { recursive: true });
fs.writeFileSync('data/processed/library.json', JSON.stringify({ default_series: '', series: [] }));

// --- Pretend Google: what the server asks ---
const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const purchases = new Map();
let consumeWorks = true;
const googleServer = http.createServer(async (req, res) => {
  let body = '';
  for await (const part of req) body += part;
  const answer = (status, json) => res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(json));
  if (req.url === '/token') {
    const [header, claim, signature] = new URLSearchParams(body).get('assertion').split('.');
    const valid = crypto.verify('RSA-SHA256', Buffer.from(`${header}.${claim}`), publicKey, Buffer.from(signature, 'base64url'));
    return valid ? answer(200, { access_token: 'pretend-access', expires_in: 3600 }) : answer(400, {});
  }
  if (req.headers.authorization !== 'Bearer pretend-access') return answer(401, {});
  const path = req.url.replace('/androidpublisher/v3/applications/app.kanapanel.reader/purchases/', '');
  if (path.startsWith('voidedpurchases')) {
    return answer(200, { voidedPurchases: [...purchases].filter(([, p]) => p.refunded).map(([purchaseToken]) => ({ purchaseToken })) });
  }
  const [, sku, token, consume] = /^products\/([^/]+)\/tokens\/([^/:]+)(:consume)?$/.exec(path) ?? [];
  const purchase = purchases.get(token);
  if (purchase?.sku !== sku) return answer(404, {});
  if (!consume) return answer(200, { purchaseState: purchase.pending ? 2 : 0, obfuscatedExternalAccountId: purchase.accountId });
  if (!consumeWorks) return answer(500, {});
  purchase.used = true;
  return res.writeHead(204).end();
});
await new Promise((resolve) => googleServer.listen(GOOGLE_PORT, '127.0.0.1', resolve));

// --- Pretend Google Play on the phone: what the app asks ---
let reply = {};
const unfinished = () => [...purchases].filter(([, p]) => !p.used);
const describe = (list) => ({ purchases: list.map(([token, p]) => ({ sku: p.sku, token, pending: Boolean(p.pending) })) });
function phonePlay(method, options) {
  if (method === 'products') {
    // The fourth pack is not on sale
    const prices = { kanapanel_credits_2: '£1.89', kanapanel_credits_5: '£4.29', kanapanel_credits_10: '£7.49' };
    return { products: options.skus.filter((sku) => prices[sku]).map((sku) => ({ sku, price: prices[sku] })) };
  }
  if (method === 'unfinished') return describe(unfinished());
  if (reply.cancel) return { error: 'cancelled' };
  if (unfinished().some(([, p]) => p.sku === options.sku)) return { error: 'owned' };
  const token = `pretend-purchase-token-${purchases.size + 1}`;
  purchases.set(token, { ...options, ...reply });
  return describe([[token, purchases.get(token)]]);
}

const serviceAccount = Buffer.from(JSON.stringify({
  client_email: 'shop@example.test', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }), token_uri: `${google}/token`,
})).toString('base64');
let serverLog = '';
let server;
async function startServer(settings) {
  if (server) {
    const ended = new Promise((resolve) => server.once('exit', resolve));
    process.kill(-server.pid);
    await ended;
  }
  fs.writeFileSync('.env', `GEMINI_API_KEY=server-test-key-000000000000\n${settings}\n`);
  server = spawn('npx', ['tsx', 'server.ts'], {
    env: { ...process.env, ADMIN_EMAILS: '', PORT: String(PORT), NODE_ENV: 'development', DISABLE_HMR: 'true', FIREBASE_AUTH_EMULATOR_HOST: '127.0.0.1:9099', VITE_FIREBASE_EMULATORS: 'true' },
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: true,
  });
  for (const stream of [server.stdout, server.stderr]) stream.on('data', (d) => (serverLog += d));
  for (let i = 0; ; i += 1) {
    if (await fetch(`${site}/api/health`).then((r) => r.ok, () => false)) return;
    assert.ok(i < 120, `the server did not start:\n${serverLog}`);
    await new Promise((r) => setTimeout(r, 250));
  }
}
const withPlay = `GOOGLE_PLAY_SERVICE_ACCOUNT=${serviceAccount}\nGOOGLE_PLAY_API_BASE=${google}`;
const appBuild = spawn('npx', ['vite', 'build', '--mode', 'mobile', '--logLevel', 'error'], {
  env: { ...process.env, VITE_API_BASE_URL: site, VITE_FIREBASE_EMULATORS: 'true' },
  stdio: 'inherit',
});
const appBuilt = new Promise((resolve) => appBuild.on('close', resolve));
const firestoreReady = fetch(`http://127.0.0.1:8085/v1/projects/${projectId}/databases/${firestoreDatabaseId}/documents/users`, {
  headers: { Authorization: 'Bearer owner' },
});
const browser = await chromium.launch({
  executablePath: process.env.CHROME ?? '/usr/bin/google-chrome',
  args: ['--disable-features=LocalNetworkAccessChecks'],
});

try {
  await Promise.all([startServer(withPlay), firestoreReady]);
  assert.equal(await appBuilt, 0, 'the phone app must build');
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, serviceWorkers: 'block' });
  context.setDefaultTimeout(15_000);
  await context.route('https://localhost/**', (route) => {
    const file = `dist-mobile${new URL(route.request().url()).pathname.replace(/\/$/, '/index.html')}`;
    return fs.existsSync(file) ? route.fulfill({ path: file }) : route.fulfill({ status: 404, body: '' });
  });
  await context.exposeFunction('pretendPlay', phonePlay);
  await context.addInitScript(() => {
    const methods = ['products', 'buy', 'unfinished', 'removeListener'].map((name) => ({ name, rtype: 'promise' }));
    window.Capacitor = {
      PluginHeaders: [{ name: 'PlayBilling', methods: [...methods, { name: 'addListener', rtype: 'callback' }] }],
      nativePromise: async (_plugin, method, options) => {
        const answer = await window.pretendPlay(method, options);
        if (answer?.error) throw Object.assign(new Error(answer.error), { code: answer.error });
        return answer;
      },
      nativeCallback: async (_plugin, _method, _options, callback) => {
        window.tellPurchased = callback;
        return '1';
      },
    };
  });
  const app = await context.newPage();
  await app.goto('https://localhost/');
  await app.getByRole('button', { name: /^Sign in with Google/ }).first().click();
  await app.getByTestId('account-btn').waitFor();
  const openShop = async (left) => {
    if (await app.getByRole('dialog').count()) await app.keyboard.press('Escape');
    await app.getByRole('dialog').waitFor({ state: 'detached' });
    await app.getByRole('button', { name: 'My comics' }).last().click();
    await app.getByRole('button', { name: /^Add (a )?comic/ }).first().click();
    await app.getByRole('dialog').getByText('Read with AI', { exact: true }).click();
    await app.getByText(`AI conversions left: ${left}`, { exact: true }).waitFor();
  };
  const buy = async (credits) => {
    const button = app.getByTestId(`buy-pack-${credits}`);
    await button.or(app.getByText('Add AI conversions')).first().waitFor();
    if (!(await button.isVisible())) await app.getByText('Add AI conversions').click();
    await button.click();
  };
  const notice = (text) => app.getByTestId('buy-notice').filter({ hasText: text }).waitFor();
  const last = () => [...purchases.values()].at(-1);

  // --- Buying a pack ---
  await openShop(1);
  await app.getByTestId('buy-conversions').waitFor();
  assert.equal(await app.getByTestId('buy-conversions').getAttribute('open'), null, 'someone who has conversions left is not pressed to buy');
  await app.getByText('Add AI conversions').click();
  assert.equal(await app.getByTestId('buy-pack-5').innerText(), 'AI conversions: 5\n£4.29');
  assert.equal(await app.getByTestId('buy-pack-20').count(), 0, 'a pack that Google Play does not sell is not shown');
  await app.evaluate(() => (document.documentElement.style.fontSize = '32px'));
  assert.equal(await app.evaluate(() => Math.max(0, document.documentElement.scrollWidth - innerWidth)), 0, 'large text fits');
  if (process.env.SCREENSHOTS) {
    await app.getByTestId('buy-conversions').scrollIntoViewIfNeeded();
    await app.screenshot({ path: `${process.env.SCREENSHOTS}/play-packs-large.png` });
  }
  await app.evaluate(() => (document.documentElement.style.fontSize = ''));
  if (process.env.SCREENSHOTS) await app.screenshot({ path: `${process.env.SCREENSHOTS}/play-packs.png` });
  await buy(5);
  await notice('AI conversions added: 5.');
  await app.getByText('AI conversions left: 6', { exact: true }).waitFor();
  await app.waitForFunction(() => document.activeElement?.dataset.testid === 'buy-notice');
  assert.match(last().accountId, /^g_[\w-]{43}$/);
  assert.equal(last().used, true);
  reply = { cancel: true };
  await buy(5);
  await notice('Nothing was bought.');
  reply = {};
  step('a pack is bought once, at the price that Google Play shows');

  // --- The internet stops after the payment ---
  await context.route('**/api/billing/play-verify', (route) => route.abort());
  await buy(2);
  await notice('Do not pay again.');
  assert.ok(!last().used);
  await context.unroute('**/api/billing/play-verify');
  await app.reload();
  await app.getByText('AI conversions added: 2.').waitFor();
  assert.equal(last().used, true);
  await openShop(8);
  step('a purchase that the server did not hear about is added at the next start');

  // --- Paid later, in a shop ---
  reply = { pending: true };
  await buy(2);
  await notice('Google Play is waiting for your payment.');
  reply = {};
  await openShop(8);
  last().pending = false;
  await app.evaluate(() => window.tellPurchased({}));
  await app.getByText('AI conversions added: 2.').first().waitFor();
  await openShop(10);
  step('a slow payment is added when it arrives');

  // --- Google does not mark it as used ---
  consumeWorks = false;
  await buy(10);
  await notice('AI conversions added: 10.');
  assert.ok(!last().used);
  consumeWorks = true;
  await buy(10);
  await notice('already in your account');
  assert.equal(last().used, true);
  await openShop(20);
  step('a purchase that stayed open is not counted twice');

  // --- Somebody else's purchase ---
  reply = { accountId: 'g_somebody-else' };
  await buy(2);
  await notice('bought with another KanaPanel account');
  reply = {};
  await openShop(20);
  assert.ok(!last().used, 'its owner can still use it');
  step('nobody can use a purchase of another account');

  // --- Money that goes back ---
  [...purchases.values()][0].refunded = true;
  await startServer(withPlay);
  for (let i = 0; ; i += 1) {
    if (fs.readFileSync('data/billing/cloud_credits.json', 'utf8').includes('"revoked": 5')) break;
    assert.ok(i < 40, 'the refund must be noticed');
    await app.waitForTimeout(250);
  }
  await openShop(15);
  step('a refund takes the conversions back');

  await startServer('');
  await openShop(15);
  await app.waitForTimeout(1000);
  assert.equal(await app.getByTestId('buy-conversions').count(), 0);
  step('without a Google key on the server, the app sells nothing');
} catch (err) {
  console.error(serverLog.slice(-3000));
  for (const c of browser.contexts()) for (const t of c.pages()) {
    if (process.env.SCREENSHOTS) await t.screenshot({ path: `${process.env.SCREENSHOTS}/play-failure.png` });
    console.error(t.url(), (await t.locator('body').innerText()).slice(0, 1500));
  }
  throw err;
} finally {
  await browser.close();
  googleServer.close();
  googleServer.closeAllConnections();
  process.kill(-server.pid);
}
