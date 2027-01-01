import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const proposal = 'docs/volume-grouping-proposal.md';

/** The systems the proposal has to extend, and the words the issue asks for. */
const NAMED = [
  'src/services/firestoreService.ts',
  'src/utils/appView.ts',
  'navigateFallbackAllowlist',
  'vite.config.ts',
  'users/${uid}/series',
  'users/${uid}/progress',
  'src/utils/improveRules.ts',
  'src/native/downloadComic.ts',
  'src/native/comicImport.ts',
  'firestore.rules',
  'docs/resume-account-sync-audit.md',
  'Mokuro Reader',
  'admin-only',
  'telemetry',
];

/** Firestore paths, not files of this checkout. */
const firestorePath = (name: string) => name.startsWith('users/') || name.startsWith('communitySeries');

test('the proposal names the systems it would extend', () => {
  const text = fs.readFileSync(proposal, 'utf8');
  for (const name of NAMED) assert.ok(text.includes(name), `the proposal does not name ${name}`);
});

test('the proposal is prose and not code', () => {
  const text = fs.readFileSync(proposal, 'utf8');
  assert.ok(!text.includes('```'), 'the proposal has a code fence');
  for (const line of text.split('\n')) {
    for (const start of ['import ', 'export ', 'const ', 'function ']) {
      assert.ok(!line.startsWith(start), `a line starts with ${start.trim()}: ${line}`);
    }
  }
});

test('every path the proposal names is in this checkout', () => {
  const text = fs.readFileSync(proposal, 'utf8');
  for (const span of text.match(/`[^`\n]+`/g) ?? []) {
    const name = span.slice(1, -1);
    if (!name.includes('/') || name.includes(' ') || firestorePath(name)) continue;
    assert.ok(fs.existsSync(name), `not in this checkout: ${name}`);
  }
});
