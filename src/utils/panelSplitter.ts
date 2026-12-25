import type { DialogueEntry, NormalizedBox2D, PanelData } from '../types/reader';

export interface PixelRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface ResolvedBubbleHotspot {
  dialogueIndex: number;
  dialogue: DialogueEntry;
  hasExactBox: boolean;
  topPct: number;
  leftPct: number;
  widthPct: number;
  heightPct: number;
  centerXPct: number;
  centerYPct: number;
}

/**
 * Validates and clamps a 2D bounding box `[ymin, xmin, ymax, xmax]` in 0..1000 space.
 */
export function normalizeBox2d(raw: unknown, minSpan = 15): NormalizedBox2D | null {
  if (!Array.isArray(raw) || raw.length !== 4) return null;
  const nums = raw.map((v) => Number(v));
  if (nums.some((n) => !Number.isFinite(n))) return null;

  const y0 = Math.max(0, Math.min(1000, Math.round(Math.min(nums[0], nums[2]))));
  const x0 = Math.max(0, Math.min(1000, Math.round(Math.min(nums[1], nums[3]))));
  const y1 = Math.max(0, Math.min(1000, Math.round(Math.max(nums[0], nums[2]))));
  const x1 = Math.max(0, Math.min(1000, Math.round(Math.max(nums[1], nums[3]))));

  if (y1 - y0 < minSpan || x1 - x0 < minSpan) return null;
  return [y0, x0, y1, x1];
}

/**
 * Computes intersection area between two `[ymin, xmin, ymax, xmax]` boxes.
 */
export function boxIntersectionArea(a: NormalizedBox2D, b: NormalizedBox2D): number {
  const iy0 = Math.max(a[0], b[0]);
  const ix0 = Math.max(a[1], b[1]);
  const iy1 = Math.min(a[2], b[2]);
  const ix1 = Math.min(a[3], b[3]);
  if (iy1 <= iy0 || ix1 <= ix0) return 0;
  return (iy1 - iy0) * (ix1 - ix0);
}

/**
 * Maps a page-space bubble box (`0..1000`) into panel-crop-space (`0..1000`).
 * Returns `null` if the bubble does not meaningfully overlap the panel.
 */
export function mapPageBubbleToPanelBox(
  bubblePageBox: NormalizedBox2D,
  panelPageBox: NormalizedBox2D
): NormalizedBox2D | null {
  const pH = panelPageBox[2] - panelPageBox[0];
  const pW = panelPageBox[3] - panelPageBox[1];
  if (pH <= 0 || pW <= 0) return null;

  const bArea = Math.max(1, (bubblePageBox[2] - bubblePageBox[0]) * (bubblePageBox[3] - bubblePageBox[1]));
  const overlap = boxIntersectionArea(bubblePageBox, panelPageBox);
  const bCenterY = (bubblePageBox[0] + bubblePageBox[2]) / 2;
  const bCenterX = (bubblePageBox[1] + bubblePageBox[3]) / 2;
  const centerInside =
    bCenterY >= panelPageBox[0] - 25 &&
    bCenterY <= panelPageBox[2] + 25 &&
    bCenterX >= panelPageBox[1] - 25 &&
    bCenterX <= panelPageBox[3] + 25;

  if (overlap / bArea < 0.22 && !centerInside) {
    return null;
  }

  const relY0 = Math.max(0, Math.min(1000, Math.round(((bubblePageBox[0] - panelPageBox[0]) / pH) * 1000)));
  const relX0 = Math.max(0, Math.min(1000, Math.round(((bubblePageBox[1] - panelPageBox[1]) / pW) * 1000)));
  const relY1 = Math.max(0, Math.min(1000, Math.round(((bubblePageBox[2] - panelPageBox[0]) / pH) * 1000)));
  const relX1 = Math.max(0, Math.min(1000, Math.round(((bubblePageBox[3] - panelPageBox[1]) / pW) * 1000)));

  return normalizeBox2d([relY0, relX0, relY1, relX1], 12);
}

