// Runs the real app in an Android emulator of its own, for the store pictures, the video and the phone
// test. It only ever talks to that emulator, so a phone on the same computer is left alone.
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { _android } from 'playwright-core';
import { sampleComicZip } from './sample-comic.mjs';

export const APP = 'app.kanapanel.reader';
const SDK = process.env.ANDROID_HOME || path.join(os.homedir(), '.local/opt/android-sdk');
const HOME = path.join(process.env.XDG_CACHE_HOME || path.join(os.homedir(), '.cache'), 'kanapanel-emulator');
const ADB = path.join(SDK, 'platform-tools/adb');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Search and filters open in a responsive sheet/drawer on every screen size.
export async function openComicFilters(page) {
  const sheet = page.getByTestId('comic-filter-sheet');
  if (!(await sheet.isVisible())) {
    await page.getByTestId('comic-filter-toggle').click();
    await sheet.waitFor();
  }
  await page.getByTestId('comic-language-picker').waitFor();
}

export async function closeComicFilters(page) {
  const sheet = page.getByTestId('comic-filter-sheet');
  if (await sheet.isVisible()) {
    await page.getByTestId('comic-filter-done').click();
    await sheet.waitFor({ state: 'detached' });
  }
}

export async function setFreeComicFilter(page, enabled) {
  await openComicFilters(page);
  const free = page.getByTestId('comic-free-filter');
  if ((await free.getAttribute('aria-pressed') === 'true') !== enabled) await free.click();
  await closeComicFilters(page);
}

/** Google Play takes 9:16 pictures. */
export const SCREENS = {
  phone: { width: 1080, height: 1920, density: 420 },
  'tablet-7': { width: 1080, height: 1920, density: 288 },
  'tablet-10': { width: 1440, height: 2560, density: 288 },
};

export async function chooseComicLanguage(page, language) {
  await openComicFilters(page);
  const picker = page.getByTestId('comic-language-picker');
  if (await picker.locator('option[value="*"]').count()) await picker.selectOption('*');
  if (language) await picker.selectOption(language);
  await closeComicFilters(page);
}

/** The newest installed image of an Android version, best first: one that lets a release build be tested. */
function systemImage(api) {
  const images = path.join(SDK, 'system-images');
  const version = fs.readdirSync(images).find((name) => name === `android-${api}` || name.startsWith(`android-${api}.`));
  const kind = version && ['google_apis', 'google_apis_playstore', 'default'].find((k) => fs.existsSync(path.join(images, version, k, 'x86_64')));
  if (!kind) throw new Error(`Install an x86_64 system image for Android API ${api} with sdkmanager.`);
  return { version, kind, dir: `system-images/${version}/${kind}/x86_64/` };
}

