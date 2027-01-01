#!/usr/bin/env node
// Measures Panel Lab page turns and peak JS heap on a long comic made from KanaPanel's own art.
// Desktop: node scripts/perf/page-turns.mjs [--depth N [--cancel]] [--image-delay-ms N] [--label NAME]
// Android:  node scripts/perf/page-turns.mjs --android [--api 35] [--port 5586] [--label NAME]
// Generated art and the temporary server copy live under ~/.cache/kanapanel-perf and are removed on exit.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';
import { measureBurst, measureTurn, round, summarize } from './page-turn-browser.mjs';

const ROOT = path.resolve(import.meta.dirname, '../..');
const CACHE = path.join(os.homedir(), '.cache', 'kanapanel-perf');
const SLUG = 'perf-long-cat';
const argv = process.argv.slice(2);
const has = (name) => argv.includes(name);
const value = (name, fallback) => {
  const at = argv.indexOf(name);
  return at >= 0 && argv[at + 1] && !argv[at + 1].startsWith('--') ? argv[at + 1] : fallback;
};
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const shellQuote = (word) => `'${String(word).replaceAll("'", `'\\''`)}'`;

const panelCount = Number(value('--panels', 40));
const depth = Number(value('--depth', 0));
const cancel = has('--cancel');
const imageDelayMs = Number(value('--image-delay-ms', 0));
const noCache = has('--no-cache');
const isAndroid = has('--android');
const isInner = has('--inner');
const emulatorAuthPort = Number(value('--emulator-auth-port', 9099));
const emulatorFirestorePort = Number(value('--emulator-firestore-port', 8085));
const label = value(
  '--label',
  isAndroid ? `android-${depth ? `depth${depth}${cancel ? '-cancel' : ''}` : 'baseline'}`
    : depth ? `prototype-depth${depth}${cancel ? '-cancel' : ''}`
      : imageDelayMs ? `negative-delay${imageDelayMs}`
        : 'baseline'
);
const jsonPath = path.resolve(value('--json', path.join(CACHE, `${label}.json`)));

// --- KanaPanel's own art, repeated into a long comic. Never writes images into the repository. ---
async function longComicMaterial() {
  const { drawPanels, PANELS, TITLE } = await import(pathToFileURL(path.join(ROOT, 'mobile/store/sample-comic.mjs')).href);
  const drawn = await drawPanels();
  const template = PANELS;
  const panels = Array.from({ length: panelCount }, (_, i) => {
    const source = template[i % template.length];
    const n = String(i + 1).padStart(3, '0');
    const base = `/data/processed/${SLUG}/chapter_0001`;
    return {
      panel_id: `${SLUG}_chapter_0001_p${n}`,
      page_number: i + 1,
      panel_index: 1,
      alt: source.alt,
      is_panel_cut: false,
      image_url: `${base}/panel_${n}.webp`,
      // No OCR lines, so Next and Previous turn the image instead of stepping through bubbles.
      dialogues: [],
    };
  });
  const chapter = {
    format_version: 1, chapter_id: 'chapter_0001', chapter_number: 1, title: 'Chapter 1', title_kana: 'だい 1 わ',
    source_uri: '', masked_bubbles: false, panel_split_mode: 'python', panels,
  };
  const manifest = {
    format_version: 1, series_slug: SLUG, series_title: TITLE, series_title_kana: 'あめ の ひ の ねこ',
    original_author: 'KanaPanel', source_url: '', language: 'ja', generated_at: '2027-01-01T00:00:00Z',
    chapters: [{
      chapter_id: 'chapter_0001', chapter_number: 1, title: 'Chapter 1', title_kana: 'だい 1 わ',
      panel_count: panels.length, data_url: `/data/processed/${SLUG}/chapter_0001/data.json`, has_spaced_kana: true,
    }],
  };
  const library = {
    default_series: SLUG,
    series: [{
      series_slug: SLUG, english_title: TITLE, series_title: TITLE, series_title_kana: 'あめ の ひ の ねこ',
      cover_image_url: `/data/processed/${SLUG}/chapter_0001/panel_001.webp`, source_site: 'KanaPanel', start_url: '',
      manifest_url: `/data/processed/${SLUG}/manifest.json`, chapter_count: 1, source_type: 'bundled',
      original_author: 'KanaPanel', language: 'ja',
    }],
  };
  return { drawn, chapter, manifest, library };
}

async function writeDesktopFixture(runDir) {
  const { drawn, chapter, manifest, library } = await longComicMaterial();
  const folder = path.join(runDir, 'data', 'processed', SLUG, 'chapter_0001');
  fs.mkdirSync(folder, { recursive: true });
  chapter.panels.forEach((panel, i) => {
    fs.writeFileSync(path.join(folder, `panel_${String(i + 1).padStart(3, '0')}.webp`), drawn[i % drawn.length]);
  });
  fs.writeFileSync(path.join(folder, 'data.json'), JSON.stringify(chapter));
  fs.writeFileSync(path.join(runDir, 'data', 'processed', SLUG, 'manifest.json'), JSON.stringify(manifest));
  fs.writeFileSync(path.join(runDir, 'data', 'processed', 'library.json'), JSON.stringify(library));
}

async function longComicZip() {
  const { zipSync } = await import('fflate');
  const { drawn, chapter, manifest } = await longComicMaterial();
  const files = {};
  chapter.panels.forEach((_, i) => {
    const n = String(i + 1).padStart(3, '0');
    files[`${SLUG}/chapter_0001/panel_${n}.webp`] = [drawn[i % drawn.length], { level: 0 }];
  });
  files[`${SLUG}/chapter_0001/data.json`] = [Buffer.from(JSON.stringify(chapter)), { level: 0 }];
  files[`${SLUG}/manifest.json`] = [Buffer.from(JSON.stringify(manifest)), { level: 0 }];
  return Buffer.from(zipSync(files));
}

function firebaseCli() {
  const npxCache = path.join(os.homedir(), '.npm', '_npx');
  if (fs.existsSync(npxCache)) {
    for (const entry of fs.readdirSync(npxCache)) {
      const pkg = path.join(npxCache, entry, 'node_modules/firebase-tools/package.json');
      const bin = path.join(npxCache, entry, 'node_modules/firebase-tools/lib/bin/firebase.js');
      if (!fs.existsSync(pkg) || !fs.existsSync(bin)) continue;
      try {
        if (JSON.parse(fs.readFileSync(pkg, 'utf8')).version === '16.0.1') return [process.execPath, bin];
      } catch {
        // Try the next cached copy
      }
    }
  }
  return ['npx', '-y', 'firebase-tools@16.0.1'];
}

function linkOrCopy(from, to) {
  if (!fs.existsSync(from)) return;
  fs.symlinkSync(from, to);
}

// --- A small static server for the production build that proxies the few API/data routes to the local server. ---
function startFrontend({ distDir, backendPort, port }) {
  const types = new Map([
    ['.html', 'text/html; charset=utf-8'], ['.js', 'text/javascript; charset=utf-8'], ['.mjs', 'text/javascript; charset=utf-8'],
    ['.css', 'text/css; charset=utf-8'], ['.json', 'application/json; charset=utf-8'], ['.webp', 'image/webp'],
    ['.png', 'image/png'], ['.svg', 'image/svg+xml'], ['.woff2', 'font/woff2'], ['.woff', 'font/woff'], ['.mp4', 'video/mp4'],
    ['.mp3', 'audio/mpeg'], ['.ico', 'image/x-icon'], ['.txt', 'text/plain; charset=utf-8'], ['.xml', 'application/xml; charset=utf-8'],
  ]);
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    const pathname = decodeURIComponent(url.pathname);
    const proxied = pathname.startsWith('/api/') || pathname.startsWith('/data/') ||
      ['/privacy', '/terms', '/support', '/account-deletion'].includes(pathname);
    if (proxied) {
      const upstream = http.request({
        host: '127.0.0.1', port: backendPort, path: req.url, method: req.method, headers: req.headers,
      }, (answer) => {
        res.writeHead(answer.statusCode ?? 502, answer.headers);
        answer.pipe(res);
      });
      upstream.on('error', (err) => {
        res.writeHead(502, { 'Content-Type': 'text/plain' });
        res.end(`proxy error: ${err.message}`);
      });
      req.pipe(upstream);
      return;
    }
    let relative = pathname === '/' || pathname === '/app' || pathname.startsWith('/app/') ? 'index.html' : pathname.replace(/^\/+/, '');
    let file = path.resolve(distDir, relative);
    if (!file.startsWith(distDir + path.sep) && file !== distDir) {
      res.writeHead(403);
      res.end('Forbidden');
      return;
    }
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      if (!path.extname(relative)) {
        file = path.join(distDir, 'index.html');
      } else {
        res.writeHead(404);
        res.end('Not found');
        return;
      }
    }
    res.writeHead(200, { 'Content-Type': types.get(path.extname(file).toLowerCase()) ?? 'application/octet-stream' });
    if (req.method === 'HEAD') res.end();
    else fs.createReadStream(file).pipe(res);
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => resolve(server));
  });
}

async function waitForUrl(url, what, tries = 120) {
  for (let i = 0; i < tries; i += 1) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // not ready yet
    }
    await sleep(250);
  }
  throw new Error(`${what} did not start at ${url}`);
}

async function desktopMeasure({ port, backendPort, runDir, authPort, firestorePort }) {
  const site = `http://127.0.0.1:${port}`;
  const backend = spawn(path.join(runDir, 'node_modules', '.bin', 'tsx'), ['server.ts'], {
    cwd: runDir,
    env: {
      ...process.env,
      PORT: String(backendPort),
      NODE_ENV: 'development',
      DISABLE_HMR: 'true',
      FIREBASE_AUTH_EMULATOR_HOST: `127.0.0.1:${authPort}`,
      FIRESTORE_EMULATOR_HOST: `127.0.0.1:${firestorePort}`,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let backendLog = '';
  for (const stream of [backend.stdout, backend.stderr]) stream.on('data', (chunk) => (backendLog += chunk));
  backend.once('exit', (code) => {
    if (code) console.error(`backend exited with ${code}\n${backendLog.slice(-2000)}`);
  });
  let frontend;
  let browser;
  try {
    await waitForUrl(`http://127.0.0.1:${backendPort}/api/health`, 'app server');
    frontend = await startFrontend({ distDir: path.join(runDir, 'dist'), backendPort, port });
    await waitForUrl(`${site}/api/health`, 'frontend');

    browser = await chromium.launch({
      executablePath: process.env.CHROME || '/usr/bin/google-chrome',
      args: ['--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows'],
    });
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' });
    context.setDefaultTimeout(20_000);
    // The client build connects to the emulators' usual 127.0.0.1:9099 and :8085; send only those
    // calls to the throwaway emulators of this run so other tests can keep the usual ports.
    await context.addInitScript(({ authPort, firestorePort }) => {
      const from = ['http://127.0.0.1:9099/', 'http://127.0.0.1:8085/'];
      const to = [`http://127.0.0.1:${authPort}/`, `http://127.0.0.1:${firestorePort}/`];
      const rewriteUrl = (value) => {
        if (typeof value !== 'string') return value;
        for (let i = 0; i < from.length; i += 1) {
          if (value.startsWith(from[i])) return to[i] + value.slice(from[i].length);
        }
        return value;
      };
      const originalFetch = window.fetch;
      window.fetch = function patchedFetch(input, init) {
        if (typeof input === 'string' || input instanceof URL) return originalFetch.call(this, rewriteUrl(String(input)), init);
        if (input && typeof input.url === 'string') {
          const next = rewriteUrl(input.url);
          return originalFetch.call(this, next === input.url ? input : new Request(next, input), init);
        }
        return originalFetch.call(this, input, init);
      };
      const open = XMLHttpRequest.prototype.open;
      XMLHttpRequest.prototype.open = function patchedOpen(method, url, ...rest) {
        return open.call(this, method, typeof url === 'string' ? rewriteUrl(url) : url, ...rest);
      };
      const NativeWebSocket = window.WebSocket;
      if (NativeWebSocket) {
        window.WebSocket = class RewrittenWebSocket extends NativeWebSocket {
          constructor(url, protocols) {
            super(typeof url === 'string' ? rewriteUrl(url) : url, protocols);
          }
        };
      }
    }, { authPort, firestorePort });
    const page = await context.newPage();
    if (noCache) {
      const network = await context.newCDPSession(page);
      await network.send('Network.enable');
      await network.send('Network.setCacheDisabled', { cacheDisabled: true });
    }
    if (imageDelayMs > 0) {
      await page.route('**/panel_*.webp*', async (route) => {
        await sleep(imageDelayMs);
        await route.continue();
      });
    }
    const preloadParams = new URLSearchParams();
    if (depth) {
      preloadParams.set('pagePreloadDepth', String(depth));
      if (cancel) preloadParams.set('pagePreloadCancel', '1');
    }
    await page.goto(`${site}/app${preloadParams.size ? `?${preloadParams}` : ''}`);
    await page.getByTestId('gate-sign-in').waitFor();
    await page.getByTestId('gate-sign-in').click();
    await page.getByTestId('open-chapters-btn').waitFor({ timeout: 30_000 });

    const panelLab = page.getByTestId('reader-mode-panel-lab');
    if (await panelLab.isVisible().catch(() => false)) {
      if ((await panelLab.getAttribute('aria-pressed')) !== 'true') await panelLab.click();
    } else {
      await page.getByTestId('reader-mode-switch').click();
    }
    await page.getByTestId('panel-lab-counter').waitFor();
    const start = page.getByTestId('panel-lab-hint').getByRole('button', { name: 'Start' });
    if (await start.count()) await start.click();
    const firstImage = () => page.evaluate(() => {
      const stage = document.querySelector('[data-testid="panel-lab-swipe-stage"]') ||
        document.querySelector('[data-testid="panel-lab-scroll-stage"]');
      const img = stage?.querySelector('img');
      return Boolean(img && img.complete && img.naturalWidth > 0 && !(stage.textContent || '').includes('Loading panel'));
    });
    await page.waitForFunction(() => {
      const stage = document.querySelector('[data-testid="panel-lab-swipe-stage"]') ||
        document.querySelector('[data-testid="panel-lab-scroll-stage"]');
      const img = stage?.querySelector('img');
      return Boolean(img && img.complete && img.naturalWidth > 0 && !(stage.textContent || '').includes('Loading panel'));
    });
    const counterText = await page.getByTestId('panel-lab-counter').textContent();
    assert.equal(counterText.trim(), `1/${panelCount}`, 'the long comic opens on its first panel');
    assert.equal(await firstImage(), true, 'the first panel is shown');

    const cdp = await context.newCDPSession(page);
    await cdp.send('Performance.enable');
    const heapMetric = async () => {
      const { metrics } = await cdp.send('Performance.getMetrics');
      const row = metrics.find((m) => m.name === 'JSHeapUsedSize');
      return row ? row.value : 0;
    };
    const heapBefore = await heapMetric();

    const forward = [];
    for (let i = 0; i < 30; i += 1) {
      forward.push(await measureTurn(page, 'next', i + 2, panelCount));
    }
    const back = [];
    for (let i = 0; i < 30; i += 1) {
      back.push(await measureTurn(page, 'prev', 30 - i, panelCount));
    }
    const burstClicks = Math.min(12, panelCount - 1);
    const burst = await measureBurst(page, 'next', burstClicks, 1, panelCount, 40);
    const heapAfter = await heapMetric();

    const summary = {
      label,
      chrome: browser.version(),
      panelCount,
      depth: depth || null,
      cancel,
      imageDelayMs: imageDelayMs || null,
      noCache,
      startedAt: new Date().toISOString(),
      heap: { beforeMB: round(heapBefore / (1024 * 1024), 1), afterMB: round(heapAfter / (1024 * 1024), 1) },
      forward: { ...summarize(forward), turnsRaw: forward },
      backtrack: { ...summarize(back), turnsRaw: back },
      rapidBurst: {
        clicks: burstClicks,
        intervalMs: 40,
        ms: round(burst.ms),
        blankFrames: burst.blankFrames,
        frames: burst.frames,
        peakHeapMB: round(burst.peakHeap / (1024 * 1024), 1),
        endHeapMB: round(burst.endHeap / (1024 * 1024), 1),
      },
    };

    printTable(summary);
    fs.mkdirSync(path.dirname(jsonPath), { recursive: true });
    fs.writeFileSync(jsonPath, `${JSON.stringify(summary, null, 2)}\n`);
    console.log(`JSON written to ${jsonPath}`);
    return summary;
  } finally {
    await browser?.close().catch(() => {});
    if (frontend) await new Promise((resolve) => frontend.close(resolve));
    backend.kill('SIGTERM');
  }
}

function printTable(result) {
  console.log(`\n${result.label}: ${result.panelCount} panels, Chrome ${result.chrome}, ${result.startedAt}`);
  console.log('phase           turns  median ms  p95 ms  max ms  blank frames  peak heap MB');
  const row = (name, data) => {
    const turns = data.turns ?? data.clicks;
    const median = data.medianMs ?? data.ms;
    const p95 = data.p95Ms ?? data.ms;
    const max = data.maxMs ?? data.ms;
    const blank = data.totalBlankFrames ?? data.blankFrames;
    console.log(
      `${name.padEnd(14)} ${String(turns).padStart(5)}  ${String(median).padStart(9)}  ${String(p95).padStart(6)}  ${String(max).padStart(6)}  ${String(blank).padStart(12)}  ${String(data.peakHeapMB).padStart(12)}`
    );
  };
  row('forward', result.forward);
  row('backtrack', result.backtrack);
  row('rapidBurst', result.rapidBurst);
}

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

// --- Desktop outer: build the production client, copy a throwaway server, run against local emulators. ---
async function desktopOuter() {
  const runDir = path.join(CACHE, `run-${process.pid}`);
  fs.rmSync(runDir, { recursive: true, force: true });
  fs.mkdirSync(runDir, { recursive: true });
  try {
    if (!has('--skip-build')) {
      execFileSync('npm', ['run', 'build'], {
        cwd: ROOT,
        env: { ...process.env, VITE_FIREBASE_EMULATORS: 'true' },
        stdio: 'inherit',
      });
    }
    for (const entry of ['node_modules', 'dist', 'public', 'site', 'docs', 'src']) {
      linkOrCopy(path.join(ROOT, entry), path.join(runDir, entry));
    }
    for (const file of ['server.ts', 'package.json', 'tsconfig.json', 'vite.config.ts', 'firebase-applet-config.json', 'firebase-blueprint.json', 'firestore.rules', 'firestore.indexes.json']) {
      if (fs.existsSync(path.join(ROOT, file))) fs.copyFileSync(path.join(ROOT, file), path.join(runDir, file));
    }
    const firebaseConfig = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests/signed-in/firebase.json'), 'utf8'));
    const emulatorPorts = {
      auth: await freePort(), firestore: await freePort(), hub: await freePort(), logging: await freePort(), ui: await freePort(),
    };
    firebaseConfig.emulators.auth.port = emulatorPorts.auth;
    firebaseConfig.emulators.firestore.port = emulatorPorts.firestore;
    firebaseConfig.emulators.hub.port = emulatorPorts.hub;
    firebaseConfig.emulators.logging.port = emulatorPorts.logging;
    firebaseConfig.emulators.ui.port = emulatorPorts.ui;
    fs.writeFileSync(path.join(runDir, 'firebase.json'), JSON.stringify(firebaseConfig, null, 2));
    fs.mkdirSync(path.join(runDir, 'scripts/perf'), { recursive: true });
    for (const file of ['page-turns.mjs', 'page-turn-browser.mjs']) {
      fs.copyFileSync(path.join(ROOT, 'scripts/perf', file), path.join(runDir, 'scripts/perf', file));
    }
    await writeDesktopFixture(runDir);

    const port = Number(value('--port', 3074));
    const backendPort = port + 1;
    const projectId = JSON.parse(fs.readFileSync(path.join(runDir, 'firebase-applet-config.json'), 'utf8')).projectId;
    const innerArgs = [
      process.execPath, 'scripts/perf/page-turns.mjs', '--inner', '--label', label,
      '--json', jsonPath, '--panels', String(panelCount), '--port', String(port),
      '--emulator-auth-port', String(emulatorPorts.auth), '--emulator-firestore-port', String(emulatorPorts.firestore),
    ];
    if (depth) innerArgs.push('--depth', String(depth));
    if (cancel) innerArgs.push('--cancel');
    if (imageDelayMs) innerArgs.push('--image-delay-ms', String(imageDelayMs));
    if (noCache) innerArgs.push('--no-cache');
    const command = innerArgs.map(shellQuote).join(' ');
    const firebase = firebaseCli();
    const env = {
      ...process.env,
      XDG_CONFIG_HOME: process.env.XDG_CONFIG_HOME || path.join(CACHE, 'xdg-config'),
      XDG_CACHE_HOME: process.env.XDG_CACHE_HOME || path.join(CACHE, 'xdg-cache'),
    };
    fs.mkdirSync(env.XDG_CONFIG_HOME, { recursive: true });
    fs.mkdirSync(env.XDG_CACHE_HOME, { recursive: true });
    const child = spawn(firebase[0], [
      ...firebase.slice(1), 'emulators:exec', '--config', 'firebase.json', '--project', projectId,
      '--only', 'auth,firestore', command,
    ], { cwd: runDir, env, stdio: 'inherit' });
    const code = await new Promise((resolve, reject) => {
      child.once('error', reject);
      child.once('exit', resolve);
    });
    assert.equal(code, 0, `the measurement run exited with ${code}`);
  } finally {
    if (!has('--keep')) fs.rmSync(runDir, { recursive: true, force: true });
  }
}

if (isAndroid) {
  // Extended below by the Android mode.
  const { androidMeasure } = await import('./page-turns-android.mjs').catch(() => ({}));
  if (!androidMeasure) throw new Error('Android mode is unavailable.');
  await androidMeasure({ ROOT, CACHE, panelCount, label, jsonPath, depth, cancel, args: argv, longComicZip, printTable });
} else if (isInner) {
  const port = Number(value('--port', 3074));
  await desktopMeasure({
    port, backendPort: port + 1, runDir: process.cwd(),
    authPort: emulatorAuthPort, firestorePort: emulatorFirestorePort,
  });
} else {
  await desktopOuter();
}
