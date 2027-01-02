import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import type { DialogueEntry, PanelData } from '../types/reader';
import { pageIndexOfPanel, pagePanelsAt, wholePageAt, wholePageOwnerPanel } from './wholePage';
import { chapterPanelNumber, streamPanelIdAtReadingLine } from './streamPanelView';

const line = (text: string): DialogueEntry => ({ speaker_id: 'S', spaced_kana: text, original_jp: text });

const panel = (id: string, extra: Partial<PanelData> = {}): PanelData => ({
  panel_id: id,
  image_url: `/panels/${id}.webp`,
  page_image_url: `/pages/${id}.webp`,
  is_panel_cut: true,
  dialogues: [line(id)],
  ...extra,
});

const pages = (): PanelData[] => [
  panel('p1', { page_number: 1 }),
  panel('p2', { page_number: 1 }),
  panel('p3', { page_number: 2 }),
  panel('p4', { page_number: 3, page_image_url: undefined }),
];

test('pageIndexOfPanel finds the page that holds a panel', () => {
  assert.equal(pageIndexOfPanel(pages(), 'p1', 'rtl'), 0);
  assert.equal(pageIndexOfPanel(pages(), 'p2', 'ltr'), 0);
  assert.equal(pageIndexOfPanel(pages(), 'p3', 'rtl'), 1);
  assert.equal(pageIndexOfPanel(pages(), 'p4', 'rtl'), 2);
});

test('pageIndexOfPanel stays on the first page for an unknown panel', () => {
  assert.equal(pageIndexOfPanel(pages(), 'missing', 'rtl'), 0);
  assert.equal(pageIndexOfPanel(pages(), undefined, 'rtl'), 0);
  assert.equal(pageIndexOfPanel([], 'p1', 'rtl'), 0);
});

test('wholePageAt builds the page at an index', () => {
  const page = wholePageAt(pages(), 1, 'rtl');
  assert.ok(page);
  assert.equal(page.imageUrl, '/pages/p3.webp');
  assert.deepEqual(page.panels.map((entry) => entry.panel.panel_id), ['p3']);
  assert.equal(page.hotspots.length, 1);
  assert.equal(page.hotspots[0].panelId, 'p3');
});

test('wholePageAt is null for a page without a page image or outside the chapter', () => {
  assert.equal(wholePageAt(pages(), 2, 'rtl'), null);
  assert.equal(wholePageAt(pages(), 9, 'rtl'), null);
  assert.equal(wholePageAt(pages(), -1, 'rtl'), null);
});

test('pagePanelsAt gives a page in reading order and nothing outside the chapter', () => {
  const boxes = [
    panel('left', { page_number: 1, panel_bbox: [0, 0, 480, 490] }),
    panel('right', { page_number: 1, panel_bbox: [0, 510, 480, 1000] }),
    panel('next', { page_number: 2 }),
  ];
  assert.deepEqual(pagePanelsAt(boxes, 0, 'rtl').map((entry) => entry.panel_id), ['right', 'left']);
  assert.deepEqual(pagePanelsAt(boxes, 0, 'ltr').map((entry) => entry.panel_id), ['left', 'right']);
  assert.deepEqual(pagePanelsAt(boxes, 9, 'rtl'), []);
});

test('wholePageOwnerPanel keeps a place to report for a wordless page', () => {
  const boxes = [
    panel('left', { page_number: 1, panel_bbox: [0, 0, 480, 490], dialogues: [] }),
    panel('right', { page_number: 1, panel_bbox: [0, 510, 480, 1000], dialogues: [] }),
  ];
  const whole = wholePageAt(boxes, 0, 'rtl');
  assert.ok(whole);
  assert.equal(whole.hotspots.length, 0, 'a wordless page has no bubbles to choose');
  assert.equal(wholePageOwnerPanel(whole)?.panel_id, 'right', 'its first panel in reading order is reported');
  assert.equal(wholePageOwnerPanel(whole, 'left')?.panel_id, 'left', 'a chosen bubble keeps its own panel');
  assert.equal(wholePageOwnerPanel(null), undefined);
});

