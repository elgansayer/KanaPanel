import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { parseStoreArgs, resolveVideoOutputs } from './capturePaths.mjs';

const sha256 = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

test('store video outputs stay inside selected directory and preserve home sentinel', () => {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'kp-217-'));
  try {
    const fakeHome = path.join(scratch, 'home');
    const outDir = path.join(scratch, 'out');
    fs.mkdirSync(fakeHome, { recursive: true });
    const sentinel = path.join(fakeHome, 'kanapanel-promo.mp4');
    fs.writeFileSync(sentinel, 'sentinel-video-bytes-do-not-overwrite');
    const beforeHash = sha256(sentinel);

    const parsed = parseStoreArgs(['video', '--out', outDir]);
    assert.equal(parsed.what, 'video');
    assert.equal(parsed.outDir, outDir);
    assert.equal(parsed.overwrite, false);

    const outputs = resolveVideoOutputs({
      root: path.join(scratch, 'repo'),
      outDir: parsed.outDir,
      env: { HOME: fakeHome },
      overwrite: parsed.overwrite,
    });
    assert.equal(outputs.outputDir, path.resolve(outDir));
    assert.equal(outputs.vertical, path.join(outDir, 'app.mp4'));
    assert.equal(outputs.poster, path.join(outDir, 'app-video.webp'));
    assert.equal(outputs.wide, path.join(outDir, 'kanapanel-promo.mp4'));
    assert.ok(outputs.intermediatesDir.startsWith(path.resolve(outDir) + path.sep));

    // Confirm ffmpeg can encode both outputs into the selected dir without touching HOME sentinel.
    fs.mkdirSync(outputs.outputDir, { recursive: true });
    execFileSync('ffmpeg', [
      '-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=yellow:s=320x240:d=0.5:r=10',
      '-c:v', 'libx264', '-pix_fmt', 'yuv420p', outputs.vertical,
    ]);
    execFileSync('ffmpeg', [
      '-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=yellow:s=320x240:d=0.5:r=10',
      '-c:v', 'libx264', '-pix_fmt', 'yuv420p', outputs.wide,
    ]);
    const vInfo = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', outputs.vertical], { encoding: 'utf8' }).trim();
    const wInfo = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', outputs.wide], { encoding: 'utf8' }).trim();
    assert.ok(Number(vInfo) > 0 && Number(wInfo) > 0);
    assert.equal(sha256(sentinel), beforeHash);

    // Explicit external destination pointing at an existing file is blocked unless overwrite is enabled.
    assert.throws(() => resolveVideoOutputs({
      root: path.join(scratch, 'repo'),
      outDir,
      env: { HOME: fakeHome, KANAPANEL_PROMO_OUTPUT: sentinel },
      overwrite: false,
    }), /Refusing to overwrite/);

    const allowed = resolveVideoOutputs({
      root: path.join(scratch, 'repo'),
      outDir,
      env: { HOME: fakeHome, KANAPANEL_PROMO_OUTPUT: sentinel, KANAPANEL_PROMO_OVERWRITE: '1' },
      overwrite: false,
    });
    assert.equal(allowed.wide, path.resolve(sentinel));
  } finally {
    fs.rmSync(scratch, { recursive: true, force: true });
  }
});
