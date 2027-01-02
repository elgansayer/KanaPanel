// node tests/android/import-scale.mjs debug.apk [6..200]
// A synthetic FileList exercises the application queue, bypassing the system picker.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { _android } from 'playwright-core';
import { fixtures, fixtureTitle } from './import-scale-fixtures.mjs';

export async function exercise(page, count) {
  const button = name => page.getByRole('button', { name, exact: true }).filter({ visible: true }).first();
  await button('My comics').waitFor({ timeout: 30000 });
  if (await page.getByTestId('improve-no').isVisible()) await page.getByTestId('improve-no').click();
  await button('My comics').click();
  await button(/^Add (a )?comic/).click();
  const picker = page.getByLabel('Choose comic files', { exact: true });
  await picker.waitFor({ state: 'attached' });
  const queue = page.getByRole('region', { name: 'Import queue' });
  const progress = queue.getByLabel('Overall import progress');
  const start = performance.now();
  await page.evaluate(() => {
    let last = performance.now();
    let phaseChanged = false;
    const phases = Object.fromEntries(['fixture', 'injecting', 'identifying', 'reviewing', 'saving', 'transition']
      .map(name => [name, { ticks: 0, maxGapMs: 0, maxGapEndedAt: 0, gapsMs: [] }]));
    const worstGaps = [];
    const beat = window.beat = { phase: 'fixture', phases, worstGaps, ticks: 0, maxGapMs: 0, maxGapEndedAt: 0, maxGapPhase: '' };
    window.setScalePhase = phase => {
      if (phase === beat.phase) return;
      beat.phase = phase;
      phaseChanged = true;
    };
    window.timer = setInterval(() => {
      const now = performance.now();
      const endedAt = Date.now();
      const gap = now - last;
      const phaseName = phaseChanged ? 'transition' : beat.phase;
      const phase = phases[phaseName];
      phase.gapsMs.push(Number(gap.toFixed(2)));
      if (gap > 100) {
        worstGaps.push({ gapMs: Number(gap.toFixed(2)), endedAt, phase: phaseName });
      }
      if (gap > beat.maxGapMs) Object.assign(beat, { maxGapMs: gap, maxGapEndedAt: endedAt, maxGapPhase: phaseName });
      if (gap > phase.maxGapMs) Object.assign(phase, { maxGapMs: gap, maxGapEndedAt: endedAt });
      last = now;
      phaseChanged = false;
      beat.ticks++;
      phase.ticks++;
    }, 100);
    // Pause as soon as the first queue controls render, before a fast batch can finish.
    window.scalePauseObserver = new MutationObserver(() => {
      const queue = document.querySelector('section[aria-label="Import queue"]');
      const pause = Array.from(queue?.querySelectorAll('button') ?? []).find(button => button.textContent.trim() === 'Pause');
      if (!pause) return;
      window.scalePauseObserver.disconnect();
      pause.click();
    });
    window.scalePauseObserver.observe(document.body, { subtree: true, childList: true });
  });
  try {
    // Bound each CDP message and avoid retaining the corpus in the Node process.
    let batch = [], rows = 0, firstBatch = true;
    for await (const group of fixtures(count)) {
      batch.push(...group);
      if (++rows % 12 && rows !== count + 2) continue;
      await picker.evaluate((input, files) => {
        window.setScalePhase('injecting');
        const transfer = new DataTransfer();
        for (const { name, type, folder, data } of files) {
          const bytes = Uint8Array.from(atob(data), c => c.charCodeAt(0));
          const file = new File([bytes], name, { type });
          if (folder) Object.defineProperty(file, 'webkitRelativePath', { value: folder + '/' + name });
          transfer.items.add(file);
        }
        input.files = transfer.files;
        input.dispatchEvent(new Event('change', { bubbles: true }));
      }, batch);
      batch = [];
      await progress.and(queue.locator(`progress[max="${rows}"]`)).waitFor();
      if (firstBatch) {
        await button('Resume').waitFor();
        firstBatch = false;
      }
      await page.evaluate(() => window.setScalePhase('fixture'));
    }
    await page.evaluate(() => window.setScalePhase('identifying'));
    await button('Resume').click();
    await button('Pause').waitFor({ state: 'hidden', timeout: 600000 });
    assert.equal(await progress.getAttribute('max'), String(count + 2));
    await page.evaluate(() => window.setScalePhase('reviewing'));
    await queue.locator('li').nth(1).locator('button').first().click();
    await page.getByRole('region', { name: 'Comic import preview' }).getByRole('button', { name: 'Skip', exact: true }).click();
    await button('Deselect all').click();
    await button('Select all').click();
    const save = queue.getByTestId('import-save-selected');
    assert.equal(await save.innerText(), `Add ${count} selected comics`);
    await page.evaluate(() => window.setScalePhase('saving'));
    await save.click();
    const summary = queue.getByText(/^Import finished/);
    await summary.waitFor({ timeout: 900000 });
    console.log(await summary.innerText());
    assert.equal(await summary.innerText(), `Import finished. Added ${count}, skipped 1, failed 1.`);
    assert.equal(await progress.getAttribute('value'), String(count + 2));
  } catch (error) {
    console.error((await queue.textContent({ timeout: 2000 }).catch(() => '')).slice(0, 850));
    throw error;
  } finally {
    const rawBeat = await page.evaluate(() => {
      clearInterval(window.timer);
      window.scalePauseObserver.disconnect();
      delete window.setScalePhase;
      return window.beat;
    }).catch(() => null);
    const percentile = (sorted, p) => sorted.length ? sorted[Math.max(0, Math.min(sorted.length - 1, Math.ceil(p * sorted.length) - 1))] : 0;
    const timing = rawBeat ? {
      elapsedMs: Number((performance.now() - start).toFixed(2)),
      ticks: rawBeat.ticks,
      maxGapMs: Number(rawBeat.maxGapMs.toFixed(2)),
      maxGapPhase: rawBeat.maxGapPhase,
      phases: Object.fromEntries(Object.entries(rawBeat.phases).map(([name, info]) => {
        const sorted = [...info.gapsMs].sort((a, b) => a - b);
        return [name, {
          ticks: info.ticks,
          over100msCount: sorted.filter(g => g > 100).length,
          p50Ms: percentile(sorted, 0.5),
          p95Ms: percentile(sorted, 0.95),
          p99Ms: percentile(sorted, 0.99),
          maxGapMs: Number(info.maxGapMs.toFixed(2)),
          maxGapEndedAt: info.maxGapEndedAt,
        }];
      })),
      topGaps: [...rawBeat.worstGaps].sort((a, b) => b.gapMs - a.gapMs).slice(0, 20),
    } : null;
    if (timing && globalThis.__scaleEvidenceDir) {
      fs.writeFileSync(path.join(globalThis.__scaleEvidenceDir, 'timing.json'), JSON.stringify(timing, null, 2) + '\n');
    }
    console.log(JSON.stringify(timing));
  }
}

