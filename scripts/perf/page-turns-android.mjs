// Android page-turn measurements: same in-page turn/blank-frame helpers, plus PSS memory from adb.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { measureBurst, measureTurn, round, summarize } from './page-turn-browser.mjs';
import { APP, startEmulator } from '../../mobile/store/emulator.mjs';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export async function androidMeasure({ ROOT, CACHE, panelCount, label, jsonPath, depth, cancel, args, longComicZip }) {
  const value = (name, fallback) => {
    const at = args.indexOf(name);
    return at >= 0 && args[at + 1] && !args[at + 1].startsWith('--') ? args[at + 1] : fallback;
  };
  const api = Number(value('--api', 35));
  const port = Number(value('--port', 5586));
  const apk = path.resolve(value('--apk', path.join(ROOT, 'android/app/build/outputs/apk/debug/app-debug.apk')));
  assert.ok(fs.existsSync(apk), `Android APK not found at ${apk}; build it with npm run sync:mobile and (cd android && ./gradlew assembleDebug)`);
  const zip = await longComicZip();
  const phone = await startEmulator({ api, port });
  const setOnline = (yes) => phone.shell(`cmd connectivity airplane-mode ${yes ? 'disable' : 'enable'}`);

  let page;
  let peakPssKb = 0;
  const pssKb = () => {
    try {
      const out = phone.shell(`dumpsys meminfo ${APP}`);
      const match = out.match(/^\s*TOTAL(?:\s+PSS:)?\s+([\d,]+)/m) || out.match(/TOTAL\s+PSS:?\s*([\d,]+)/);
      return match ? Number(match[1].replaceAll(',', '')) : 0;
    } catch {
      return 0;
    }
  };
  const samplePss = () => {
    const kb = pssKb();
    if (kb > peakPssKb) peakPssKb = kb;
    return kb;
  };

  const counterIndex = async () => {
    const text = (await page.getByTestId('panel-lab-counter').textContent()) ?? '';
    const match = /(\d+)\s*\/\s*(\d+)/.exec(text);
    return match ? Number(match[1]) : 0;
  };
  const firstImageReady = () => page.waitForFunction(() => {
    const stage = document.querySelector('[data-testid="panel-lab-swipe-stage"]') ||
      document.querySelector('[data-testid="panel-lab-scroll-stage"]');
    const img = stage?.querySelector('img');
    return Boolean(img && img.complete && img.naturalWidth > 0 && !(stage.textContent || '').includes('Loading panel'));
  });
  async function enterPanelLab() {
    if (!(await page.getByTestId('panel-lab-counter').count())) {
      const switchBtn = page.getByTestId('reader-mode-switch');
      if (await switchBtn.count()) await switchBtn.click();
      else await page.getByRole('button', { name: /Panel Lab/ }).filter({ visible: true }).first().click();
    }
    await page.getByTestId('panel-lab-counter').waitFor();
    const start = page.getByTestId('panel-lab-hint').getByRole('button');
    if (await start.count()) await start.click();
  }
  async function moveToPanelOne() {
    const current = await counterIndex();
    for (let index = current; index > 1; index -= 1) await measureTurn(page, 'prev', index - 1, panelCount);
  }
  async function measureAll() {
    let phasePeakKb = 0;
    const record = () => {
      const kb = pssKb();
      if (kb > phasePeakKb) phasePeakKb = kb;
      if (kb > peakPssKb) peakPssKb = kb;
      return kb;
    };
    peakPssKb = Math.max(peakPssKb, samplePss());
    const beforePss = record();
    phasePeakKb = beforePss;
    const sampler = setInterval(record, 150);
    try {
      const forward = [];
      for (let i = 0; i < 30; i += 1) {
        forward.push(await measureTurn(page, 'next', i + 2, panelCount));
        if (i % 5 === 4) record();
      }
      const afterForwardPss = record();
      const forwardPeakPss = phasePeakKb;
      const back = [];
      for (let i = 0; i < 30; i += 1) {
        back.push(await measureTurn(page, 'prev', 30 - i, panelCount));
        if (i % 5 === 4) record();
      }
      const afterBackPss = record();
      const backPeakPss = phasePeakKb;
      const burstClicks = Math.min(12, panelCount - 1);
      const burst = await measureBurst(page, 'next', burstClicks, 1, panelCount, 40);
      const afterBurstPss = record();
      const burstPeakPss = phasePeakKb;
      return {
        beforePssMB: round(beforePss / 1024, 1),
        forward: { ...summarize(forward), peakPssMB: round(forwardPeakPss / 1024, 1), afterPssMB: round(afterForwardPss / 1024, 1), turnsRaw: forward },
        backtrack: { ...summarize(back), peakPssMB: round(backPeakPss / 1024, 1), afterPssMB: round(afterBackPss / 1024, 1), turnsRaw: back },
        rapidBurst: {
          clicks: burstClicks, intervalMs: 40, ms: round(burst.ms), blankFrames: burst.blankFrames, frames: burst.frames,
          peakHeapMB: round(burst.peakHeap / (1024 * 1024), 1), endHeapMB: round(burst.endHeap / (1024 * 1024), 1),
          peakPssMB: round(burstPeakPss / 1024, 1), afterPssMB: round(afterBurstPss / 1024, 1),
        },
      };
    } finally {
      clearInterval(sampler);
    }
  }

  try {
    phone.install(apk);
    phone.shell(`pm clear ${APP}`);
    phone.shell('logcat -b crash -c');
    phone.shell('settings put system font_scale 1.0');
    phone.shell('settings put system accelerometer_rotation 0');
    phone.shell('settings put system user_rotation 0');
    setOnline(true);
    page = await phone.open();
    await page.getByRole('button', { name: 'My comics' }).filter({ visible: true }).first().waitFor();
    if (await page.getByTestId('improve-question').count()) {
      await page.getByTestId('improve-no').click();
      await page.getByTestId('improve-question').waitFor({ state: 'detached' });
    }
    await page.getByRole('button', { name: 'My comics' }).filter({ visible: true }).first().click();
    await page.getByRole('button', { name: /^Add (a )?comic/ }).first().click();
    await page.getByRole('dialog').getByText('Processed comic', { exact: true }).click();
    await page.getByLabel('Choose comic files').setInputFiles({
      name: 'perf-long-cat.kanapanel.zip', mimeType: 'application/zip', buffer: zip,
    });
    await page.getByRole('dialog').getByRole('button', { name: 'Add comic' }).click();
    await page.getByTestId('open-chapters-btn').waitFor();
    if (depth) {
      const url = new URL(page.url());
      url.searchParams.set('pagePreloadDepth', String(depth));
      if (cancel) url.searchParams.set('pagePreloadCancel', '1');
      await page.goto(url.toString());
      await page.getByTestId('open-chapters-btn').waitFor();
    }
    await enterPanelLab();
    await firstImageReady();
    assert.equal(await counterIndex(), 1, 'the long comic opens on its first panel');
    assert.ok((await page.getByTestId('panel-lab-counter').textContent()).trim() === `1/${panelCount}`, 'panel count matches');

    peakPssKb = samplePss();
    const startedAt = new Date().toISOString();
    const online = await measureAll();

    // Return to the first panel, let the saved place settle, then reopen the app offline.
    await moveToPanelOne();
    await sleep(1600);
    await phone.close();
    setOnline(false);
    await sleep(800);
    page = await phone.open();
    await page.getByTestId('open-chapters-btn').waitFor({ timeout: 30_000 });
    await enterPanelLab();
    await firstImageReady();
    const reopenedAt = await counterIndex();
    if (reopenedAt !== 1) await moveToPanelOne();
    const offline = await measureAll();
    setOnline(true);

    const crashes = phone.crashes();
    const result = {
      label, mode: 'android', api, emulatorPort: port, panelCount, depth: depth || null, cancel,
      apk: path.relative(ROOT, apk), startedAt, online, offline, crashes,
    };
    printAndroidTable(result);
    fs.mkdirSync(path.dirname(jsonPath), { recursive: true });
    fs.writeFileSync(jsonPath, `${JSON.stringify(result, null, 2)}\n`);
    console.log(`JSON written to ${jsonPath}`);
    assert.deepEqual(crashes, []);
    return result;
  } finally {
    try { setOnline(true); } catch { /* emulator may already be gone */ }
  }
}

function printAndroidTable(result) {
  console.log(`\n${result.label}: Android API ${result.api}, ${result.panelCount} panels, ${result.startedAt}`);
  console.log('phase            turns  median ms  p95 ms  max ms  blank frames  peak heap MB  peak PSS MB');
  const row = (name, data, pss) => {
    const turns = data.turns ?? data.clicks;
    const median = data.medianMs ?? data.ms;
    const p95 = data.p95Ms ?? data.ms;
    const max = data.maxMs ?? data.ms;
    const blank = data.totalBlankFrames ?? data.blankFrames;
    console.log(
      `${name.padEnd(15)} ${String(turns).padStart(5)}  ${String(median).padStart(9)}  ${String(p95).padStart(6)}  ${String(max).padStart(6)}  ${String(blank).padStart(12)}  ${String(data.peakHeapMB).padStart(12)}  ${String(pss).padStart(11)}`
    );
  };
  for (const [online, phases] of [['online', result.online], ['offline', result.offline]]) {
    row(`${online} forward`, phases.forward, phases.forward.peakPssMB);
    row(`${online} backtrack`, phases.backtrack, phases.backtrack.peakPssMB);
    row(`${online} burst`, phases.rapidBurst, phases.rapidBurst.peakPssMB);
  }
}
