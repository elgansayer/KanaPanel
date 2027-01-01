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

test('the app applies the comic’s remembered fit and translation reveal to the reader only', () => {
  const app = fs.readFileSync('src/App.tsx', 'utf8');
  for (const name of ['resolveComicFit', 'resolveComicShowTranslation']) {
    assert.match(app, new RegExp(`import[^;]*\\b${name}\\b[^;]*from '\\./utils/comicPreferences'`), `${name} is imported`);
    assert.match(app, new RegExp(`\\b${name}\\(`), `${name} is called`);
  }
  assert.match(app, /showTranslation:\s*comicShowTranslation/, 'reader settings carry the comic translation override');
  assert.match(app, /<PanelFocusLab[\s\S]*?settings=\{readerSettings\}[\s\S]*?rememberedFit=\{comicFit\}[\s\S]*?onFitChange=\{setComicFitNow\}/, 'Panel Lab gets the comic fit and reader settings');
  assert.match(app, /<ChapterTranscript[\s\S]*?settings=\{readerSettings\}/, 'the transcript gets the comic translation override');
  assert.match(app, /<PanelStreamItem[\s\S]*?settings=\{readerSettings\}/, 'stream items get the comic translation override');
  assert.ok(/translatingOpenChapter = activeView === 'reader' && comicShowTranslation/.test(app), 'the comic override controls active reader translation');
  assert.ok(/if \(!translatingOpenChapter \|\| !chapterData/.test(app), 'translation waits for the open chapter');
  assert.match(app, /viewMode:\s*comicViewMode,[\s\S]*?fit:\s*comicFitNow,[\s\S]*?showTranslation:\s*comicShowTranslation/, 'Remember saves the whole comic record');
  assert.match(app, /onRememberLayout=/, 'the layout controls cover the whole record');
  assert.match(app, /onResetLayout=/, 'the reset control clears the whole record');

  const panelLab = fs.readFileSync('src/components/PanelFocusLab.tsx', 'utf8');
  assert.match(panelLab, /import type \{[^}]*\bComicFit\b[^}]*\} from '\.\.\/utils\/comicPreferences'/, 'Panel Lab imports ComicFit');
  assert.match(panelLab, /rememberedFit\?: ComicFit/, 'Panel Lab accepts a remembered fit');
  assert.match(panelLab, /onFitChange\?: \(fit: ComicFit\) => void/, 'Panel Lab reports the effective fit');
  assert.match(
    panelLab,
    /zoomed\?\.panelId === panel\.panel_id \? zoomed\.zoom : rememberedFit === 'fill' \? 'fill' : null/,
    'a remembered fill starts each panel filled, while an explicit panel zoom wins'
  );
  assert.match(
    panelLab,
    /onFitChange\?\.\(zoomOf\(activePanel\) === null \? 'whole' : 'fill'\)/,
    'the active panel reports its effective fit'
  );
  assert.match(panelLab, /setZoomed\(\{ panelId: activePanel\.panel_id, zoom \}\)/, 'a pinch sets an explicit panel zoom');
  assert.match(panelLab, /setZoomed\(\{ panelId: panel\.panel_id, zoom \}\)/, 'a pinch in scroll mode sets an explicit panel zoom');
});

test('the options show the comic translation override and change it on that comic', () => {
  const app = fs.readFileSync('src/App.tsx', 'utf8');
  assert.match(app, /const changeReaderSettings = useCallback\(/);
  assert.match(
    app,
    /setComicPreference\(window\.localStorage, activeProfileId, activeSeriesSlug, \{\s*\.\.\.comicPrefs\[activeSeriesSlug\],\s*showTranslation: next\.showTranslation,/,
    'toggling translation updates the open comic override',
  );
  assert.match(app, /<AccessibilityControls\s+settings=\{readerSettings\}/, 'the sidebar shows the comic translation override');
  assert.match(
    app,
    /<DisplayDrawer[\s\S]*?settings=\{readerSettings\}[\s\S]*?onChange=\{changeReaderSettings\}/,
    'the options window shows and changes the comic translation override',
  );
  assert.match(
    app,
    /<AccessibilityControls[\s\S]*?onChange=\{changeReaderSettings\}/,
    'the sidebar changes the comic translation override',
  );
});

test('the chapter More sheet offers remember and reset layout rows', () => {
  const source = fs.readFileSync('src/components/ChapterBar.tsx', 'utf8');
  assert.match(source, /['"]remember-layout-btn['"]/);
  assert.match(source, /['"]reset-layout-btn['"]/);
});
