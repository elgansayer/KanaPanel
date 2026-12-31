import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

test('the app wires per-comic layout through the preference store', () => {
  const source = fs.readFileSync('src/App.tsx', 'utf8');
  for (const name of ['loadComicPreferences', 'resolveComicViewMode', 'setComicPreference']) {
    assert.match(source, new RegExp(`import[^;]*\\b${name}\\b[^;]*from '\\./utils/comicPreferences'`), `${name} is imported`);
    assert.match(source, new RegExp(`\\b${name}\\(`), `${name} is called`);
  }
  assert.match(
    source,
    /window\.localStorage\.setItem\(READER_VIEW_STORAGE_KEY,\s*readerViewMode\)/,
    'the usual layout is still saved unscoped',
  );
  assert.match(source, /onRememberLayout=/, 'ChapterBar gets the remember action');
  assert.match(source, /onResetLayout=/, 'ChapterBar gets the reset action');
});

test('the chapter More sheet offers remember and reset layout rows', () => {
  const source = fs.readFileSync('src/components/ChapterBar.tsx', 'utf8');
  assert.match(source, /['"]remember-layout-btn['"]/);
  assert.match(source, /['"]reset-layout-btn['"]/);
});