/**
 * Converts a normalized 0..1000 `[ymin, xmin, ymax, xmax]` box into clamped integer pixel bounds.
 */
export function box2dToPixelRect(
  box: NormalizedBox2D,
  imgWidth: number,
  imgHeight: number,
  padPx = 2
): PixelRect {
  const safeW = Math.max(1, Math.floor(imgWidth));
  const safeH = Math.max(1, Math.floor(imgHeight));
  const rawLeft = Math.floor((box[1] / 1000) * safeW) - padPx;
  const rawTop = Math.floor((box[0] / 1000) * safeH) - padPx;
  const rawRight = Math.ceil((box[3] / 1000) * safeW) + padPx;
  const rawBottom = Math.ceil((box[2] / 1000) * safeH) + padPx;

  const left = Math.max(0, Math.min(safeW - 1, rawLeft));
  const top = Math.max(0, Math.min(safeH - 1, rawTop));
  const right = Math.max(left + 1, Math.min(safeW, rawRight));
  const bottom = Math.max(top + 1, Math.min(safeH, rawBottom));

  return {
    left,
    top,
    width: right - left,
    height: bottom - top,
  };
}

/**
 * Sorts manga panel or bubble bounding boxes in strict Japanese reading order:
 * top-to-bottom across horizontal row bands, right-to-left across vertical columns.
 * Uses recursive X-Y cut clustering so irregular multi-row/column manga layouts stay accurate.
 */
export function sortMangaPanelBoxesRtl<T extends { box: NormalizedBox2D }>(items: T[]): T[] {
  if (items.length <= 1) return [...items];

  const xyCut = (subset: T[]): T[] => {
    if (subset.length <= 1) return subset;

    // 1. Try horizontal row cuts (top-to-bottom)
    const byTop = [...subset].sort((a, b) => a.box[0] - b.box[0]);
    const rowGroups: T[][] = [];
    let currentRow: T[] = [byTop[0]];
    let currentRowBottom = byTop[0].box[2];

    for (let i = 1; i < byTop.length; i += 1) {
      const item = byTop[i];
      const itemH = Math.max(1, item.box[2] - item.box[0]);
      // Allow up to 12% overlap tolerance for slanted/hand-drawn panel frames
      if (item.box[0] >= currentRowBottom - itemH * 0.12) {
        rowGroups.push(currentRow);
        currentRow = [item];
        currentRowBottom = item.box[2];
      } else {
        currentRow.push(item);
        currentRowBottom = Math.max(currentRowBottom, item.box[2]);
      }
    }
    rowGroups.push(currentRow);
    if (rowGroups.length > 1) {
      return rowGroups.flatMap((group) => xyCut(group));
    }

    // 2. Try vertical column cuts (Japanese RIGHT-to-LEFT)
    const byRight = [...subset].sort((a, b) => b.box[3] - a.box[3]);
    const colGroups: T[][] = [];
    let currentCol: T[] = [byRight[0]];
    let currentColLeft = byRight[0].box[1];

    for (let i = 1; i < byRight.length; i += 1) {
      const item = byRight[i];
      const itemW = Math.max(1, item.box[3] - item.box[1]);
      if (item.box[3] <= currentColLeft + itemW * 0.12) {
        colGroups.push(currentCol);
        currentCol = [item];
        currentColLeft = item.box[1];
      } else {
        currentCol.push(item);
        currentColLeft = Math.min(currentColLeft, item.box[1]);
      }
    }
    colGroups.push(currentCol);
    if (colGroups.length > 1) {
      return colGroups.flatMap((group) => xyCut(group));
    }

    // 3. Fallback: top-to-bottom band, then right-to-left
    return [...subset].sort((a, b) => {
      const ay = (a.box[0] + a.box[2]) / 2;
      const by = (b.box[0] + b.box[2]) / 2;
      if (Math.abs(ay - by) > 65) return ay - by;
      const ax = (a.box[1] + a.box[3]) / 2;
      const bx = (b.box[1] + b.box[3]) / 2;
      return bx - ax;
    });
  };

  return xyCut(items);
}

