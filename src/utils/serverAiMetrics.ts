export type AiFeature = 'ocr' | 'ocrCorrection' | 'word' | 'lines' | 'speech' | 'study' | 'cover';
type KeyOwner = 'server' | 'reader';
type CacheFeature = AiFeature | 'ocrPage';
type CacheResult = 'hit' | 'miss' | 'coalesced' | 'dictionary' | 'blank';

interface GeminiUsage {
  total_input_tokens?: number;
  total_cached_tokens?: number;
  total_output_tokens?: number;
  total_thought_tokens?: number;
}

interface AttemptTotals {
  attempts: number;
  completed: number;
  failed: number;
  fallbackAttempts: number;
  attemptsWithoutResponse: number;
  responsesWithoutUsage: number;
  inputTokens: number;
  cachedInputTokens: number;
  outputTokens: number;
  thinkingTokens: number;
  pricedAttempts: number;
  reportedUsd: number;
}

interface AttemptGroup extends AttemptTotals {
  feature: AiFeature;
  model: string;
  keyOwner: KeyOwner;
}

interface AttemptOptions {
  feature: AiFeature;
  model: string;
  keyOwner?: KeyOwner;
  fallback?: boolean;
  cost?: AiRequestCost;
}

/** Standard paid-tier USD per million tokens, checked January 1, 2027.
 * https://ai.google.dev/gemini-api/docs/pricing
 * Estimates cover reported tokens and cache reads. They omit taxes, cache write fees and discounts.
 */
const prices = new Map<string, { input: number; output: number; cachedInput?: number }>([
  ['gemini-helium', { input: 1.50, output: 7.50, cachedInput: 0.075 }],
  ['gemini-4-hydrogen', { input: 1.50, output: 7.50, cachedInput: 0.075 }],
  ['gemini-3.5-flash-lite', { input: 0.30, output: 2.50, cachedInput: 0.03 }],
  ['gemini-3.8-flash-tts', { input: 1.00, output: 18.00 }],
  ['gemini-3.8-flash-lite-tts', { input: 1.00, output: 12.00 }],
]);

function isTokenCount(value?: number): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function count(value?: number): number {
  return isTokenCount(value) ? value : 0;
}

function estimatedUsd(model: string, row: Pick<AttemptTotals, 'inputTokens' | 'cachedInputTokens' | 'outputTokens' | 'thinkingTokens'>): number | null {
  const rate = prices.get(model);
  if (!rate) return null;
  const uncached = row.inputTokens - row.cachedInputTokens;
  return (
    uncached * rate.input +
    row.cachedInputTokens * (rate.cachedInput ?? rate.input) +
    (row.outputTokens + row.thinkingTokens) * rate.output
  ) / 1_000_000;
}

/** Cost of a single logical operation, including its retry and fallback attempts. */
export class AiRequestCost {
  pricedAttempts = 0;
  unpricedAttempts = 0;
  spendUsd = 0;

  record(estimate: number | null): void {
    if (estimate === null) this.unpricedAttempts++;
    else {
      this.pricedAttempts++;
      this.spendUsd += estimate;
    }
  }
}

/** Process-local aggregates only. No prompts, responses, cache keys, reader IDs or API keys are retained. */
export class ServerAiMetrics {
  private readonly attempts = new Map<string, AttemptGroup>();
  private readonly caches = new Map<CacheFeature, Record<CacheResult, number>>();
  private readonly fallbacks = new Map<AiFeature, number>();
  private changed = false;
  private ocrPageRetries = 0;

  constructor(private readonly onServerAttempt?: (estimate: number | null) => void) {}

  cache(feature: CacheFeature, result: CacheResult, entries = 1): void {
    if (!entries) return;
    const totals = this.caches.get(feature) ?? { hit: 0, miss: 0, coalesced: 0, dictionary: 0, blank: 0 };
    totals[result] += entries;
    this.caches.set(feature, totals);
    this.changed = true;
  }

  retryOcrPage(): void {
    this.ocrPageRetries++;
    this.changed = true;
  }

  fallback(feature: AiFeature): void {
    this.fallbacks.set(feature, (this.fallbacks.get(feature) ?? 0) + 1);
    this.changed = true;
  }

