import assert from 'node:assert/strict';
import test from 'node:test';
import {
  bubbleBadgePlacement,
  bubbleBorderPx,
  isDoubleTapHit,
  isVerticalSheetDismiss,
  landscapeStudyPaneWidth,
  resolvePanelLabLayout,
} from './panelLabLayout';

test('resolvePanelLabLayout classifies desktop, tablets, landscape phones, and portrait viewports', () => {
  assert.equal(resolvePanelLabLayout({ width: 1280, height: 800 }), 'landscape-wide');
  assert.equal(resolvePanelLabLayout({ width: 1024, height: 768 }), 'landscape-wide');
  assert.equal(resolvePanelLabLayout({ width: 768, height: 1024 }), 'portrait');
  assert.equal(resolvePanelLabLayout({ width: 844, height: 390 }), 'landscape-compact');
  assert.equal(resolvePanelLabLayout({ width: 667, height: 375 }), 'landscape-compact');
  assert.equal(resolvePanelLabLayout({ width: 520, height: 375 }), 'portrait');
  assert.equal(resolvePanelLabLayout({ width: 390, height: 844 }), 'portrait');
  assert.equal(resolvePanelLabLayout({ width: 320, height: 640 }), 'portrait');
});

test('landscapeStudyPaneWidth clamps compact and wide landscape widths', () => {
  assert.equal(landscapeStudyPaneWidth(667, 'landscape-compact'), 280);
  assert.equal(landscapeStudyPaneWidth(560, 'landscape-compact'), 240);
  assert.equal(landscapeStudyPaneWidth(900, 'landscape-compact'), 360);
  assert.equal(landscapeStudyPaneWidth(844, 'landscape-compact'), 354);
  assert.equal(landscapeStudyPaneWidth(1280, 'landscape-wide'), 480);
  assert.equal(landscapeStudyPaneWidth(1000, 'landscape-wide'), 400);
  assert.equal(landscapeStudyPaneWidth(768, 'landscape-wide'), 320);
});

test('isDoubleTapHit enforces both time window and distance radius', () => {
  const first = { time: 1000, x: 100, y: 200 };
  assert.equal(isDoubleTapHit(null, first), false);
  assert.equal(isDoubleTapHit(first, { time: 1200, x: 110, y: 205 }), true);
  assert.equal(isDoubleTapHit(first, { time: 1299, x: 132, y: 200 }), true);
  assert.equal(isDoubleTapHit(first, { time: 1300, x: 100, y: 200 }), false);
  assert.equal(isDoubleTapHit(first, { time: 1150, x: 133, y: 200 }), false);
  assert.equal(isDoubleTapHit(first, { time: 900, x: 100, y: 200 }), false);
});

test('isVerticalSheetDismiss requires downward dominant swipe past threshold', () => {
  assert.equal(isVerticalSheetDismiss(0, 52), true);
  assert.equal(isVerticalSheetDismiss(0, 51), false);
  assert.equal(isVerticalSheetDismiss(30, 52), true);
  assert.equal(isVerticalSheetDismiss(40, 52), false);
  assert.equal(isVerticalSheetDismiss(-45, 60), false);
  assert.equal(isVerticalSheetDismiss(0, -80), false);
});

test('bubbleBadgePlacement insets badges touching top or right panel edges', () => {
  assert.deepEqual(bubbleBadgePlacement({ topPct: 2, leftPct: 20, widthPct: 30 }), {
    insetTop: true,
    insetRight: false,
  });
  assert.deepEqual(bubbleBadgePlacement({ topPct: 15, leftPct: 70, widthPct: 28 }), {
    insetTop: false,
    insetRight: true,
  });
  assert.deepEqual(bubbleBadgePlacement({ topPct: 6.9, leftPct: 75, widthPct: 18.1 }), {
    insetTop: true,
    insetRight: true,
  });
  assert.deepEqual(bubbleBadgePlacement({ topPct: 20, leftPct: 20, widthPct: 30 }), {
    insetTop: false,
    insetRight: false,
  });
});

test('bubbleBorderPx clamps minimum border thickness during zoom', () => {
  assert.equal(bubbleBorderPx(0.5), 3);
  assert.equal(bubbleBorderPx(1), 3);
  assert.equal(bubbleBorderPx(1.5), 2);
  assert.equal(bubbleBorderPx(2), 1.5);
  assert.equal(bubbleBorderPx(5), 1.5);
});