/**
 * Pure-TypeScript algorithmic manga gutter detector operating on 1-channel grayscale pixels.
 * Detects white or black gutters recursively via X-Y projection profiles and returns
 * normalized `[ymin, xmin, ymax, xmax]` (0..1000) panel boxes in Japanese RTL reading order.
 */
export function detectPanelBoxesFromGrayscale(
  pixels: Uint8Array,
  width: number,
  height: number,
  maxPanels = 9
): NormalizedBox2D[] {
  if (width < 40 || height < 40 || pixels.length < width * height) {
    return [[0, 0, 1000, 1000]];
  }

  // Estimate gutter polarity (white vs dark) from page border pixels
  let brightBorder = 0;
  let darkBorder = 0;
  let totalBorder = 0;
  for (let x = 0; x < width; x += 2) {
    const topPx = pixels[x];
    const botPx = pixels[(height - 1) * width + x];
    for (const v of [topPx, botPx]) {
      totalBorder += 1;
      if (v >= 232) brightBorder += 1;
      else if (v <= 28) darkBorder += 1;
    }
  }
  for (let y = 0; y < height; y += 2) {
    const leftPx = pixels[y * width];
    const rightPx = pixels[y * width + (width - 1)];
    for (const v of [leftPx, rightPx]) {
      totalBorder += 1;
      if (v >= 232) brightBorder += 1;
      else if (v <= 28) darkBorder += 1;
    }
  }

  const isDarkBg = darkBorder > brightBorder && darkBorder / Math.max(1, totalBorder) > 0.55;
  const isGutterPixel = (v: number): boolean => (isDarkBg ? v <= 34 : v >= 232);

  const isRowGutter = (y: number, x0: number, x1: number, threshold = 0.94): boolean => {
    const span = x1 - x0;
    if (span <= 0) return true;
    let gutterCount = 0;
    for (let x = x0; x < x1; x += 1) {
      if (isGutterPixel(pixels[y * width + x])) gutterCount += 1;
    }
    return gutterCount / span >= threshold;
  };

  const isColGutter = (x: number, y0: number, y1: number, threshold = 0.94): boolean => {
    const span = y1 - y0;
    if (span <= 0) return true;
    let gutterCount = 0;
    for (let y = y0; y < y1; y += 1) {
      if (isGutterPixel(pixels[y * width + x])) gutterCount += 1;
    }
    return gutterCount / span >= threshold;
  };

  type Rect = { x0: number; y0: number; x1: number; y1: number };

  const trimMargins = (r: Rect): Rect => {
    let { x0, y0, x1, y1 } = r;
    const minW = Math.max(12, Math.floor(width * 0.08));
    const minH = Math.max(12, Math.floor(height * 0.08));
    while (y0 < y1 - minH && isRowGutter(y0, x0, x1, 0.96)) y0 += 1;
    while (y1 - 1 > y0 + minH && isRowGutter(y1 - 1, x0, x1, 0.96)) y1 -= 1;
    while (x0 < x1 - minW && isColGutter(x0, y0, y1, 0.96)) x0 += 1;
    while (x1 - 1 > x0 + minW && isColGutter(x1 - 1, y0, y1, 0.96)) x1 -= 1;
    return { x0, y0, x1, y1 };
  };

  const minPanelW = Math.max(24, Math.floor(width * 0.16));
  const minPanelH = Math.max(24, Math.floor(height * 0.13));
  const minGutterH = Math.max(3, Math.floor(height * 0.008));
  const minGutterW = Math.max(3, Math.floor(width * 0.008));

  const findBestGutterSplits = (
    start: number,
    end: number,
    minRun: number,
    minSeg: number,
    checkFn: (idx: number) => boolean
  ): Array<[number, number]> => {
    const runs: Array<[number, number]> = [];
    let runStart = -1;
    for (let i = start; i < end; i += 1) {
      if (checkFn(i)) {
        if (runStart === -1) runStart = i;
      } else if (runStart !== -1) {
        if (i - runStart >= minRun && runStart > start && i < end) {
          runs.push([runStart, i]);
        }
        runStart = -1;
      }
    }
    if (runs.length === 0) return [];

    // Build non-gutter segments separated by valid gutters
    const segments: Array<[number, number]> = [];
    let segStart = start;
    for (const [gStart, gEnd] of runs) {
      if (gStart - segStart >= minSeg && end - gEnd >= minSeg) {
        segments.push([segStart, gStart]);
        segStart = gEnd;
      }
    }
    if (segments.length === 0) return [];
    segments.push([segStart, end]);
    return segments;
  };

  const results: Rect[] = [];

  const splitRecursive = (rawRect: Rect, depth: number) => {
    const rect = trimMargins(rawRect);
    const w = rect.x1 - rect.x0;
    const h = rect.y1 - rect.y0;
    if (depth >= 4 || results.length >= maxPanels || (w < minPanelW * 2 && h < minPanelH * 2)) {
      results.push(rect);
      return;
    }

    // Prefer horizontal cuts first (manga rows), then vertical cuts (columns inside a row)
    const hSegments =
      h >= minPanelH * 2
        ? findBestGutterSplits(rect.y0, rect.y1, minGutterH, minPanelH, (y) =>
            isRowGutter(y, rect.x0, rect.x1, 0.94)
          )
        : [];

    if (hSegments.length > 1) {
      for (const [sy0, sy1] of hSegments) {
        splitRecursive({ x0: rect.x0, y0: sy0, x1: rect.x1, y1: sy1 }, depth + 1);
      }
      return;
    }

    const vSegments =
      w >= minPanelW * 2
        ? findBestGutterSplits(rect.x0, rect.x1, minGutterW, minPanelW, (x) =>
            isColGutter(x, rect.y0, rect.y1, 0.94)
          )
        : [];

    if (vSegments.length > 1) {
      // Visit right-to-left for manga reading order
      for (let i = vSegments.length - 1; i >= 0; i -= 1) {
        const [sx0, sx1] = vSegments[i];
        splitRecursive({ x0: sx0, y0: rect.y0, x1: sx1, y1: rect.y1 }, depth + 1);
      }
      return;
    }

    results.push(rect);
  };

  splitRecursive({ x0: 0, y0: 0, x1: width, y1: height }, 0);

  if (results.length <= 1) {
    return [[0, 0, 1000, 1000]];
  }

  const normalized = results
    .map((r) =>
      normalizeBox2d(
        [
          Math.round((r.y0 / height) * 1000),
          Math.round((r.x0 / width) * 1000),
          Math.round((r.y1 / height) * 1000),
          Math.round((r.x1 / width) * 1000),
        ],
        80
      )
    )
    .filter((b): b is NormalizedBox2D => b !== null);

  if (normalized.length <= 1) {
    return [[0, 0, 1000, 1000]];
  }

  return sortMangaPanelBoxesRtl(normalized.map((box) => ({ box }))).map((item) => item.box);
}

