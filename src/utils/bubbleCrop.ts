/** Convert a panel-relative [ymin, xmin, ymax, xmax] box in 0..1000 units to pixels. */
export function bubbleCrop(
  width: number,
  height: number,
  bbox?: readonly number[] | null,
): { x: number; y: number; width: number; height: number } | null {
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width <= 0 || height <= 0) return null;
  if (!Array.isArray(bbox) || bbox.length !== 4) return null;
  const [ymin, xmin, ymax, xmax] = bbox;
  if (![ymin, xmin, ymax, xmax].every(Number.isFinite)) return null;

  const left = Math.max(0, xmin);
  const top = Math.max(0, ymin);
  const right = Math.min(1000, xmax);
  const bottom = Math.min(1000, ymax);
  if (right <= left || bottom <= top) return null;

  // Round outward so every pixel touched by the box is included.
  const x = Math.floor((left * width) / 1000);
  const y = Math.floor((top * height) / 1000);
  const endX = Math.min(width, Math.ceil((right * width) / 1000));
  const endY = Math.min(height, Math.ceil((bottom * height) / 1000));
  return endX > x && endY > y ? { x, y, width: endX - x, height: endY - y } : null;
}
