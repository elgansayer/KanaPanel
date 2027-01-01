import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { inflateSync } from 'node:zlib';
import {
  assignDialoguesToDetectedPanels,
  box2dToPixelRect,
  detectPanelBoxesFromGrayscale,
  findPanelIndex,
  findWholePageIndexes,
  mapPageBubbleToPanelBox,
  normalizeBox2d,
  orderPanels,
  pendingPanelWork,
  resolveBubbleHotspots,
  sortMangaPanelBoxesRtl,
  sortPanelBoxes,
} from './panelSplitter';
import type { ChapterData, DialogueEntry, NormalizedBox2D, PanelData } from '../types/reader';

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

const bubble = (bbox: NormalizedBox2D, extra?: Partial<DialogueEntry>): DialogueEntry => ({
  speaker_id: 'S',
  original_jp: 'Text',
  spaced_kana: 'Text',
  bbox,
  ...extra,
});

test('bubble highlights cover both ends of a clipped vertical text block', () => {
  // Box and visible ink measurements from the reported image.
  const image = { width: 680, height: 974 };
  const bbox: NormalizedBox2D = [267, 341, 888, 617];
  const [spot] = resolveBubbleHotspots([bubble(bbox)], image);
  assert.ok(spot.topPct * image.height / 100 < 208);
  assert.ok((spot.topPct + spot.heightPct) * image.height / 100 > 917);
  assert.ok(spot.leftPct * image.width / 100 < 230);
  assert.deepEqual(spot.dialogue.bbox, bbox);
});

test('box padding follows the physical proportions of horizontal and narrow vertical text', () => {
  const image = { width: 1200, height: 400 };
  const [horizontal] = resolveBubbleHotspots([bubble([100, 100, 300, 400], { lang: 'ar' })], image);
  const [vertical] = resolveBubbleHotspots([bubble([100, 100, 900, 120])], image);
  const horizontalExtraX = (horizontal.widthPct - 30) * image.width;
  const horizontalExtraY = (horizontal.heightPct - 20) * image.height;
  assert.ok(horizontalExtraX > horizontalExtraY);
  assert.ok(vertical.widthPct < 3);
  assert.ok((vertical.heightPct - 80) * image.height > (vertical.widthPct - 2) * image.width);
});

test('padding keeps neighboring highlights apart and within the image', () => {
  const image = { width: 1000, height: 1000 };
  const [left, right, above] = resolveBubbleHotspots([
    bubble([210, 0, 1000, 260]),
    bubble([200, 270, 1000, 530]),
    bubble([0, 0, 205, 260]),
  ], image);
  assert.ok(left.leftPct + left.widthPct <= right.leftPct);
  assert.ok(above.topPct + above.heightPct <= left.topPct);
  assert.equal(left.leftPct, 0);
  assert.equal(left.topPct + left.heightPct, 100);
  assert.equal(above.topPct, 0);
});

test('reader-drawn boxes keep their precise edges regardless of the touch target', () => {
  const [small, wide] = resolveBubbleHotspots([
    bubble([0, 980, 10, 1000], { reader_edited: true }),
    bubble([975, 0, 1000, 1000], { reader_added: true }),
  ], { width: 240, height: 240 });
  assert.deepEqual([small.topPct, small.leftPct, small.widthPct, small.heightPct], [0, 98, 2, 1]);
  assert.deepEqual([wide.topPct, wide.leftPct, wide.widthPct, wide.heightPct], [97.5, 0, 100, 2.5]);
});

test('detectPanelBoxesFromGrayscale cuts along a slanted frame line that has no gutter', () => {
  const width = 240;
  const height = 320;
  const pixels = new Uint8Array(width * height);
  for (let y = 0; y < height; y += 1) {
    const line = 110 + Math.round((y / height) * 16);
    for (let x = 0; x < width; x += 1) pixels[y * width + x] = x < line ? 60 : 180;
  }
  const boxes = detectPanelBoxesFromGrayscale(pixels, width, height);
  assert.equal(boxes.length, 2);
  assert.ok(boxes[0][1] > 400 && boxes[0][3] === 1000, 'right panel is read first');
  assert.ok(boxes[1][1] === 0 && boxes[1][3] < 600);
});

test('detectPanelBoxesFromGrayscale does not cut empty background inside a panel', () => {
  const width = 240;
  const height = 320;
  const pixels = new Uint8Array(width * height).fill(255);
  const disc = (cx: number, cy: number, radius: number) => {
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) if ((x - cx) ** 2 + (y - cy) ** 2 < radius ** 2) pixels[y * width + x] = 40;
    }
  };
  disc(120, 80, 60);
  disc(120, 240, 60);
  assert.deepEqual(detectPanelBoxesFromGrayscale(pixels, width, height), [[0, 0, 1000, 1000]]);
});