/**
 * Distributes existing page dialogues across detected panel crops when page-level
 * bubble bounding boxes are unavailable (e.g. gutter-only splitting on a legacy chapter).
 */
export function assignDialoguesToDetectedPanels(
  dialogues: DialogueEntry[],
  panelBoxes: NormalizedBox2D[]
): DialogueEntry[][] {
  const count = Math.max(1, panelBoxes.length);
  const buckets: DialogueEntry[][] = Array.from({ length: count }, () => []);
  if (dialogues.length === 0) return buckets;

  const hasAnyBbox = dialogues.some((d) => Boolean(normalizeBox2d(d.bbox, 10)));
  if (hasAnyBbox) {
    for (const d of dialogues) {
      const cleanBox = normalizeBox2d(d.bbox, 10);
      if (!cleanBox) {
        buckets[0].push(d);
        continue;
      }
      let bestIdx = 0;
      let bestOverlap = -1;
      for (let i = 0; i < panelBoxes.length; i += 1) {
        const ov = boxIntersectionArea(cleanBox, panelBoxes[i]);
        if (ov > bestOverlap) {
          bestOverlap = ov;
          bestIdx = i;
        }
      }
      const mapped = mapPageBubbleToPanelBox(cleanBox, panelBoxes[bestIdx]);
      buckets[bestIdx].push(mapped ? { ...d, bbox: mapped } : { ...d, bbox: undefined });
    }
    return buckets;
  }

  // Fallback without bounding boxes: keep reading order evenly spread across panels
  for (let i = 0; i < dialogues.length; i += 1) {
    const targetIdx = Math.min(count - 1, Math.floor((i * count) / dialogues.length));
    buckets[targetIdx].push(dialogues[i]);
  }
  return buckets;
}