function checkSpace(dir) {
  const { bavail, bsize } = fs.statfsSync(dir);
  assert.ok(bavail * bsize > 26 * 2 ** 30, 'Reserve 20 GiB free plus space for the AVD');
}

function sampleMemory(phone, app, peak) {
  // A fresh offline emulator has only the reader WebView. Sum isolated renderers per sample.
  const processes = phone.shell('ps -A -o PID,NAME').split('\n');
  const sample = { appKiB: 0, webviewKiB: 0, swapKiB: 0 };
  for (const line of processes) {
    const [pid, name] = line.trim().split(/\s+/);
    if (!/^\d+$/.test(pid) || (name !== app && !/webview.*:sandboxed_process/i.test(name))) continue;
    const memory = phone.shell(`dumpsys meminfo ${pid}`);
    sample[name === app ? 'appKiB' : 'webviewKiB'] += Number(memory.match(/TOTAL PSS:\s*(\d+)/)?.[1] ?? 0);
    sample.swapKiB += Number(memory.match(/TOTAL SWAP PSS:\s*(\d+)/)?.[1] ?? 0);
  }
  peak.appKiB = Math.max(peak.appKiB, sample.appKiB);
  peak.webviewKiB = Math.max(peak.webviewKiB, sample.webviewKiB);
  peak.combinedKiB = Math.max(peak.combinedKiB, sample.appKiB + sample.webviewKiB);
  peak.swapKiB = Math.max(peak.swapKiB, sample.swapKiB);
  peak.samples++;
  return sample;
}

