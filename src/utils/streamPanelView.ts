export interface StreamPanelPosition {
  /** The rendered panel's `data-panel-id`. */
  panelId: string | null | undefined;
  /** Bottom edge of the article in the viewport. */
  bottom: number;
}

/**
 * The panel ID of the first rendered panel article whose bottom passes the reading line.
 * Reads the rendered article's own ID, because RTL spreads place articles in an order that
 * differs from the chapter's panel list.
 */
export function streamPanelIdAtReadingLine(
  positions: StreamPanelPosition[],
  readingLine: number
): string | undefined {
  for (const position of positions) {
    if (position.bottom > readingLine) return position.panelId || undefined;
  }
  return undefined;
}

/** 1-based place of a panel in the chapter list, or 0 when the panel is not in the chapter. */
export function chapterPanelNumber(panels: Array<{ panel_id: string }>, panelId: string | undefined): number {
  if (!panelId) return 0;
  const index = panels.findIndex((panel) => panel.panel_id === panelId);
  return index < 0 ? 0 : index + 1;
}