/**
 * Converts a panel's dialogues into percentage CSS overlay boxes for interactive bubble tapping.
 * Enforces readable, tappable bounds and generates clean fallback anchor coordinates when `bbox` is absent.
 */
export function resolveBubbleHotspots(dialogues: DialogueEntry[]): ResolvedBubbleHotspot[] {
  const total = dialogues.length;
  return dialogues.map((dialogue, idx) => {
    const box = normalizeBox2d(dialogue.bbox, 10);
    if (box) {
      const rawTop = box[0] / 10;
      const rawLeft = box[1] / 10;
      const rawHeight = (box[2] - box[0]) / 10;
      const rawWidth = (box[3] - box[1]) / 10;

      // Guarantee generous touch target visually (at least 9% width x 9% height)
      const widthPct = Math.min(96, Math.max(9, rawWidth));
      const heightPct = Math.min(96, Math.max(9, rawHeight));
      const centerXPct = Math.min(96, Math.max(4, rawLeft + rawWidth / 2));
      const centerYPct = Math.min(96, Math.max(4, rawTop + rawHeight / 2));
      const leftPct = Math.min(100 - widthPct, Math.max(0, centerXPct - widthPct / 2));
      const topPct = Math.min(100 - heightPct, Math.max(0, centerYPct - heightPct / 2));

      return {
        dialogueIndex: idx,
        dialogue,
        hasExactBox: true,
        topPct,
        leftPct,
        widthPct,
        heightPct,
        centerXPct,
        centerYPct,
      };
    }

    // Fallback when dialogue has no bbox: arrange subtle numbered anchors top-right -> bottom-left (Japanese RTL)
    const step = total > 1 ? idx / (total - 1) : 0.5;
    const centerXPct = Math.round(78 - step * 52);
    const centerYPct = Math.round(22 + (idx % 2) * 18 + step * 24);
    return {
      dialogueIndex: idx,
      dialogue,
      hasExactBox: false,
      topPct: Math.max(4, centerYPct - 6),
      leftPct: Math.max(4, centerXPct - 6),
      widthPct: 12,
      heightPct: 12,
      centerXPct,
      centerYPct,
    };
  });
}

/**
 * Checks whether a chapter likely consists of uncut full pages (or panels missing speech-bubble boxes)
 * that would benefit from running the backend panel & bubble splitter.
 */
export function chapterCanBePanelSplit(panels: PanelData[]): boolean {
  if (!Array.isArray(panels) || panels.length === 0) return false;
  const anyExplicitCut = panels.some((p) => p.is_panel_cut === true);
  const allHaveBubbleBoxes = panels.every((p) =>
    p.dialogues.length === 0 || p.dialogues.every((d) => Boolean(normalizeBox2d(d.bbox, 10)))
  );
  if (anyExplicitCut && allHaveBubbleBoxes) return false;
  return true;
}