test('assignDialoguesToDetectedPanels puts a gutter bubble in the nearest panel and unplaced lines after their neighbour', () => {
  const boxes: NormalizedBox2D[] = [
    [0, 0, 450, 1000],
    [550, 0, 1000, 1000],
  ];
  const line = (text: string, bbox?: NormalizedBox2D): DialogueEntry => ({
    speaker_id: 'S', spaced_kana: text, original_jp: text, bbox,
  });
  const out = assignDialoguesToDetectedPanels([line('a', [500, 100, 540, 200]), line('b')], boxes);
  assert.deepEqual(out.map((panel) => panel.map((d) => d.spaced_kana)), [[], ['a', 'b']]);
});

test('whole pages are cut, pieces of a page are left alone, and missing text is offered only with AI', () => {
  const panel = (page_number: number, extra: Partial<PanelData> = {}): PanelData => ({
    panel_id: `p${page_number}`, page_number, image_url: '/p.webp', dialogues: [], ...extra,
  });
  const mixed = [panel(1), panel(2, { is_panel_cut: true }), panel(3), panel(3)];
  assert.deepEqual([...findWholePageIndexes(mixed)], [0]);
  assert.equal(pendingPanelWork(mixed, false), 'cut');

  const cut = [panel(1, { is_panel_cut: true, uncut_image_url: '/page.webp' })];
  assert.equal(pendingPanelWork(cut, true), 'read-text');
  assert.equal(pendingPanelWork(cut, false), null);
  assert.equal(pendingPanelWork([panel(1, { is_panel_cut: true })], true), null);
});

test('findPanelIndex keeps the place when pages are cut again', () => {
  const panels = ['c_page_001_p01', 'c_page_002_p01', 'c_page_002_p02'].map((panel_id) => ({ panel_id }));
  assert.equal(findPanelIndex(panels, 'c_page_002_p02'), 2);
  assert.equal(findPanelIndex(panels, 'c_page_002'), 1);
  assert.equal(findPanelIndex(panels, 'c_page_002_p09'), 1);
  assert.equal(findPanelIndex(panels, 'c_page_00'), -1);
  assert.equal(findPanelIndex(panels, undefined), -1);
});

test('the example PDF is cut into its six panels, right to left', () => {
  const pdf = fs.readFileSync('examples/rainy-day-cat.pdf');
  const pictures = [...pdf.toString('latin1').matchAll(/\/Width (\d+) \/Height (\d+) .*?\/Length (\d+) >>\nstream\n/g)];
  const pages = pictures.map((match) => {
    const [width, height, length] = match.slice(1).map(Number);
    const start = match.index + match[0].length;
    return detectPanelBoxesFromGrayscale(inflateSync(pdf.subarray(start, start + length)), width, height);
  });
  const places = pages.map((boxes) =>
    boxes.map(([top, left, , right]) => `${top < 200 ? 'top' : 'bottom'} ${right - left > 700 ? 'wide' : left > 400 ? 'right' : 'left'}`)
  );
  assert.deepEqual(places, [
    ['top wide', 'bottom right', 'bottom left'],
    ['top right', 'top left', 'bottom wide'],
  ]);
});

test('panels are read from the side where the language starts, and can be put in the other order later', () => {
  const [left, right, below]: NormalizedBox2D[] = [[0, 0, 480, 490], [0, 510, 480, 1000], [500, 0, 1000, 1000]];
  assert.deepEqual(sortPanelBoxes([below, left, right], 'rtl'), [right, left, below]);
  assert.deepEqual(sortPanelBoxes([below, left, right], 'ltr'), [left, right, below]);

  const panel = (id: string, page_number: number, panel_index: number, panel_bbox?: NormalizedBox2D) =>
    ({ panel_id: id, page_number, panel_index, panel_bbox, image_url: '', alt: '', dialogues: [] }) as PanelData;
  const manga = { panels: [panel('right', 1, 1, right), panel('left', 1, 2, left), panel('below', 1, 3, below), panel('whole', 2, 1)] } as ChapterData;
  const comic = orderPanels(manga, 'ltr');
  assert.deepEqual(comic.panels.map((p) => [p.panel_id, p.panel_index]), [['left', 1], ['right', 2], ['below', 3], ['whole', 1]]);
  assert.equal(comic.panel_order, 'ltr');
  assert.deepEqual(orderPanels(comic, 'rtl').panels.map((p) => p.panel_id), manga.panels.map((p) => p.panel_id));
});
