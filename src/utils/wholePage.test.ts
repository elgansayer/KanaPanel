import test from 'node:test';
import assert from 'node:assert/strict';
import type { DialogueEntry, NormalizedBox2D, PanelData } from '../types/reader';
import { buildWholePage, groupPanelsIntoPages } from './wholePage';

const line = (text: string, extra: Partial<DialogueEntry> = {}): DialogueEntry => ({
  speaker_id: 'S',
  spaced_kana: text,
  original_jp: text,
  ...extra,
});

const panel = (id: string, extra: Partial<PanelData> = {}): PanelData => ({
  panel_id: id,
  image_url: `/panels/${id}.webp`,
  is_panel_cut: true,
  page_image_url: '/pages/page_001.webp',
  dialogues: [],
  ...extra,
});

test('buildWholePage prefers page_bbox for an exact hotspot box', () => {
  const p = panel('p1', {
    panel_bbox: [0, 0, 500, 500],
    dialogues: [line('exact', { page_bbox: [100, 700, 300, 900], bbox: [10, 10, 100, 100] })],
  });
  const page = buildWholePage([p], 'rtl');
  assert.ok(page);
  assert.equal(page.imageUrl, '/pages/page_001.webp');
  assert.equal(page.hotspots.length, 1);
  const spot = page.hotspots[0];
  assert.equal(spot.hasExactBox, true);
  assert.equal(spot.topPct, 10);
  assert.equal(spot.leftPct, 70);
  assert.equal(spot.widthPct, 20);
  assert.equal(spot.heightPct, 20);
  assert.equal(spot.panelId, 'p1');
  assert.equal(spot.readingIndex, 0);
});

test('buildWholePage derives a page box from bbox and panel_bbox in page space', () => {
  // Panel is the top-left quarter of the page, so panel-relative 100..300 lands at page 50..150.
  const p = panel('p1', {
    panel_bbox: [0, 0, 500, 500],
    dialogues: [line('derived', { bbox: [100, 100, 300, 300] })],
  });
  const page = buildWholePage([p], 'rtl');
  assert.ok(page);
  const spot = page.hotspots[0];
  assert.equal(spot.hasExactBox, true);
  assert.equal(spot.topPct, 5);
  assert.equal(spot.leftPct, 5);
  assert.equal(spot.widthPct, 10);
  assert.equal(spot.heightPct, 10);
});

test('buildWholePage keeps a dialogue with no box and marks it without an exact box', () => {
  const p = panel('p1', { dialogues: [line('no box')] });
  const page = buildWholePage([p], 'rtl');
  assert.ok(page);
  assert.equal(page.hotspots.length, 1);
  assert.equal(page.hotspots[0].hasExactBox, false);
  assert.equal(page.hotspots[0].dialogue.spaced_kana, 'no box');
});

test('buildWholePage orders panels and hotspots for rtl and ltr', () => {
  const left: NormalizedBox2D = [0, 0, 480, 490];
  const right: NormalizedBox2D = [0, 510, 480, 1000];
  const make = () => [
    panel('left', { panel_bbox: left, dialogues: [line('L1'), line('L2')] }),
    panel('right', { panel_bbox: right, dialogues: [line('R1')] }),
  ];

  const rtl = buildWholePage(make(), 'rtl');
  assert.ok(rtl);
  assert.deepEqual(
    rtl.panels.map((entry) => [entry.panel.panel_id, entry.readingIndex]),
    [['right', 0], ['left', 1]]
  );
  assert.deepEqual(
    rtl.hotspots.map((spot) => [spot.panelId, spot.dialogue.spaced_kana, spot.readingIndex]),
    [['right', 'R1', 0], ['left', 'L1', 1], ['left', 'L2', 2]]
  );

  const ltr = buildWholePage(make(), 'ltr');
  assert.ok(ltr);
  assert.deepEqual(
    ltr.panels.map((entry) => [entry.panel.panel_id, entry.readingIndex]),
    [['left', 0], ['right', 1]]
  );
  assert.deepEqual(
    ltr.hotspots.map((spot) => [spot.panelId, spot.dialogue.spaced_kana, spot.readingIndex]),
    [['left', 'L1', 0], ['left', 'L2', 1], ['right', 'R1', 2]]
  );
});

test('buildWholePage returns null when no panel of the page has a page image', () => {
  const noUrl = panel('p1', { page_image_url: undefined, dialogues: [line('a')] });
  const emptyUrl = panel('p2', { page_image_url: '' });
  assert.equal(buildWholePage([noUrl], 'rtl'), null);
  assert.equal(buildWholePage([noUrl, emptyUrl], 'ltr'), null);
});

test('buildWholePage uses the converter’s original page across all of its crops', () => {
  const left = panel('left', { page_image_url: undefined, panel_bbox: [100, 100, 900, 450] });
  const right = panel('right', {
    page_image_url: undefined,
    source_page_url: '/converted/original.webp',
    panel_bbox: [100, 550, 900, 900],
  });
  assert.equal(buildWholePage([left, right], 'ltr')?.imageUrl, '/converted/original.webp');
  assert.equal(buildWholePage([left, { ...right, source_page_url: undefined, uncut_image_url: '/ocr/pending.webp' }], 'rtl')?.imageUrl,
    '/ocr/pending.webp');
});

test('buildWholePage shows a whole image from a single-page import and uses its bubble coordinates', () => {
  const source = panel('page', {
    image_url: '/device/pages/page.png', page_image_url: undefined, is_panel_cut: undefined, panel_index: 1,
    dialogues: [line('on the original', { bbox: [100, 200, 300, 400] })],
  });
  const page = buildWholePage([source], 'ltr');
  assert.equal(page?.imageUrl, source.image_url);
  assert.equal(buildWholePage([{ ...source, panel_index: 0 }], 'ltr')?.imageUrl, source.image_url);
  assert.equal(page?.hotspots[0].hasExactBox, true);
  assert.equal(page?.hotspots[0].leftPct, 20);
  assert.equal(buildWholePage([{ ...source, panel_bbox: [100, 100, 900, 900] }], 'ltr'), null);
  assert.equal(buildWholePage([{ ...source, panel_index: 2 }], 'ltr'), null);
  assert.equal(buildWholePage([source, { ...source, panel_id: 'other' }], 'ltr'), null);
});

test('groupPanelsIntoPages groups by page_number and gives unnumbered panels their own page', () => {
  const p1 = panel('p1', { page_number: 1 });
  const p2 = panel('p2', { page_number: 1 });
  const p3 = panel('p3', { page_number: 2 });
  const p4 = panel('p4');
  const p5 = panel('p5');
  const groups = groupPanelsIntoPages([p1, p2, p3, p4, p5]);
  assert.deepEqual(
    groups.map((group) => group.map((entry) => entry.panel_id)),
    [['p1', 'p2'], ['p3'], ['p4'], ['p5']]
  );
});
