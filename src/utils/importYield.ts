export interface HeartbeatGapSample {
  gapMs: number;
  endedAt: number;
  phase: string;
}

export interface PhaseTimingSummary {
  ticks: number;
  over100msCount: number;
  p50Ms: number;
  p95Ms: number;
  p99Ms: number;
  maxGapMs: number;
  maxGapEndedAt: number;
}

/** Yield a macrotask so UI heartbeats, paints, and Pause/Cancel clicks run between sequential saves. */
export function yieldToMainThread(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.max(0, Math.min(sorted.length - 1, Math.ceil(p * sorted.length) - 1));
  return Number(sorted[idx].toFixed(2));
}

export function summarizeHeartbeat(
  samplesByPhase: Record<string, HeartbeatGapSample[]>,
): {
  phases: Record<string, PhaseTimingSummary>;
  worstGaps: HeartbeatGapSample[];
  maxGapMs: number;
  maxGapPhase: string;
} {
  const phases: Record<string, PhaseTimingSummary> = {};
  const all: HeartbeatGapSample[] = [];
  for (const [name, samples] of Object.entries(samplesByPhase)) {
    const sorted = samples.map((s) => s.gapMs).sort((a, b) => a - b);
    const worst = samples.reduce<HeartbeatGapSample | undefined>(
      (best, cur) => (!best || cur.gapMs > best.gapMs ? cur : best),
      undefined,
    );
    phases[name] = {
      ticks: samples.length,
      over100msCount: samples.filter((s) => s.gapMs > 100).length,
      p50Ms: percentile(sorted, 0.5),
      p95Ms: percentile(sorted, 0.95),
      p99Ms: percentile(sorted, 0.99),
      maxGapMs: worst ? Number(worst.gapMs.toFixed(2)) : 0,
      maxGapEndedAt: worst?.endedAt ?? 0,
    };
    all.push(...samples);
  }
  const worstGaps = [...all]
    .sort((a, b) => b.gapMs - a.gapMs)
    .slice(0, 20)
    .map((s) => ({ ...s, gapMs: Number(s.gapMs.toFixed(2)) }));
  return {
    phases,
    worstGaps,
    maxGapMs: worstGaps[0]?.gapMs ?? 0,
    maxGapPhase: worstGaps[0]?.phase ?? '',
  };
}
