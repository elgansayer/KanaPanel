export type AiFeature = 'ocr' | 'ocrCorrection' | 'word' | 'lines' | 'speech' | 'study';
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
  responsesWithoutUsage: number;
  inputTokens: number;
  cachedInputTokens: number;
  outputTokens: number;
  thinkingTokens: number;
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

function count(value?: number): number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : 0;
}

function estimatedUsd(row: AttemptGroup): number | null {
  const rate = prices.get(row.model);
  if (row.keyOwner !== 'server' || !rate || row.responsesWithoutUsage) return null;
  const uncached = row.inputTokens - row.cachedInputTokens;
  return (
    uncached * rate.input +
    row.cachedInputTokens * (rate.cachedInput ?? rate.input) +
    (row.outputTokens + row.thinkingTokens) * rate.output
  ) / 1_000_000;
}

/** Process-local aggregates only. No prompts, responses, cache keys, reader IDs or API keys are retained. */
export class ServerAiMetrics {
  private readonly attempts = new Map<string, AttemptGroup>();
  private readonly caches = new Map<CacheFeature, Record<CacheResult, number>>();
  private changed = false;
  private ocrPageRetries = 0;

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

  async run<T extends { usage?: GeminiUsage }, R>(
    { feature, model, keyOwner = 'server', fallback }: AttemptOptions,
    ask: () => Promise<T>,
    read: (reply: T) => R,
  ): Promise<R> {
    const key = `${feature}|${model}|${keyOwner}`;
    let totals = this.attempts.get(key);
    if (!totals) {
      totals = {
        feature, model, keyOwner, attempts: 0, completed: 0, failed: 0, fallbackAttempts: 0,
        responsesWithoutUsage: 0, inputTokens: 0, cachedInputTokens: 0, outputTokens: 0, thinkingTokens: 0,
      };
      this.attempts.set(key, totals);
    }
    try {
      const reply = await ask();
      const usage = reply.usage;
      if (usage?.total_input_tokens == null || usage.total_output_tokens == null) totals.responsesWithoutUsage++;
      const input = count(usage?.total_input_tokens);
      totals.inputTokens += input;
      totals.cachedInputTokens += Math.min(input, count(usage?.total_cached_tokens));
      totals.outputTokens += count(usage?.total_output_tokens);
      totals.thinkingTokens += count(usage?.total_thought_tokens);
      const result = read(reply);
      totals.completed++;
      return result;
    } catch (err) {
      totals.failed++;
      throw err;
    } finally {
      totals.attempts++;
      if (fallback) totals.fallbackAttempts++;
      this.changed = true;
    }
  }

  takeReport() {
    if (!this.changed) return null;
    this.changed = false;
    const attempts = [...this.attempts.values()].filter((row) => row.attempts > 0)
      .map((row) => ({ ...row, estimatedUsd: estimatedUsd(row) }));
    const ocr = attempts.filter((row) => row.feature === 'ocr' && row.keyOwner === 'server');
    const ocrCorrections = attempts.filter((row) => row.feature === 'ocrCorrection' && row.keyOwner === 'server');
    const ocrCorrectionEstimatedUsd = ocrCorrections.length && ocrCorrections.every((row) => row.estimatedUsd !== null)
      ? ocrCorrections.reduce((sum, row) => sum + (row.estimatedUsd ?? 0), 0)
      : null;
    const ocrUniquePagesCompleted = ocr.reduce((sum, row) => sum + row.completed, 0);
    const ocr100PageEstimatedUsd = ocrUniquePagesCompleted && ocr.every((row) => row.estimatedUsd !== null)
      ? 100 * ocr.reduce((sum, row) => sum + (row.estimatedUsd ?? 0), 0) / ocrUniquePagesCompleted
      : null;
    return {
      cache: Object.fromEntries([...this.caches].map(([feature, totals]) => [feature, { ...totals }])),
      attempts,
      ocrUniquePagesCompleted,
      ocrPageRetries: this.ocrPageRetries,
      ocr100PageEstimatedUsd,
      ocrCorrectionEstimatedUsd,
    };
  }
}