  async run<T extends { usage?: GeminiUsage }, R>(
    { feature, model, keyOwner = 'server', fallback, cost }: AttemptOptions,
    ask: () => Promise<T>,
    read: (reply: T) => R,
  ): Promise<R> {
    const key = `${feature}|${model}|${keyOwner}`;
    let totals = this.attempts.get(key);
    if (!totals) {
      totals = {
        feature, model, keyOwner, attempts: 0, completed: 0, failed: 0, fallbackAttempts: 0,
        attemptsWithoutResponse: 0, responsesWithoutUsage: 0,
        inputTokens: 0, cachedInputTokens: 0, outputTokens: 0, thinkingTokens: 0,
        pricedAttempts: 0, reportedUsd: 0,
      };
      this.attempts.set(key, totals);
    }
    let estimate: number | null = null;
    let received = false;
    try {
      const reply = await ask();
      received = true;
      const usage = reply.usage;
      const inputTokens = count(usage?.total_input_tokens);
      const tokens = {
        inputTokens,
        cachedInputTokens: Math.min(inputTokens, count(usage?.total_cached_tokens)),
        outputTokens: count(usage?.total_output_tokens),
        thinkingTokens: count(usage?.total_thought_tokens),
      };
      if (!isTokenCount(usage?.total_input_tokens) || !isTokenCount(usage.total_output_tokens)) totals.responsesWithoutUsage++;
      else if (keyOwner === 'server') estimate = estimatedUsd(model, tokens);
      totals.inputTokens += tokens.inputTokens;
      totals.cachedInputTokens += tokens.cachedInputTokens;
      totals.outputTokens += tokens.outputTokens;
      totals.thinkingTokens += tokens.thinkingTokens;
      const result = read(reply);
      totals.completed++;
      return result;
    } catch (err) {
      totals.failed++;
      throw err;
    } finally {
      totals.attempts++;
      if (!received) totals.attemptsWithoutResponse++;
      if (fallback) totals.fallbackAttempts++;
      if (estimate !== null) {
        totals.pricedAttempts++;
        totals.reportedUsd += estimate;
      }
      this.changed = true;
      if (keyOwner === 'server') {
        cost?.record(estimate);
        this.onServerAttempt?.(estimate);
      }
    }
  }

  takeReport() {
    if (!this.changed) return null;
    this.changed = false;
    const attempts = [...this.attempts.values()].filter((row) => row.attempts > 0)
      .map((row) => ({
        ...row,
        estimatedUsd: row.attempts === row.pricedAttempts ? row.reportedUsd : null,
        reportedUsd: row.pricedAttempts ? row.reportedUsd : null,
      }));
    const ocr = attempts.filter((row) => row.feature === 'ocr' && row.keyOwner === 'server');
    const ocrCorrections = attempts.filter((row) => row.feature === 'ocrCorrection' && row.keyOwner === 'server');
    const ocrCorrectionEstimatedUsd = ocrCorrections.length && ocrCorrections.every((row) => row.estimatedUsd !== null)
      ? ocrCorrections.reduce((sum, row) => sum + (row.estimatedUsd ?? 0), 0)
      : null;
    const ocrUniquePagesCompleted = ocr.reduce((sum, row) => sum + row.completed, 0);
    const ocr100PageReportedUsd = ocrUniquePagesCompleted && ocr.some((row) => row.pricedAttempts > 0)
      ? 100 * ocr.reduce((sum, row) => sum + (row.reportedUsd ?? 0), 0) / ocrUniquePagesCompleted
      : null;
    return {
      cache: Object.fromEntries([...this.caches].map(([feature, totals]) => [feature, { ...totals }])),
      fallbacks: Object.fromEntries(this.fallbacks),
      attempts,
      ocrUniquePagesCompleted,
      ocrPageRetries: this.ocrPageRetries,
      ocr100PageEstimatedUsd: ocr.every((row) => row.estimatedUsd !== null) ? ocr100PageReportedUsd : null,
      ocr100PageReportedUsd,
      ocrCorrectionEstimatedUsd,
    };
  }
}