export async function startEmulator({ api = 35, port = 5584, screen = SCREENS.phone } = {}) {
  const serial = `emulator-${port}`;
  const name = `kanapanel_${api}_${port}`;
  const avd = path.join(HOME, `${name}.avd`);
  const adb = (...args) => execFileSync(ADB, ['-s', serial, ...args], { maxBuffer: 64e6, stdio: ['ignore', 'pipe', 'pipe'] });
  const shell = (command) => adb('shell', command).toString().trim();
  const ready = () => { try { return shell('getprop sys.boot_completed') === '1'; } catch { return false; } };
  let stop = () => {};
  // One that is already running, started with `node mobile/store/emulator.mjs`, saves the wait
  if (ready()) {
    if (!adb('emu', 'avd', 'name').toString().startsWith(name)) throw new Error(`${serial} belongs to something else.`);
  } else {
    const image = systemImage(api);
    fs.rmSync(avd, { recursive: true, force: true });
    fs.mkdirSync(avd, { recursive: true });
    fs.writeFileSync(path.join(HOME, `${name}.ini`), `avd.ini.encoding=UTF-8\npath=${avd}\ntarget=${image.version}\n`);
    fs.writeFileSync(path.join(avd, 'config.ini'), Object.entries({
      AvdId: name, 'abi.type': 'x86_64', 'hw.cpu.arch': 'x86_64', 'hw.cpu.ncore': 6, 'hw.ramSize': 4096, 'vm.heapSize': 512,
      'image.sysdir.1': image.dir, 'tag.id': image.kind, 'PlayStore.enabled': image.kind.endsWith('playstore'),
      'hw.lcd.width': screen.width, 'hw.lcd.height': screen.height, 'hw.lcd.density': screen.density,
      'hw.keyboard': 'yes', 'hw.gpu.enabled': 'yes', 'hw.gpu.mode': 'swiftshader_indirect', 'disk.dataPartition.size': '4G',
      'hw.audioInput': 'no', 'hw.camera.back': 'none', 'hw.camera.front': 'none', 'fastboot.forceColdBoot': 'yes',
    }).map(([key, value]) => `${key}=${value}\n`).join(''));

    const log = fs.openSync(path.join(HOME, `${name}.log`), 'w');
    const emulator = spawn(path.join(SDK, 'emulator/emulator'), [
      '-avd', name, '-port', String(port), '-no-window', '-no-audio', '-no-boot-anim', '-no-snapshot', '-gpu', 'swiftshader_indirect',
    ], { env: { ...process.env, ANDROID_AVD_HOME: HOME, ANDROID_SDK_ROOT: SDK, ANDROID_HOME: SDK }, stdio: ['ignore', log, log] });
    stop = () => {
      emulator.kill('SIGKILL');
      fs.rmSync(avd, { recursive: true, force: true });
      fs.rmSync(path.join(HOME, `${name}.ini`), { force: true });
    };
    process.once('exit', stop);
    for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => process.exit(1));
    for (let i = 0; !ready(); i += 1) {
      if (emulator.exitCode !== null || i > 240) throw new Error(`The emulator did not start. See ${HOME}/${name}.log`);
      await sleep(1000);
    }
  }
  for (const scale of ['window_animation_scale', 'transition_animation_scale', 'animator_duration_scale']) shell(`settings put global ${scale} 0`);
  // Full bars and twelve o'clock, as Google asks for store pictures
  shell('settings put global sysui_demo_allowed 1');
  const demo = (extra) => shell(`am broadcast -a com.android.systemui.demo -e command ${extra}`);
  const tidyStatusBar = () => {
    demo('exit'); // or every call adds another network sign
    demo('enter');
    demo('clock -e hhmm 1200');
    demo('battery -e level 100 -e plugged false');
    demo('network -e wifi show -e level 4 -e fully true');
    demo('network -e mobile hide');
    demo('notifications -e visible false');
  };

  let device;
  let shift;
  /** Learns where the page is on the screen (it starts below the status bar) from a touch the app never sees. */
  async function measure(page) {
    const seen = page.evaluate(() => new Promise((resolve) => {
      const kinds = ['pointerdown', 'pointerup', 'touchstart', 'touchend', 'click'];
      let done;
      const catchTouch = (e) => {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (e.type === 'pointerdown') {
          resolve([e.clientX, e.clientY]);
          clearTimeout(done); // A lost touch can still arrive after the next one
          done = setTimeout(() => kinds.forEach((kind) => removeEventListener(kind, catchTouch, true)), 600);
        }
      };
      kinds.forEach((kind) => addEventListener(kind, catchTouch, { capture: true, passive: false }));
    }));
    let at;
    // A busy computer can lose a touch
    for (let i = 0; !at; i += 1) {
      if (i === 5) throw new Error('The app does not feel any touch.');
      await sleep(300);
      shell('input tap 300 600');
      at = await Promise.race([seen, sleep(3000)]);
    }
    const [x, y] = at;
    await sleep(700);
    const ratio = await page.evaluate(() => devicePixelRatio);
    return { ratio, x: 300 - x * ratio, y: 600 - y * ratio };
  }
  async function onScreen(page, x, y) {
    shift ??= await measure(page);
    return [Math.round(x * shift.ratio + shift.x), Math.round(y * shift.ratio + shift.y)];
  }

  const phone = {
    api, serial, adb, shell, sleep, stop, tidyStatusBar,
    install: (apk) => adb('install', '-r', '-g', apk),
    /** Turns the emulator into another size of phone or tablet. */
    async setScreen({ width, height, density }) {
      if (shell('wm size').endsWith(`${width}x${height}`) && shell('wm density').endsWith(` ${density}`)) return;
      shell(`wm size ${width}x${height}`);
      shell(`wm density ${density}`);
      shift = undefined;
      await sleep(3000); // Android restarts apps that were open
    },
    /** Opens the app and returns its page. */
    async open() {
      shell(`am start -W -n ${APP}/.MainActivity`);
      return phone.page();
    },
    async page() {
      if (!device) {
        device = (await _android.devices({ omitDriverInstall: true })).find((d) => d.serial() === serial);
        device.setDefaultTimeout(30_000);
      }
      const page = await (await device.webView({ pkg: APP })).page();
      page.setDefaultTimeout(10_000);
      return page;
    },
    /** A real finger on the glass, so that touch works as it does for a reader. */
    async tap(page, target) {
      shift ??= await measure(page);
      await target.scrollIntoViewIfNeeded();
      let box;
      for (let last; ; last = JSON.stringify(box)) {
        box = await target.boundingBox();
        if (box && last === JSON.stringify(box)) break; // It has stopped moving
        await sleep(150);
      }
      const [x, y] = await onScreen(page, box.x + box.width / 2, box.y + box.height / 2);
      shell(`input tap ${x} ${y}`);
      return { x, y };
    },
    async swipe(page, target, dx, dy = 0) {
      const box = await target.boundingBox();
      const x = box.x + box.width / 2;
      const y = box.y + box.height / 2;
      const from = await onScreen(page, x - dx / 2, y - dy / 2);
      const to = await onScreen(page, x + dx / 2, y + dy / 2);
      shell(`input swipe ${from.join(' ')} ${to.join(' ')} 250`);
    },
    /** Adds KanaPanel's own comic the way a reader does, and opens it. */
    async addSampleComic(page) {
      await page.getByRole('button', { name: 'My comics' }).filter({ visible: true }).first().click();
      await page.getByRole('button', { name: /^Add (a )?comic/ }).first().click();
      const dialog = page.getByRole('dialog');
      await dialog.getByRole('button', { name: 'Choose comic files' }).waitFor();
      await dialog.getByLabel('Choose comic files').setInputFiles({
        name: 'rainy-day-cat.kanapanel.zip', mimeType: 'application/zip', buffer: Buffer.from(await sampleComicZip()),
      });
      await dialog.getByText('1 chapter found', { exact: true }).waitFor();
      await dialog.getByRole('button', { name: 'Add comic' }).click();
      await page.getByTestId('open-chapters-btn').waitFor({ timeout: 30_000 });
    },
    async close() {
      shell(`am force-stop ${APP}`);
      shift = undefined; // the status bar may be another height next time
      while (device?.webViews().some((view) => view.pkg() === APP)) await sleep(100);
    },
    picture: (file) => fs.writeFileSync(file, adb('exec-out', 'screencap', '-p')),
    /** Records the screen while `act` runs. */
    async record(file, act) {
      const recording = spawn(ADB, ['-s', serial, 'shell', 'screenrecord --bit-rate 16000000 /sdcard/kanapanel.mp4'], { stdio: 'ignore' });
      const done = new Promise((resolve) => recording.once('exit', resolve));
      await sleep(1000);
      try {
        await act();
      } finally {
        shell('pkill -INT screenrecord || true');
        await done;
      }
      await sleep(500);
      adb('pull', '/sdcard/kanapanel.mp4', file);
      shell('rm /sdcard/kanapanel.mp4');
    },
    /** What the app or Android wrote when something broke. */
    crashes: () => adb('logcat', '-d', '-b', 'crash').toString().split('\n').filter((line) => line.includes(APP) || line.includes('FATAL')),
  };
  return phone;
}

// node mobile/store/emulator.mjs [api]: keeps one running, so that the scripts start at once
if (process.argv[1] === import.meta.filename) {
  const { serial } = await startEmulator({ api: Number(process.argv[2]) || 35 });
  console.log(`${serial} is ready. Press Ctrl+C to stop it.`);
  setInterval(() => {}, 1e6);
}
