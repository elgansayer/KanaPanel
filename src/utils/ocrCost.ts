export interface OcrModelUsage {
  calls: number;
  inputTokens: number;
  outputTokens: number;
  knownUsageCalls: number;
}

export function recordOcrModelCall(usageByModel: Record<string, OcrModelUsage>, model: string): void {
  const usage = usageByModel[model] ??= { calls: 0, inputTokens: 0, outputTokens: 0, knownUsageCalls: 0 };
  usage.calls += 1;
}

export function recordOcrModelUsage(
  usageByModel: Record<string, OcrModelUsage>,
  model: string,
  inputTokens: number | undefined,
  outputTokens: number | undefined
): void {
  if (!Number.isFinite(inputTokens) || !Number.isFinite(outputTokens) || inputTokens! < 0 || outputTokens! < 0) return;
  const usage = usageByModel[model] ??= { calls: 0, inputTokens: 0, outputTokens: 0, knownUsageCalls: 0 };
  usage.inputTokens += inputTokens!;
  usage.outputTokens += outputTokens!;
  usage.knownUsageCalls += 1;
}

export interface OcrModelRates {
  inputUsdPerMillion: number;
  outputUsdPerMillion: number;
}

/** Reads operator-maintained estimates from OCR_USD_PER_MILLION_TOKENS_JSON. */
export function parseOcrModelRates(raw: string | undefined): Record<string, OcrModelRates> {
  if (!raw) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return Object.fromEntries(
      Object.entries(parsed).flatMap(([model, rates]) => {
        if (!rates || typeof rates !== 'object') return [];
        const inputUsdPerMillion = Number((rates as Record<string, unknown>).input);
        const outputUsdPerMillion = Number((rates as Record<string, unknown>).output);
        if (
          !Number.isFinite(inputUsdPerMillion) || inputUsdPerMillion < 0 ||
          !Number.isFinite(outputUsdPerMillion) || outputUsdPerMillion < 0
        ) return [];
        return [[model, { inputUsdPerMillion, outputUsdPerMillion }]];
      })
    );
  } catch {
    return {};
  }
}

/** Estimates provider spend only when every request has token counts and every model has configured rates. */
export function estimateOcrCostUsd(
  usageByModel: Record<string, OcrModelUsage>,
  rates: Record<string, OcrModelRates>
): number | null {
  let totalUsd = 0;
  for (const [model, usage] of Object.entries(usageByModel)) {
    const rate = rates[model];
    if (!rate || usage.knownUsageCalls !== usage.calls) return null;
    totalUsd += (usage.inputTokens * rate.inputUsdPerMillion + usage.outputTokens * rate.outputUsdPerMillion) / 1_000_000;
  }
  return totalUsd;
}
