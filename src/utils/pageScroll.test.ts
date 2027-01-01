import assert from 'node:assert/strict';
import test from 'node:test';
import { pagePanStep } from './pageScroll';

const slide = (scrollLeft: number, direction: 'ltr' | 'rtl' = 'ltr', clientWidth = 500, scrollWidth = 1000) => ({
  scrollLeft,
  clientWidth,
  scrollWidth,
  direction,
});

test('a page that fits is left to the browser scrolling', () => {
  assert.equal(pagePanStep(slide(0, 'ltr', 500, 500), true), null);
  assert.equal(pagePanStep(slide(0, 'ltr', 500, 500), false), null);
  assert.equal(pagePanStep(slide(0, 'ltr', 0, 900), true), null);
});

test('Page Down pans across a zoomed wide page, then lets the next page come', () => {
  assert.equal(pagePanStep(slide(0), true), 450);
  assert.equal(pagePanStep(slide(450), true), 50);
  assert.equal(pagePanStep(slide(500), true), null);
});

test('Page Up pans back across the page, and stops at its start', () => {
  assert.equal(pagePanStep(slide(500), false), -450);
  assert.equal(pagePanStep(slide(50), false), -50);
  assert.equal(pagePanStep(slide(0), false), null);
});

test('a right-to-left page pans toward negative scrollLeft and back to zero', () => {
  assert.equal(pagePanStep(slide(0, 'rtl'), true), -450);
  assert.equal(pagePanStep(slide(-450, 'rtl'), true), -50);
  assert.equal(pagePanStep(slide(-500, 'rtl'), true), null);
  assert.equal(pagePanStep(slide(-500, 'rtl'), false), 450);
  assert.equal(pagePanStep(slide(-50, 'rtl'), false), 50);
  assert.equal(pagePanStep(slide(0, 'rtl'), false), null);
});
