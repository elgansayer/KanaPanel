import assert from 'node:assert/strict';
import test from 'node:test';
import type { PanelData } from '../types/reader';
import { pageSpreads, type PageSize } from './pageSpreads';

let nextId = 0;
const panel = (page: number | undefined, extra: Partial<PanelData> = {}): PanelData => ({
  panel_id: `p-${page ?? 'none'}-${(nextId += 1)}`,
  ...(page !== undefined ? { page_number: page } : {}),
  image_url: '/p.webp',
  dialogues: [],
  ...extra,
});

/** Portrait unless the panel says it is wide. Unknown sizes return undefined. */
const sizeOf = (p: PanelData): PageSize | undefined =>
  p.img_width !== undefined && p.img_height !== undefined ? { width: p.img_width, height: p.img_height } : undefined;

const portrait = (page: number) => panel(page, { img_width: 600, img_height: 900 });
const wide = (page: number) => panel(page, { img_width: 1600, img_height: 1000 });

const pageNumbers = (rows: ReturnType<typeof pageSpreads>) =>
  rows.map((row) => row.map((page) => page.panel.page_number));

test('LTR pairs consecutive pages after the cover, earlier page first', () => {
  const rows = pageSpreads([portrait(1), portrait(2), portrait(3), portrait(4), portrait(5)], 'ltr', sizeOf);
  assert.deepEqual(pageNumbers(rows), [[1], [2, 3], [4, 5]]);
});

test('RTL puts the earlier page on the right (second entry)', () => {
  const rows = pageSpreads([portrait(1), portrait(2), portrait(3), portrait(4), portrait(5)], 'rtl', sizeOf);
  assert.deepEqual(pageNumbers(rows), [[1], [3, 2], [5, 4]]);
  assert.equal(rows[1][0].panel.page_number, 3, 'later page is on the left');
  assert.equal(rows[1][1].panel.page_number, 2, 'earlier page is on the right');
});

test('a wide page stays alone', () => {
  const rows = pageSpreads([portrait(1), wide(2), portrait(3), portrait(4)], 'ltr', sizeOf);
  assert.deepEqual(pageNumbers(rows), [[1], [2], [3, 4]]);
});

test('the cover (first page) stays alone even when portrait', () => {
  const rows = pageSpreads([portrait(1), portrait(2), portrait(3)], 'ltr', sizeOf);
  assert.deepEqual(pageNumbers(rows), [[1], [2, 3]]);
});

test('an odd number of remaining pages leaves the last page alone', () => {
  const rows = pageSpreads([portrait(1), portrait(2), portrait(3), portrait(4)], 'ltr', sizeOf);
  assert.deepEqual(pageNumbers(rows), [[1], [2, 3], [4]]);
  assert.equal(rows[2].length, 1);
});

test('a page of unknown size is treated as portrait', () => {
  const rows = pageSpreads([panel(1), panel(2), panel(3), panel(4)], 'ltr', sizeOf);
  assert.deepEqual(pageNumbers(rows), [[1], [2, 3], [4]]);
  // Zero and NaN sizes are unknown too
  const broken = panel(3, { img_width: 0, img_height: Number.NaN });
  const rowsBroken = pageSpreads([portrait(1), portrait(2), broken], 'ltr', sizeOf);
  assert.deepEqual(pageNumbers(rowsBroken), [[1], [2, 3]]);
});

test('a panel without page_number is its own page', () => {
  const rows = pageSpreads([portrait(1), panel(undefined), panel(undefined), portrait(2)], 'ltr', sizeOf);
  assert.deepEqual(pageNumbers(rows), [[1], [undefined, undefined], [2]]);
  assert.deepEqual(rows[1].map((page) => page.panels.length), [1, 1], 'each unnumbered panel is its own page');
  assert.deepEqual(rows[1].map((page) => page.panelNumber), [2, 3]);
  assert.equal(rows.length, 3, 'the unnumbered pages still pair as pages');
});

test('consecutive panels on one page stay together in reading order and keep their numbers', () => {
  const first = panel(2, { panel_id: 'a', img_width: 600, img_height: 900 });
  const second = panel(2, { panel_id: 'b', img_width: 600, img_height: 900 });
  const rows = pageSpreads([portrait(1), first, second, portrait(3)], 'rtl', sizeOf);
  assert.deepEqual(pageNumbers(rows), [[1], [3, 2]]);
  const page2 = rows[1][1];
  assert.deepEqual(page2.panels.map((entry) => entry.panel.panel_id), ['a', 'b']);
  assert.deepEqual(page2.panels.map((entry) => entry.panelNumber), [2, 3]);
  assert.equal(page2.panel.panel_id, 'a');
  assert.equal(page2.panelNumber, 2);
  assert.equal(rows[0][0].panelNumber, 1);
  assert.equal(rows[1][0].panelNumber, 4);
});
