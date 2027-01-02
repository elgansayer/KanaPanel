export type PanelLabLayoutMode = 'portrait' | 'landscape';

export interface TapPoint {
  time: number;
  x: number;
  y: number;
}

export function resolvePanelLabLayout(viewport: { width: number; height: number }): PanelLabLayoutMode {
  if (viewport.width > viewport.height && viewport.width >= 600) {
    return 'landscape';
  }
  return 'portrait';
}

export function landscapeStudyPaneWidth(viewportWidth: number): number {
  return Math.round(Math.min(480, Math.max(260, viewportWidth * 0.38)));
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
