import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { VIEW_PATHS, viewFromPath, type AppView } from './appView';

test('every screen of the website has its own address', () => {
  for (const [view, path] of Object.entries(VIEW_PATHS)) {
    assert.equal(viewFromPath(path), view as AppView);
    assert.equal(viewFromPath(`${path}/`), view as AppView);
  }
  assert.equal(viewFromPath('/app/something-else'), 'reader');
});

test('the service worker answers every screen, and not the policy pages', () => {
  const source = /navigateFallbackAllowlist: \[\/(.+)\/\],/.exec(fs.readFileSync('vite.config.ts', 'utf8'))?.[1];
  assert.ok(source);
  const allowed = new RegExp(source);
  for (const path of Object.values(VIEW_PATHS)) {
    assert.match(path, allowed);
    assert.match(`${path}?open=account`, allowed);
  }
  for (const path of ['/', '/privacy', '/app/privacy/', '/app/account-deletion/']) assert.doesNotMatch(path, allowed);
});