test('the scrolling view resolves the visible panel from its rendered ID in an RTL spread', () => {
  // An RTL spread places the later page's articles before the earlier page's articles in the DOM.
  const articles = [
    { panelId: 'p5', bottom: 400 },
    { panelId: 'p3', bottom: 900 },
  ];
  const panels = ['p1', 'p2', 'p3', 'p4', 'p5'].map((panel_id) => ({ panel_id }));
  const visible = streamPanelIdAtReadingLine(articles, 300);
  assert.equal(visible, 'p5', 'the article at the reading line is found by its own ID, not its DOM index');
  assert.equal(chapterPanelNumber(panels, visible), 5, 'the panel number comes from the chapter list');
  assert.equal(chapterPanelNumber(panels, 'p3'), 3);
  assert.equal(streamPanelIdAtReadingLine([], 300), undefined);
  assert.equal(chapterPanelNumber(panels, 'missing'), 0);
});

test('the whole page view follows a bookmark target and keeps wordless pages tracked', () => {
  const whole = fs.readFileSync('src/components/WholePageView.tsx', 'utf8');
  assert.match(whole, /wholePageOwnerPanel\(/, 'a wordless page still reports its panel');
  assert.match(whole, /if \(reportedRef\.current !== initialPanelId\) resetDialogue\(\)/, 'a new bookmark target replaces the open bubble');
  const app = fs.readFileSync('src/App.tsx', 'utf8');
  assert.match(app, /streamPanelIdAtReadingLine\(/, 'the visible article is resolved from its data-panel-id');
  assert.doesNotMatch(app, /chapterData\.panels\[shown\]/, 'DOM position is not used as a chapter panel index');
});

test('the chapter menu offers the whole page layout', () => {
  const source = fs.readFileSync('src/components/ChapterBar.tsx', 'utf8');
  assert.doesNotMatch(source, /['"]reader-mode-whole-page['"]/, 'the toolbar has no duplicate Whole page button');
  assert.match(source, /['"]reader-mode-stream['"]/, 'the scroll layout is still there');
  assert.match(source, /['"]reader-mode-panel-lab['"]/, 'Panel Lab is still there');
  assert.match(source, /['"]reader-mode-switch['"]/, 'the small screen switch is unchanged');
  assert.match(source, /['"]chapter-more-layout['"]/, 'the small screen layout toggle is preserved');
  assert.match(source, /['"]chapter-more-whole-page['"]/, 'Whole page is available in More on any screen');
});

test('the whole page layout falls back to the scrolling panels on a page without an image', () => {
  const app = fs.readFileSync('src/App.tsx', 'utf8');
  assert.match(app, /effectiveViewMode !== 'stream'/, 'scrolling progress follows the fallback panel view');
  assert.match(app, /if \(comicViewMode === 'whole-page'\) \{[\s\S]*?scrollStreamToPanelWhenReady\(panelId\)/, 'the fallback waits for the panels to mount before scrolling');
  assert.match(app, /if \(comicViewMode !== 'whole-page' \|\| wholePageStart\?\.available\) return;/, 'an imageless place switches to the panel view');
});

test('the app and the preferences keep the whole page layout', () => {
  const app = fs.readFileSync('src/App.tsx', 'utf8');
  assert.match(app, /type ReaderViewMode = [^\n]*'whole-page'/, 'the reader knows the whole page layout');
  assert.match(app, /stored === 'whole-page'/, 'the usual layout is read back from storage');
  assert.match(app, /<WholePageView/, 'the whole page view is mounted');
  assert.match(app, /initialPanelId=/, 'the whole page view starts on the page being read');

  const prefs = fs.readFileSync('src/utils/comicPreferences.ts', 'utf8');
  assert.match(prefs, /export type ComicViewMode = [^\n]*'whole-page'/, 'a comic can remember the whole page layout');
  assert.match(prefs, /raw\.viewMode === 'whole-page'/, 'Remember keeps the whole page layout');
});

test('the whole page view shows the page image, its bubbles and the text under it', () => {
  const source = fs.readFileSync('src/components/WholePageView.tsx', 'utf8');
  assert.match(source, /data-testid="whole-page-image"/, 'the uncut page image is shown');
  assert.match(source, /whole-page-bubble-/, 'every bubble is a button on the page');
  assert.match(source, /fitPanel\(image, room, false\)/, 'the page is fitted to the room');
  assert.match(source, /<ComicLine/, 'the text of the chosen bubble is shown with the reader line');
  for (const handler of ['onSpeakText', 'onInspectWord', 'onInspectSentence', 'onRevealTranslation', 'onEditDialogue', 'onToggleBookmark']) {
    assert.match(source, new RegExp(`\\b${handler}\\b`), `${handler} is passed through, not re-implemented`);
  }
  assert.doesNotMatch(source, /speechSynthesis|navigator\.clipboard/, 'the view adds no speech or clipboard logic of its own');
});
