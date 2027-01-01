import type { ChapterData, DialogueEntry, NormalizedBox2D, PanelData } from '../types/reader';
import type { Size } from './panelFit';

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

/** Gray-level step that counts as an edge when looking for frame lines. */
const EDGE_CONTRAST = 60;
/** Share of a frame line that must sit on an edge, overall and in its weakest quarter. */
const MIN_FRAME_EDGE = 0.94;
const MIN_QUARTER_EDGE = 0.85;
/** Share of the line beside a blank gutter that must sit on an edge. */
const MIN_GUTTER_EDGE = 0.5;
/** How far a slanted frame line may drift, as a share of its length. */
const MAX_SLANT = 0.12;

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

function boxGap(a: NormalizedBox2D, b: NormalizedBox2D): number {
  return Math.max(0, a[0] - b[2], b[0] - a[2]) + Math.max(0, a[1] - b[3], b[1] - a[3]);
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

/** Panels in the order they are read. Comics read from the left are the mirror image of manga. */
export function sortPanelBoxes(boxes: NormalizedBox2D[], direction: 'rtl' | 'ltr'): NormalizedBox2D[] {
  const items = boxes.map((original) => ({
    original,
    box: (direction === 'ltr' ? [original[0], 1000 - original[3], original[2], 1000 - original[1]] : original) as NormalizedBox2D,
  }));
  return sortMangaPanelBoxesRtl(items).map((item) => item.original);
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
 * Finds panel boxes in a grayscale page without AI, in Japanese reading order.
 *
 * A page is cut in two along the best separator, then each half is cut again. A separator crosses the
 * whole region and is either a blank gutter or a frame line: a straight edge, possibly slanted, that
 * artwork rarely imitates over its full length. Boxes are `[ymin, xmin, ymax, xmax]` in 0..1000.
 */
export function detectPanelBoxesFromGrayscale(
  pixels: Uint8Array,
  width: number,
  height: number,
  maxPanels = 12
): NormalizedBox2D[] {
  const fullPage: NormalizedBox2D[] = [[0, 0, 1000, 1000]];
  if (width < 40 || height < 40 || pixels.length < width * height) return fullPage;

  // The commonest border shade tells whether gutters are white or black.
  let bright = 0;
  let dark = 0;
  let border = 0;
  const countBorder = (v: number) => {
    border += 1;
    if (v >= 232) bright += 1;
    else if (v <= 28) dark += 1;
  };
  for (let x = 0; x < width; x += 2) {
    countBorder(pixels[x]);
    countBorder(pixels[(height - 1) * width + x]);
  }
  for (let y = 0; y < height; y += 2) {
    countBorder(pixels[y * width]);
    countBorder(pixels[y * width + width - 1]);
  }
  const darkGutters = dark > bright && dark / border > 0.55;

  type Rect = { x0: number; y0: number; x1: number; y1: number };
  type Axis = 'row' | 'col';
  type Cut = { axis: Axis; from: number; to: number; score: number };

  // `line` runs across the cut direction and `pos` along the separator.
  const offset = (axis: Axis, line: number, pos: number) =>
    axis === 'row' ? line * width + pos : pos * width + line;
  const isGutterPixel = (i: number) => (darkGutters ? pixels[i] <= 34 : pixels[i] >= 232);

  const gutterShare = (axis: Axis, line: number, p0: number, p1: number): number => {
    let hits = 0;
    for (let p = p0; p < p1; p += 1) if (isGutterPixel(offset(axis, line, p))) hits += 1;
    return hits / Math.max(1, p1 - p0);
  };

  const buildEdges = (axis: Axis): Uint8Array => {
    const step = axis === 'row' ? width : 1;
    const lines = axis === 'row' ? height : width;
    const length = axis === 'row' ? width : height;
    const edges = new Uint8Array(width * height);
    for (let line = 1; line < lines - 1; line += 1) {
      for (let p = 0; p < length; p += 1) {
        const i = offset(axis, line, p);
        if (Math.abs(pixels[i + step] - pixels[i - step]) >= EDGE_CONTRAST) edges[i] = 1;
      }
    }
    return edges;
  };
  const edgeMaps = { row: buildEdges('row'), col: buildEdges('col') };

  /**
   * Share of a line, drifting by `slant`, that sits on an edge. Returns 0 as soon as a quarter falls
   * below `minQuarter`, or the whole line can no longer reach `minTotal`.
   */
  const edgeScore = (
    axis: Axis,
    line: number,
    slant: number,
    p0: number,
    p1: number,
    minTotal: number,
    minQuarter: number
  ): number => {
    const edges = edgeMaps[axis];
    const lines = axis === 'row' ? height : width;
    const span = p1 - p0;
    let total = 0;
    for (let quarter = 0; quarter < 4; quarter += 1) {
      const from = p0 + Math.floor((span * quarter) / 4);
      const to = p0 + Math.floor((span * (quarter + 1)) / 4);
      let hits = 0;
      for (let p = from; p < to; p += 1) {
        const at = Math.round(line + slant * ((p - p0) / span - 0.5));
        if (at < 1 || at >= lines - 1) continue;
        if (edges[offset(axis, at, p)] || edges[offset(axis, at - 1, p)] || edges[offset(axis, at + 1, p)]) {
          hits += 1;
        }
      }
      total += hits;
      if (hits < minQuarter * (to - from) || total + (p1 - to) < minTotal * span) return 0;
    }
    return total / span;
  };

  const maxSlantOf = (span: number) => Math.round(span * MAX_SLANT);
  const slantStepOf = (span: number) => Math.max(2, Math.round(span / 150));

  const frameEdgeNear = (axis: Axis, line: number, p0: number, p1: number): number => {
    const reach = Math.max(3, Math.round((axis === 'row' ? height : width) * 0.02));
    const maxSlant = maxSlantOf(p1 - p0);
    let best = 0;
    for (let at = line - reach; at <= line + reach; at += 1) {
      for (let slant = -maxSlant; slant <= maxSlant; slant += slantStepOf(p1 - p0)) {
        best = Math.max(best, edgeScore(axis, at, slant, p0, p1, MIN_GUTTER_EDGE, 0));
      }
    }
    return best;
  };

  const minSize = { row: Math.max(24, Math.floor(height * 0.09)), col: Math.max(24, Math.floor(width * 0.14)) };
  const minGutter = { row: Math.max(3, Math.floor(height * 0.008)), col: Math.max(3, Math.floor(width * 0.008)) };

  const trimMargins = (r: Rect): Rect => {
    let { x0, y0, x1, y1 } = r;
    while (y1 - y0 > minSize.row && gutterShare('row', y0, x0, x1) >= 0.96) y0 += 1;
    while (y1 - y0 > minSize.row && gutterShare('row', y1 - 1, x0, x1) >= 0.96) y1 -= 1;
    while (x1 - x0 > minSize.col && gutterShare('col', x0, y0, y1) >= 0.96) x0 += 1;
    while (x1 - x0 > minSize.col && gutterShare('col', x1 - 1, y0, y1) >= 0.96) x1 -= 1;
    return { x0, y0, x1, y1 };
  };

  const bestCut = (axis: Axis, r: Rect): Cut | null => {
    const [start, end, p0, p1] = axis === 'row' ? [r.y0, r.y1, r.x0, r.x1] : [r.x0, r.x1, r.y0, r.y1];
    const first = start + minSize[axis];
    const last = end - minSize[axis];
    if (last <= first) return null;
    let best: Cut | null = null;

    let runStart = -1;
    for (let line = first; line <= last; line += 1) {
      if (line < last && gutterShare(axis, line, p0, p1) >= 0.94) {
        if (runStart < 0) runStart = line;
      } else if (runStart >= 0) {
        const run = line - runStart;
        // A blank gutter beats any frame line and the widest one wins. A gap with no frame edge beside
        // it is only empty background inside a panel.
        const score = 1 + run / (end - start);
        if (
          run >= minGutter[axis] &&
          (!best || score > best.score) &&
          Math.max(frameEdgeNear(axis, runStart, p0, p1), frameEdgeNear(axis, line, p0, p1)) >= MIN_GUTTER_EDGE
        ) {
          best = { axis, from: runStart, to: line, score };
        }
        runStart = -1;
      }
    }
    if (best) return best;

    const maxSlant = maxSlantOf(p1 - p0);
    const slantStep = slantStepOf(p1 - p0);
    for (let line = first; line < last; line += 1) {
      for (let slant = -maxSlant; slant <= maxSlant; slant += slantStep) {
        const score = edgeScore(axis, line, slant, p0, p1, MIN_FRAME_EDGE, MIN_QUARTER_EDGE);
        if (score > (best?.score ?? 0)) {
          const half = Math.abs(slant) / 2;
          best = { axis, from: Math.round(line + half), to: Math.round(line - half), score };
        }
      }
    }
    return best;
  };

  const results: Rect[] = [];
  let panelCount = 1;
  const split = (raw: Rect): void => {
    const r = trimMargins(raw);
    const row = panelCount < maxPanels ? bestCut('row', r) : null;
    const col = panelCount < maxPanels ? bestCut('col', r) : null;
    const cut = row && col ? (row.score >= col.score ? row : col) : row ?? col;
    if (!cut) {
      results.push(r);
      return;
    }
    panelCount += 1;
    // `from` can pass `to` on a slanted line, so both crops keep the whole wedge.
    if (cut.axis === 'row') {
      split({ ...r, y1: cut.from });
      split({ ...r, y0: cut.to });
    } else {
      split({ ...r, x0: cut.to });
      split({ ...r, x1: cut.from });
    }
  };
  split({ x0: 0, y0: 0, x1: width, y1: height });

  const boxes = results
    .map((r) =>
      normalizeBox2d(
        [(r.y0 / height) * 1000, (r.x0 / width) * 1000, (r.y1 / height) * 1000, (r.x1 / width) * 1000],
        60
      )
    )
    .filter((b): b is NormalizedBox2D => b !== null);
  // Cuts are made strongest first, which is not always reading order.
  return boxes.length > 1 ? sortMangaPanelBoxesRtl(boxes.map((box) => ({ box }))).map((item) => item.box) : fullPage;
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
    let lastIdx = 0;
    for (const d of dialogues) {
      const cleanBox = normalizeBox2d(d.bbox, 10);
      if (!cleanBox) {
        // No position, so it stays with the line read just before it.
        buckets[lastIdx].push(d);
        continue;
      }
      let bestIdx = 0;
      let bestScore = -Infinity;
      for (let i = 0; i < panelBoxes.length; i += 1) {
        // A bubble in the gutter overlaps nothing, so the nearest panel wins.
        const score = boxIntersectionArea(cleanBox, panelBoxes[i]) || -boxGap(cleanBox, panelBoxes[i]);
        if (score > bestScore) {
          bestScore = score;
          bestIdx = i;
        }
      }
      lastIdx = bestIdx;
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

/** Gives automatic text boxes room for clipped strokes and characters without crowding adjacent bubbles. */
function padBubbleBox(box: NormalizedBox2D, index: number, boxes: Array<NormalizedBox2D | null>, image: Size): NormalizedBox2D {
  const width = ((box[3] - box[1]) * image.width) / 1000;
  const height = ((box[2] - box[0]) * image.height) / 1000;
  const margin = Math.min(width, height) * 0.32;
  // Allow more room along a long line or column and a little room across it.
  const padX = (Math.min(margin, width * 0.1) * 1000) / image.width;
  const padY = (Math.min(margin, height * 0.1) * 1000) / image.height;
  const padded: NormalizedBox2D = [
    Math.max(0, box[0] - padY),
    Math.max(0, box[1] - padX),
    Math.min(1000, box[2] + padY),
    Math.min(1000, box[3] + padX),
  ];

  for (const [otherIndex, other] of boxes.entries()) {
    if (!other || otherIndex === index) continue;
    const xGap = Math.max(other[1] - box[3], box[1] - other[3]);
    const yGap = Math.max(other[0] - box[2], box[0] - other[2]);
    if (xGap < 0 && yGap < 0) continue;
    // Split the gap on the axis that best separates the boxes, including diagonal neighbors.
    if (xGap * image.width >= yGap * image.height) {
      if (box[3] <= other[1]) padded[3] = Math.min(padded[3], box[3] + xGap / 2);
      else padded[1] = Math.max(padded[1], box[1] - xGap / 2);
    } else {
      if (box[2] <= other[0]) padded[2] = Math.min(padded[2], box[2] + yGap / 2);
      else padded[0] = Math.max(padded[0], box[0] - yGap / 2);
    }
  }
  return padded;
}

/** Converts dialogue boxes into percentages of the image, with fallback anchors for unboxed lines. */
export function resolveBubbleHotspots(dialogues: DialogueEntry[], image?: Size): ResolvedBubbleHotspot[] {
  const total = dialogues.length;
  const boxes = dialogues.map((dialogue) => normalizeBox2d(dialogue.bbox, 10));
  return dialogues.map((dialogue, idx) => {
    const sourceBox = boxes[idx];
    if (sourceBox) {
      const box = image && image.width > 0 && image.height > 0 && !dialogue.reader_edited && !dialogue.reader_added
        ? padBubbleBox(sourceBox, idx, boxes, image)
        : sourceBox;
      const topPct = box[0] / 10;
      const leftPct = box[1] / 10;
      const widthPct = (box[3] - box[1]) / 10;
      const heightPct = (box[2] - box[0]) / 10;

      return {
        dialogueIndex: idx,
        dialogue,
        hasExactBox: true,
        topPct,
        leftPct,
        widthPct,
        heightPct,
        centerXPct: leftPct + widthPct / 2,
        centerYPct: topPct + heightPct / 2,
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

/** A chapter whose pages are read from the other side. Panels keep their IDs, so bookmarks still find them. */
export function orderPanels(chapter: ChapterData, direction: 'rtl' | 'ltr'): ChapterData {
  const pages = new Map<number | undefined, PanelData[]>();
  for (const panel of chapter.panels) pages.set(panel.page_number, [...(pages.get(panel.page_number) ?? []), panel]);
  const panels = [...pages].flatMap(([page, cut]) => {
    if (page === undefined || cut.length < 2 || !cut.every((panel) => panel.panel_bbox)) return cut;
    const inOrder = sortPanelBoxes(cut.map((panel) => panel.panel_bbox!), direction);
    return cut
      .map((panel) => ({ ...panel, panel_index: inOrder.indexOf(panel.panel_bbox!) + 1 }))
      .sort((a, b) => a.panel_index - b.panel_index);
  });
  return { ...chapter, panels, panel_order: direction };
}

/**
 * Finds the entries that are whole, uncut pages. Entries sharing a page number are already pieces of
 * that page, even in older chapters that do not say so, and cutting them again would damage them.
 */
export function findWholePageIndexes(panels: Array<{ page_number?: unknown; is_panel_cut?: unknown }>): Set<number> {
  const perPage = new Map<unknown, number>();
  for (const p of panels) perPage.set(p.page_number, (perPage.get(p.page_number) ?? 0) + 1);
  const found = new Set<number>();
  panels.forEach((p, i) => {
    if (p.is_panel_cut !== true && (p.page_number === undefined || perPage.get(p.page_number) === 1)) found.add(i);
  });
  return found;
}

/** What the panel cutter could still do for a chapter. Reading missing text needs AI. */
export function pendingPanelWork(panels: PanelData[], canUseAi: boolean): 'cut' | 'read-text' | null {
  if (findWholePageIndexes(panels).size > 0) return 'cut';
  return canUseAi && panels.some((p) => p.uncut_image_url) ? 'read-text' : null;
}

/**
 * Finds a saved panel in a chapter. After pages are cut again the panel IDs change, so the first
 * panel of the same page is the next best place. Returns -1 when the page is gone too.
 */
export function findPanelIndex(panels: ReadonlyArray<{ panel_id: string }>, panelId: string | undefined): number {
  if (!panelId) return -1;
  const exact = panels.findIndex((p) => p.panel_id === panelId);
  if (exact >= 0) return exact;
  const page = /^.*page_\d+/.exec(panelId)?.[0];
  return page ? panels.findIndex((p) => p.panel_id === page || p.panel_id.startsWith(`${page}_`)) : -1;
}
