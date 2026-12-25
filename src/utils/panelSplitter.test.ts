import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assignDialoguesToDetectedPanels,
  box2dToPixelRect,
  chapterCanBePanelSplit,
  detectPanelBoxesFromGrayscale,
  mapPageBubbleToPanelBox,
  normalizeBox2d,
  resolveBubbleHotspots,
  sortMangaPanelBoxesRtl,
} from './panelSplitter';
import type { DialogueEntry, NormalizedBox2D } from '../types/reader';

test('normalizeBox2d validates, orders swapped edges, and clamps to 0..1000', () => {
  assert.deepEqual(normalizeBox2d([100, 200, 450, 700]), [100, 200, 450, 700]);
  assert.deepEqual(normalizeBox2d([500, 800, 120, 300]), [120, 300, 500, 800]);
  assert.deepEqual(normalizeBox2d([-50, 10, 1100, 990]), [0, 10, 1000, 990]);
  assert.equal(normalizeBox2d([10, 10, 15, 50]), null); // too thin
  assert.equal(normalizeBox2d('bad'), null);
});

test('mapPageBubbleToPanelBox converts page-relative bubble coordinates into panel-relative 0..1000 space', () => {
  // Panel covers right half of top band: y=0..500, x=500..1000
  const panelBox: NormalizedBox2D = [0, 500, 500, 1000];
  // Bubble sits inside top-right corner of that panel: y=50..200, x=750..950
  const bubblePage: NormalizedBox2D = [50, 750, 200, 950];
  const rel = mapPageBubbleToPanelBox(bubblePage, panelBox);
  assert.deepEqual(rel, [100, 500, 400, 900]);

  // Bubble completely outside panel returns null
  const outside: NormalizedBox2D = [600, 50, 800, 300];
  assert.equal(mapPageBubbleToPanelBox(outside, panelBox), null);
});

test('sortMangaPanelBoxesRtl orders irregular manga layouts top-to-bottom and right-to-left', () => {
  const panels: Array<{ id: string; box: NormalizedBox2D }> = [
    { id: 'bottom_left', box: [520, 20, 980, 480] },
    { id: 'top_left', box: [20, 20, 480, 480] },
    { id: 'bottom_right', box: [520, 520, 980, 980] },
    { id: 'top_right', box: [20, 520, 480, 980] },
  ];
  const sorted = sortMangaPanelBoxesRtl(panels);
  assert.deepEqual(
    sorted.map((p) => p.id),
    ['top_right', 'top_left', 'bottom_right', 'bottom_left']
  );
});

test('detectPanelBoxesFromGrayscale splits a 2x2 white-gutter manga page into 4 panels in RTL order', () => {
  const width = 200;
  const height = 300;
  // Start with white canvas (255)
  const pixels = new Uint8Array(width * height).fill(255);

  const fillDarkRect = (x0: number, y0: number, x1: number, y1: number) => {
    for (let y = y0; y < y1; y += 1) {
      for (let x = x0; x < x1; x += 1) {
        pixels[y * width + x] = 40;
      }
    }
  };

  // Draw 4 panels separated by 12px white gutters
  fillDarkRect(10, 10, 94, 144);   // top-left
  fillDarkRect(106, 10, 190, 144); // top-right
  fillDarkRect(10, 156, 94, 290);  // bottom-left
  fillDarkRect(106, 156, 190, 290); // bottom-right

  const boxes = detectPanelBoxesFromGrayscale(pixels, width, height);
  assert.equal(boxes.length, 4);
  // 1st panel must be top-right (xmin > 500, ymin < 100)
  assert.ok(boxes[0][1] >= 500 && boxes[0][0] <= 100);
  // 2nd panel must be top-left (xmax <= 500, ymin < 100)
  assert.ok(boxes[1][3] <= 500 && boxes[1][0] <= 100);
  // 3rd panel must be bottom-right (xmin >= 500, ymin >= 500)
  assert.ok(boxes[2][1] >= 500 && boxes[2][0] >= 500);
  // 4th panel must be bottom-left (xmax <= 500, ymin >= 500)
  assert.ok(boxes[3][3] <= 500 && boxes[3][0] >= 500);
});

