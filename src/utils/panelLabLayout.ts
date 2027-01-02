export type PanelLabLayoutMode = 'portrait' | 'landscape-compact' | 'landscape-wide';

export interface TapPoint {
  time: number;
  x: number;
  y: number;
}

export function resolvePanelLabLayout(viewport: { width: number; height: number }): PanelLabLayoutMode {
  if (viewport.width >= 768 && viewport.width > viewport.height && viewport.height >= 560) {
    return 'landscape-wide';
  }
  if (viewport.width > viewport.height && viewport.width >= 560 && viewport.height < 560) {
    return 'landscape-compact';
  }
  return 'portrait';
}

export function landscapeStudyPaneWidth(
  viewportWidth: number,
  mode: 'landscape-compact' | 'landscape-wide'
): number {
  if (mode === 'landscape-compact') {
    return Math.round(Math.min(360, Math.max(240, viewportWidth * 0.42)));
  }
  return Math.round(Math.min(480, Math.max(320, viewportWidth * 0.4)));
}

export function isDoubleTapHit(
  prev: TapPoint | null,
  next: TapPoint,
  maxMs = 300,
  maxDistPx = 32
): boolean {
  if (!prev) return false;
  const dt = next.time - prev.time;
  if (dt < 0 || dt >= maxMs) return false;
  return Math.hypot(next.x - prev.x, next.y - prev.y) <= maxDistPx;
}

export function isVerticalSheetDismiss(dx: number, dy: number, thresholdPx = 52): boolean {
  return dy >= thresholdPx && dy > Math.abs(dx) * 1.5;
}

export function bubbleBadgePlacement(spot: {
  topPct: number;
  leftPct: number;
  widthPct: number;
}): { insetTop: boolean; insetRight: boolean } {
  return {
    insetTop: spot.topPct < 7,
    insetRight: spot.leftPct + spot.widthPct > 93,
  };
}

export function bubbleBorderPx(zoomScale: number): number {
  return Math.max(1.5, 3 / Math.max(1, zoomScale));
}