async function android(apk, count = 200) {
  assert.ok(Number.isInteger(count) && count >= 6 && count <= 200);
  assert.ok(apk && fs.statSync(apk).isFile(), 'Supply a debug APK');
  const sdk = process.env.ANDROID_HOME || path.join(os.homedir(), '.local/opt/android-sdk');
  const adbPort = 15039;
  const port = 5640;
  const socket = 'tcp:127.0.0.1:' + adbPort;
  for (const privatePort of [adbPort, port, port + 1]) {
    const probe = net.createServer();
    await new Promise((resolve, reject) => probe.once('error', reject).listen(privatePort, '127.0.0.1', resolve));
    await new Promise((resolve, reject) => probe.close(error => error ? reject(error) : resolve()));
  }
  const cache = path.join(os.homedir(), '.cache', 'kana-scale');
  fs.mkdirSync(cache, { recursive: true });
  checkSpace(cache);
  const evidence = process.env.KANAPANEL_SCALE_EVIDENCE
    ? path.resolve(process.env.KANAPANEL_SCALE_EVIDENCE)
    : fs.mkdtempSync(path.join(cache, 'evidence-'));
  fs.mkdirSync(evidence, { recursive: true });
  const home = fs.mkdtempSync(path.join(cache, 'run-'));
  const peak = { appKiB: 0, webviewKiB: 0, combinedKiB: 0, swapKiB: 0, samples: 0 };
  const report = { count, peak, measurements: [] };
  let server, phone, device, timer;
  const cleanup = () => {
    phone?.stop();
    server?.kill();
    fs.rmSync(home, { recursive: true, force: true });
  };
  process.once('exit', cleanup);
  Object.assign(process.env, {
    TMPDIR: home, XDG_CACHE_HOME: home, ANDROID_USER_HOME: path.join(home, '.android'),
    ANDROID_EMULATOR_HOME: path.join(home, '.android'), ANDROID_HOME: home, ANDROID_SDK_ROOT: home,
    ADB_SERVER_SOCKET: socket, ANDROID_ADB_SERVER_PORT: String(adbPort), ADB_LOCAL_TRANSPORT_MAX_PORT: '1', ADB_MDNS_AUTO_CONNECT: '0',
    SCALE_SDK: sdk,
  });
  for (const key of ['ANDROID_SERIAL', 'ADB_VENDOR_KEYS', 'ANDROID_SDK_HOME', 'ANDROID_ADB_SERVER_ADDRESS']) delete process.env[key];
  // Override the shared harness's AVD defaults only for this invocation.
  for (const dir of ['platform-tools', 'system-images']) fs.symlinkSync(path.join(sdk, dir), path.join(home, dir));
  fs.mkdirSync(path.join(home, 'emulator'));
  fs.writeFileSync(path.join(home, 'emulator/emulator'), `#!/bin/sh
export ANDROID_HOME="$SCALE_SDK" ANDROID_SDK_ROOT="$SCALE_SDK"
exec "$SCALE_SDK/emulator/emulator" "$@" -memory 2048 -cores 2 -qemu -m 2048
`, { mode: 0o700 });
  const { APP, chooseComicLanguage, startEmulator } = await import('../../mobile/store/emulator.mjs');
  // Bind explicitly, excluding physical USB devices and the default server.
  const adb = path.join(sdk, 'platform-tools/adb');
  server = spawn(adb, [
    '-L', 'tcp:' + adbPort, '--one-device', 'emulator-' + port, 'server', 'nodaemon',
  ], { stdio: 'inherit' });
  const deadline = setTimeout(() => process.exit(124), 35 * 60000);
  try {
    await sleep(1000);
    assert.ok(server.exitCode === null && !server.signalCode, 'Private ADB failed to start');
    const initialDevices = execFileSync(adb, ['devices'], { encoding: 'utf8', timeout: 3000 });
    assert.match(initialDevices, /^List of devices attached\s*$/);
    phone = await startEmulator({ api: 35, port, screen: { width: 720, height: 1280, density: 320 } });
    const ramKiB = Number(phone.shell('grep MemTotal /proc/meminfo').split(/\s+/)[1]);
    const cores = Number(phone.shell('nproc'));
    Object.assign(report, { ramKiB, cores });
    console.log({ evidence, ramKiB, cores });
    assert.ok(ramKiB > 1500 * 1024 && ramKiB <= 2048 * 1024 && cores === 2);
    phone.install(path.resolve(apk));
    phone.shell('cmd connectivity airplane-mode enable');
    // phone.open() defaults to the shared Playwright ADB server.
    const devices = await _android.devices({ port: adbPort, omitDriverInstall: true });
    assert.deepEqual(devices.map(d => d.serial()), [phone.serial]);
    [device] = devices;
    device.setDefaultTimeout(30000);
    const open = async () => {
      phone.shell(`am start -W -n ${APP}/.MainActivity`);
      return (await device.webView({ pkg: APP })).page();
    };
    const page = await open();
    await page.getByRole('button', { name: 'My comics', exact: true }).first().waitFor();
    function measure() {
      const startedAt = Date.now();
      const sample = sampleMemory(phone, APP, peak);
      report.measurements.push({ startedAt, endedAt: Date.now(), ...sample });
      return sample;
    }
    report.baseline = measure();
    timer = setInterval(() => {
      checkSpace(home);
      measure();
    }, 3000);
    globalThis.__scaleEvidenceDir = evidence;
    await exercise(page, count);
    clearInterval(timer);
    measure();
    phone.picture(path.join(evidence, 'summary.png'));
    phone.shell(`am force-stop ${APP}`);
    while (device.webViews().some(view => view.pkg() === APP)) await sleep(100);
    const reopened = await open();
    await reopened.getByRole('button', { name: 'My comics', exact: true }).filter({ visible: true }).first().click();
    const persisted = phone.shell(`run-as ${APP} find files/comics -name manifest.json`)
      .split('\n').filter(file => /^files\/comics\/[^/]+\/[^/]+\/manifest\.json$/.test(file)).length;
    report.persisted = persisted;
    console.log({ persisted });
    assert.equal(persisted, count);
    await chooseComicLanguage(reopened);
    await reopened.getByTestId('comic-filter-toggle').click();
    await reopened.getByTestId('comic-filter-sheet').waitFor();
    await reopened.getByLabel('Search comics by title, author or publisher').fill(fixtureTitle(0));
    await reopened.getByTestId('comic-filter-done').click();
    await reopened.getByTestId('comic-filter-sheet').waitFor({ state: 'detached' });
    await reopened.getByText(fixtureTitle(0), { exact: true }).first().waitFor();
    phone.picture(path.join(evidence, 'reopened-library.png'));
    assert.ok(peak.appKiB && peak.webviewKiB, 'Missing PSS measurements');
    assert.deepEqual(phone.crashes(), []);
  } catch (error) {
    try { phone?.picture(path.join(evidence, 'failure.png')); } catch (captureError) { console.error(captureError); }
    throw error;
  } finally {
    clearInterval(timer);
    const launcherLog = path.join(home, 'kanapanel-emulator', `kanapanel_35_${port}.log`);
    if (fs.existsSync(launcherLog)) fs.copyFileSync(launcherLog, path.join(evidence, 'emulator.log'));
    fs.writeFileSync(path.join(evidence, 'memory.json'), JSON.stringify(report, null, 2) + '\n');
    console.log({ peak, evidence });
    try { await device?.close(); } finally {
      clearTimeout(deadline);
      process.removeListener('exit', cleanup);
      cleanup();
      // The emulator may recreate its network lock while its child processes exit.
      await sleep(5000);
      fs.rmSync(home, { recursive: true, force: true });
    }
  }
}

if (process.argv[1] === import.meta.filename) await android(process.argv[2], Number(process.argv[3] ?? 200));