test('detectPanelBoxesFromGrayscale keeps full-bleed single-panel splash pages uncut', () => {
  const width = 120;
  const height = 160;
  const pixels = new Uint8Array(width * height).fill(80);
  const boxes = detectPanelBoxesFromGrayscale(pixels, width, height);
  assert.deepEqual(boxes, [[0, 0, 1000, 1000]]);
});

test('box2dToPixelRect clamps integer coordinates cleanly within image bounds', () => {
  const rect = box2dToPixelRect([100, 250, 600, 750], 1000, 1400, 4);
  assert.deepEqual(rect, { left: 246, top: 136, width: 508, height: 708 });

  const clamped = box2dToPixelRect([0, 0, 1000, 1000], 800, 1200, 10);
  assert.deepEqual(clamped, { left: 0, top: 0, width: 800, height: 1200 });
});

test('assignDialoguesToDetectedPanels maps dialogues by bbox overlap or distributes cleanly in reading order', () => {
  const panelBoxes: NormalizedBox2D[] = [
    [0, 500, 500, 1000],
    [500, 0, 1000, 1000],
  ];
  const withBoxes: DialogueEntry[] = [
    { speaker_id: 'S1', spaced_kana: 'あ', original_jp: 'あ', bbox: [50, 600, 200, 800] },
    { speaker_id: 'S2', spaced_kana: 'い', original_jp: 'い', bbox: [600, 200, 800, 400] },
  ];
  const assigned = assignDialoguesToDetectedPanels(withBoxes, panelBoxes);
  assert.equal(assigned[0].length, 1);
  assert.equal(assigned[0][0].spaced_kana, 'あ');
  assert.deepEqual(assigned[0][0].bbox, [100, 200, 400, 600]);
  assert.equal(assigned[1].length, 1);
  assert.equal(assigned[1][0].spaced_kana, 'い');

  const withoutBoxes: DialogueEntry[] = [
    { speaker_id: 'S1', spaced_kana: 'あ', original_jp: 'あ' },
    { speaker_id: 'S2', spaced_kana: 'い', original_jp: 'い' },
  ];
  const fallbackAssigned = assignDialoguesToDetectedPanels(withoutBoxes, panelBoxes);
  assert.equal(fallbackAssigned[0].length, 1);
  assert.equal(fallbackAssigned[1].length, 1);
});

test('resolveBubbleHotspots converts exact boxes and creates fallback touch anchors for unboxed lines', () => {
  const spots = resolveBubbleHotspots([
    { speaker_id: 'S1', spaced_kana: 'てすと', original_jp: 'テスト', bbox: [100, 700, 300, 900] },
    { speaker_id: 'S2', spaced_kana: 'つぎ', original_jp: '次' },
  ]);
  assert.equal(spots.length, 2);
  assert.equal(spots[0].hasExactBox, true);
  assert.equal(spots[0].topPct, 10);
  assert.equal(spots[0].leftPct, 70);
  assert.equal(spots[0].widthPct, 20);
  assert.equal(spots[0].heightPct, 20);

  assert.equal(spots[1].hasExactBox, false);
  assert.ok(spots[1].widthPct >= 10 && spots[1].heightPct >= 10);
});

test('chapterCanBePanelSplit detects uncut pages vs already panel-cut chapters', () => {
  assert.equal(
    chapterCanBePanelSplit([
      {
        panel_id: 'ch1_page_001',
        page_number: 1,
        panel_index: 1,
        image_url: '/p1.webp',
        dialogues: [{ speaker_id: 'S1', spaced_kana: 'あ', original_jp: 'あ' }],
      },
    ]),
    true
  );

  assert.equal(
    chapterCanBePanelSplit([
      {
        panel_id: 'ch1_p01',
        page_number: 1,
        panel_index: 1,
        image_url: '/p1.webp',
        is_panel_cut: true,
        dialogues: [
          { speaker_id: 'S1', spaced_kana: 'あ', original_jp: 'あ', bbox: [100, 100, 300, 300] },
        ],
      },
    ]),
    false
  );
});
