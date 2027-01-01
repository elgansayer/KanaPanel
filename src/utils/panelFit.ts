export interface Size {
  width: number;
  height: number;
}

/** Small crops may grow, but beyond this they only get blurry. */
const MAX_ENLARGE = 3;
const MAX_BUBBLE_ZOOM = 5;
/** With two fingers, times the size of the whole panel. */
export const MAX_PINCH_ZOOM = 8;
/** Share of the room an enlarged bubble may take, so its edge stays in view. */
const BUBBLE_ROOM = 0.85;

/**
 * Size of a panel on screen. Normally the whole panel is as large as the room allows. With `fill`
 * it covers the room in both directions and the reader slides across the rest.
 */
export function fitPanel(image: Size, room: Size, fill: boolean): Size {
  if (image.width <= 0 || image.height <= 0 || room.width <= 0 || room.height <= 0) return { width: 0, height: 0 };
  const across = room.width / image.width;
  const down = room.height / image.height;
  const whole = Math.min(across, down, MAX_ENLARGE);
  const scale = fill ? Math.min(Math.max(across, down), whole * MAX_ENLARGE) : whole;
  return { width: Math.round(image.width * scale), height: Math.round(image.height * scale) };
}

/** The zoom that shows a whole page in the room, or keeps it as wide as the column. Never clamped: a tall page needs less than 1. */
export function pageFitZoom(image: Size, room: Size, fit: 'page' | 'width'): number {
  if (fit === 'width') return 1;
  const whole = fitPanel(image, room, false);
  if (whole.width <= 0 || room.width <= 0) return 0;
  return whole.width / room.width;
}

/** How much to enlarge a panel so that one bubble fills the room. Never makes it smaller. */
export function bubbleZoom(bubble: { widthPct: number; heightPct: number }, panel: Size, room: Size): number {
  const width = (panel.width * bubble.widthPct) / 100;
  const height = (panel.height * bubble.heightPct) / 100;
  if (width <= 0 || height <= 0) return 1;
  const zoom = BUBBLE_ROOM * Math.min(room.width / width, room.height / height);
  return Math.min(MAX_BUBBLE_ZOOM, Math.max(1, zoom));
}
