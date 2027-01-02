export interface BBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface GroundTruthRegion {
  id: string;
  text: string;
  bbox: BBox;
  kind: 'bubble' | 'caption' | 'free-text';
  order: number;
}

export interface PredictedRegion {
  text: string;
  bbox: BBox;
}

export interface PageFixtureSpec {
  id: string;
  split: 'tuning' | 'evaluation';
  layout:
    | 'rtl-vertical'
    | 'ltr-horizontal'
    | 'overlapping-bubbles'
    | 'borderless-text'
    | 'narration-caption'
    | 'text-outside-bubble'
    | 'low-contrast';
  script: 'ja' | 'en' | 'es';
  direction: 'horizontal' | 'vertical' | 'rtl';
  regions: GroundTruthRegion[];
}

export interface PageEvaluation {
  id: string;
  split: 'tuning' | 'evaluation';
  layout: PageFixtureSpec['layout'];
  script: PageFixtureSpec['script'];
  tp: number;
  fp: number;
  fn: number;
  precision: number;
  recall: number;
  missedTextRate: number;
  truncationRate: number;
  readingOrderAccuracy: number;
  cer: number;
  runtimeMs: number;
}

export function normalizeTranscript(text: string): string {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s.,!?。！？、，:;'"“”‘’()[\]{}—–-]+/gu, '');
}

export function computeIoU(a: BBox, b: BBox): number {
  const left = Math.max(a.x, b.x);
  const top = Math.max(a.y, b.y);
  const right = Math.min(a.x + a.width, b.x + b.width);
  const bottom = Math.min(a.y + a.height, b.y + b.height);
  const inter = Math.max(0, right - left) * Math.max(0, bottom - top);
  const areaA = Math.max(0, a.width) * Math.max(0, a.height);
  const areaB = Math.max(0, b.width) * Math.max(0, b.height);
  const union = areaA + areaB - inter;
  return union > 0 ? Math.min(1, inter / union) : 0;
}

/** Fraction of ground-truth area covered by prediction (values < 0.85 indicate crop truncation). */
export function computeCoverage(gt: BBox, pred: BBox): number {
  const left = Math.max(gt.x, pred.x);
  const top = Math.max(gt.y, pred.y);
  const right = Math.min(gt.x + gt.width, pred.x + pred.width);
  const bottom = Math.min(gt.y + gt.height, pred.y + pred.height);
  const inter = Math.max(0, right - left) * Math.max(0, bottom - top);
  const areaGt = Math.max(0, gt.width) * Math.max(0, gt.height);
  return areaGt > 0 ? inter / areaGt : 0;
}

export function characterErrorRate(expectedRaw: string, actualRaw: string): number {
  const a = [...normalizeTranscript(expectedRaw)];
  const b = [...normalizeTranscript(actualRaw)];
  if (a.length === 0) return b.length === 0 ? 0 : 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const curr = [i];
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    prev = curr;
  }
  return prev[b.length] / a.length;
}

/** Pairwise Kendall order agreement across matched region indices. */
export function readingOrderAccuracy(matchedOrderPairs: Array<[number, number]>): number {
  if (matchedOrderPairs.length <= 1) return 1;
  let total = 0;
  let concordant = 0;
  for (let i = 0; i < matchedOrderPairs.length; i += 1) {
    for (let j = i + 1; j < matchedOrderPairs.length; j += 1) {
      const [gtI, prI] = matchedOrderPairs[i];
      const [gtJ, prJ] = matchedOrderPairs[j];
      if (gtI === gtJ) continue;
      total += 1;
      if ((gtI < gtJ && prI < prJ) || (gtI > gtJ && prI > prJ)) concordant += 1;
    }
  }
  return total > 0 ? concordant / total : 1;
}

export function evaluatePageDetection(
  fixture: PageFixtureSpec,
  predicted: PredictedRegion[],
  options: { iouThreshold?: number; truncationCoverage?: number; runtimeMs?: number } = {},
): PageEvaluation {
  const iouThreshold = options.iouThreshold ?? 0.5;
  const truncationCoverage = options.truncationCoverage ?? 0.85;
  const candidates: Array<{ gtIdx: number; predIdx: number; iou: number }> = [];
  fixture.regions.forEach((gt, gtIdx) => {
    predicted.forEach((pred, predIdx) => {
      const iou = computeIoU(gt.bbox, pred.bbox);
      if (iou >= iouThreshold) candidates.push({ gtIdx, predIdx, iou });
    });
  });
  candidates.sort((a, b) => b.iou - a.iou);

  const usedGt = new Set<number>();
  const usedPred = new Set<number>();
  const matched: Array<{ gt: GroundTruthRegion; pred: PredictedRegion; predIdx: number }> = [];
  for (const c of candidates) {
    if (usedGt.has(c.gtIdx) || usedPred.has(c.predIdx)) continue;
    usedGt.add(c.gtIdx);
    usedPred.add(c.predIdx);
    matched.push({ gt: fixture.regions[c.gtIdx], pred: predicted[c.predIdx], predIdx: c.predIdx });
  }

  const tp = matched.length;
  const fp = predicted.length - tp;
  const fn = fixture.regions.length - tp;
  const precision = predicted.length > 0 ? tp / predicted.length : 1;
  const recall = fixture.regions.length > 0 ? tp / fixture.regions.length : 1;
  const truncated = matched.filter(({ gt, pred }) => computeCoverage(gt.bbox, pred.bbox) < truncationCoverage).length;
  const truncationRate = tp > 0 ? truncated / tp : 0;
  const orderAcc = readingOrderAccuracy(matched.map(({ gt, predIdx }) => [gt.order, predIdx]));

  const expectedText = [...fixture.regions].sort((a, b) => a.order - b.order).map((r) => r.text).join('');
  const actualText = predicted.map((p) => p.text).join('');
  const cer = characterErrorRate(expectedText, actualText);

  return {
    id: fixture.id,
    split: fixture.split,
    layout: fixture.layout,
    script: fixture.script,
    tp,
    fp,
    fn,
    precision,
    recall,
    missedTextRate: 1 - recall,
    truncationRate,
    readingOrderAccuracy: orderAcc,
    cer,
    runtimeMs: options.runtimeMs ?? 0,
  };
}

export interface GroupSummary {
  pages: number;
  precision: number;
  recall: number;
  missedTextRate: number;
  truncationRate: number;
  readingOrderAccuracy: number;
  cer: number;
  meanRuntimeMs: number;
}

export function aggregateMetrics(results: PageEvaluation[]): GroupSummary {
  if (results.length === 0) {
    return { pages: 0, precision: 0, recall: 0, missedTextRate: 0, truncationRate: 0, readingOrderAccuracy: 0, cer: 0, meanRuntimeMs: 0 };
  }
  const avg = (fn: (r: PageEvaluation) => number) =>
    Number((results.reduce((acc, r) => acc + fn(r), 0) / results.length).toFixed(4));
  return {
    pages: results.length,
    precision: avg((r) => r.precision),
    recall: avg((r) => r.recall),
    missedTextRate: avg((r) => r.missedTextRate),
    truncationRate: avg((r) => r.truncationRate),
    readingOrderAccuracy: avg((r) => r.readingOrderAccuracy),
    cer: avg((r) => r.cer),
    meanRuntimeMs: avg((r) => r.runtimeMs),
  };
}
