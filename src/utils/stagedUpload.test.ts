import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import test from 'node:test';
import { publishStagedUpload, readPriorUploadManifest, resolveUploadFile } from './stagedUpload';

test('a failed processed replacement restores the original picture, data and manifest', (runner) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kanapanel-upload-rollback-'));
  runner.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const live = path.join(dir, 'live');
  const stage = path.join(dir, 'stage');
  const write = (base: string, relative: string, value: string) => {
    const name = path.join(base, relative);
    fs.mkdirSync(path.dirname(name), { recursive: true });
    fs.writeFileSync(name, value, 'utf8');
  };
  const panel = 'chapter_0001/panel.webp';
  const data = 'chapter_0001/data.json';
  for (const relative of [panel, data, 'manifest.json']) write(live, relative, 'old ' + relative);
  write(stage, 'pending/' + panel, 'new picture');
  assert.throws(() => publishStagedUpload(stage, live, [panel, data, 'manifest.json']), /ENOENT/u);
  for (const relative of [panel, data, 'manifest.json']) {
    assert.equal(fs.readFileSync(path.join(live, relative), 'utf8'), 'old ' + relative);
  }
  assert.equal(fs.readFileSync(path.join(stage, 'pending', panel), 'utf8'), 'new picture');
  write(stage, 'pending/' + data, 'new data');
  write(stage, 'pending/manifest.json', 'new manifest');
  publishStagedUpload(stage, live, [panel, data, 'manifest.json']);
  assert.equal(fs.readFileSync(path.join(live, panel), 'utf8'), 'new picture');
  assert.equal(fs.readFileSync(path.join(live, 'manifest.json'), 'utf8'), 'new manifest');
});

test('processed imports distinguish a new manifest from one that cannot be read safely', (runner) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kanapanel-upload-manifest-'));
  runner.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const filename = path.join(dir, 'manifest.json');
  assert.deepEqual(readPriorUploadManifest(filename), { chapters: [] });
  fs.writeFileSync(filename, '{"chapters":[{}]}');
  assert.throws(() => readPriorUploadManifest(filename), /Invalid existing upload manifest/);
  assert.equal(fs.readFileSync(filename, 'utf8'), '{"chapters":[{}]}');
  assert.throws(() => resolveUploadFile(dir, '../chapter.json'), /Invalid upload file path/);
});
