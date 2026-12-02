/**
 * The cost math over a Trace's token buckets: the "model price" formula the usage queries
 * aggregate with and the trace analysis' per-turn cost prices each Request with — one
 * implementation, so the two never drift. Rates ride in from the caller (the Project's
 * pricing lookup); this file owns only the arithmetic and the off-peak tier decision.
 */
import {
  catalogEntryFor,
  offPeakAt,
} from "@prismshadow/penguin-library-model/model-catalog/catalog";
import type { PricingRates, TieredRates } from "@prismshadow/penguin-library-model";

export type { PricingRates, TieredRates };
import type { CostParts } from "./trace.js";

/**
 * The Project's current price for a paired reference — the same lookup the usage queries
 * price `usage_records` with, so the analysis' per-turn cost and the toolbar's figure come
 * from one price table. Resolves undefined when the Project carries no pricing.
 */
export type PricingLookup = (
  projectId: string,
  provider: string,
  modelId: string,
) => Promise<TieredRates | undefined>;

/** The "model price" formula: the four buckets at the given rates (USD per million Tokens), in USD. */
export function requestCostUsd(
  counts: { input?: number; cacheRead: number; cacheWrite: number; output: number },
  rates: PricingRates,
): number {
  return (
    ((counts.input ?? 0) * rates.input +
      counts.cacheRead * rates.cacheRead +
      counts.cacheWrite * rates.cacheWrite +
      counts.output * rates.output) /
    1e6
  );
}

/** A cost split with nothing in any bucket: where a running sum of splits starts. */
export const ZERO_COST_PARTS: CostParts = {
  input: 0,
  cacheRead: 0,
  cacheWrite: 0,
  output: 0,
};

/**
 * {@link requestCostUsd} kept bucket by bucket: each bucket's Tokens at its own rate, in USD.
 * Given the rates a cost was priced at, the parts add up to that cost.
 */
export function requestCostParts(
  counts: { input?: number; cacheRead: number; cacheWrite: number; output: number },
  rates: PricingRates,
): CostParts {
  return {
    input: ((counts.input ?? 0) * rates.input) / 1e6,
    cacheRead: (counts.cacheRead * rates.cacheRead) / 1e6,
    cacheWrite: (counts.cacheWrite * rates.cacheWrite) / 1e6,
    output: (counts.output * rates.output) / 1e6,
  };
}

/** Two cost splits added bucket by bucket. */
export function sumCostParts(a: CostParts, b: CostParts): CostParts {
  return {
    input: a.input + b.input,
    cacheRead: a.cacheRead + b.cacheRead,
    cacheWrite: a.cacheWrite + b.cacheWrite,
    output: a.output + b.output,
  };
}

/**
 * Selects the prompt-length tier (`promptTokens > tier.abovePromptTokens`, last ascending match,
 * else base rates) for one attempt or SQL prompt-tier group.
 */
export function selectPromptTier(
  tiered: TieredRates,
  promptTokens: number,
): { peak: PricingRates; offPeak: PricingRates } {
  let matched: { peak: PricingRates; offPeak: PricingRates } = tiered;
  if (tiered.tiers !== undefined) {
    for (const tier of tiered.tiers) {
      if (promptTokens > tier.abovePromptTokens) {
        matched = tier;
      }
    }
  }
  return matched;
}

/**
 * The rates one usage record is billed at, decided from the record's own prompt volume
 * (`promptTokens = input + cacheRead + cacheWrite`) and timestamp: first selects the matching
 * prompt-length surcharge tier, then takes the off-peak tier when the reference carries a catalog
 * schedule and `at` falls outside its peak windows, or the peak tier otherwise.
 */
export function ratesAt(
  tiered: TieredRates,
  provider: string,
  modelId: string,
  at: Date,
  promptTokens = 0,
): PricingRates {
  const matched = selectPromptTier(tiered, promptTokens);
  const schedule = catalogEntryFor(provider, modelId)?.offPeakDiscount;
  if (schedule === undefined || Number.isNaN(at.getTime())) return matched.peak;
  return offPeakAt(schedule, at) ? matched.offPeak : matched.peak;
}
