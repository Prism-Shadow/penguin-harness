/**
 * The "model price" formula: what a usage record costs at a model row's prices, modality by
 * modality. Pure arithmetic with no Node dependency and no catalog data, so the server's usage
 * queries, the Trace analysis and the Web App's live estimate all price with this one copy.
 *
 * A row's three scalars are its text prices; a modality table overrides them bucket by bucket,
 * and a price the table leaves out is the bucket's text price. A tool call is billed per call at
 * the `tool` price and never falls back to a text price — a call is not a Token — so an unpriced
 * one costs nothing. This is MMSP's `computeCost` (MMSP-RFC-0012 §4–§5) over the harness's
 * buckets: `cache_read` is MMSP's cached set, `cache_write` its prompt set, `output` its
 * response set. A record without a breakdown is all text, so a text-only row prices it exactly
 * as the three-bucket formula always has.
 * Design: specs/05-ARCHITECTURE.md § "模型价格".
 */
import type { TokenModalities, TokenModality } from "@prismshadow/amsp/records";

/** The modalities a price table can override bucket by bucket. */
export type PricedModality = "image" | "video" | "audio";

export const PRICED_MODALITIES: readonly PricedModality[] = ["image", "video", "audio"];

/** One modality's prices, USD per million Tokens; a missing bucket is the text price. */
export interface BucketRates {
  cacheRead?: number;
  cacheWrite?: number;
  output?: number;
}

/**
 * A row's prices: the three text prices in USD per million Tokens, optional per-modality
 * overrides, and the per-call price of a billed tool call (USD per call).
 */
export interface UsageRates {
  cacheRead: number;
  cacheWrite: number;
  output: number;
  image?: BucketRates;
  video?: BucketRates;
  audio?: BucketRates;
  tool?: { output?: number };
}

/** The buckets one priced quantity holds: the sums, and their breakdown when not all text. */
export interface UsageCounts {
  cacheRead: number;
  cacheWrite: number;
  output: number;
  modalities?: TokenModalities;
}

/** A cost kept bucket by bucket, in USD; a tool call's cost is in `output`. */
export interface UsageCostParts {
  cacheRead: number;
  cacheWrite: number;
  output: number;
}

export type UsageBucket = keyof UsageCostParts;

const SNAKE: Record<UsageBucket, keyof TokenModalities> = {
  cacheRead: "cache_read",
  cacheWrite: "cache_write",
  output: "output",
};

const TOKEN_KINDS: readonly Exclude<TokenModality, "tool">[] = ["text", "image", "video", "audio"];

/** The price of one Token of `m` in `bucket`, USD per million: the modality's own, else text. */
export function rateOf(
  rates: UsageRates,
  bucket: UsageBucket,
  m: Exclude<TokenModality, "tool">,
): number {
  if (m === "text") return rates[bucket];
  return rates[m]?.[bucket] ?? rates[bucket];
}

/** The per-call price of a billed tool call, USD; 0 when the row names none. */
export function toolRateOf(rates: UsageRates): number {
  return rates.tool?.output ?? 0;
}

/** The Tokens of `m` in `bucket`: the breakdown's, or — with none — the sum as text. */
function countOf(
  counts: UsageCounts,
  bucket: UsageBucket,
  m: Exclude<TokenModality, "tool">,
): number {
  const split = counts.modalities?.[SNAKE[bucket]];
  if (split === undefined) return m === "text" ? counts[bucket] : 0;
  return split[m];
}

/** One bucket's Tokens at their prices, before the division by a million. */
function bucketTokenCost(counts: UsageCounts, rates: UsageRates, bucket: UsageBucket): number {
  let sum = 0;
  for (const m of TOKEN_KINDS) sum += countOf(counts, bucket, m) * rateOf(rates, bucket, m);
  return sum;
}

function toolCost(counts: UsageCounts, rates: UsageRates): number {
  const calls = counts.modalities?.output.tool ?? 0;
  return calls === 0 ? 0 : calls * toolRateOf(rates);
}

/** What `counts` cost at `rates`, in USD. */
export function usageCostUsd(counts: UsageCounts, rates: UsageRates): number {
  return (
    (bucketTokenCost(counts, rates, "cacheRead") +
      bucketTokenCost(counts, rates, "cacheWrite") +
      bucketTokenCost(counts, rates, "output")) /
      1e6 +
    toolCost(counts, rates)
  );
}

/** {@link usageCostUsd} kept bucket by bucket; the parts add up to it. */
export function usageCostParts(counts: UsageCounts, rates: UsageRates): UsageCostParts {
  return {
    cacheRead: bucketTokenCost(counts, rates, "cacheRead") / 1e6,
    cacheWrite: bucketTokenCost(counts, rates, "cacheWrite") / 1e6,
    output: bucketTokenCost(counts, rates, "output") / 1e6 + toolCost(counts, rates),
  };
}

/**
 * Every price of a row put through `f` — a promotion or an off-peak tier takes its fraction off
 * the whole table, text, modality and per-call prices alike.
 */
export function mapRates(rates: UsageRates, f: (v: number) => number): UsageRates {
  const out: UsageRates = {
    cacheRead: f(rates.cacheRead),
    cacheWrite: f(rates.cacheWrite),
    output: f(rates.output),
  };
  for (const m of PRICED_MODALITIES) {
    const r = rates[m];
    if (r === undefined) continue;
    const mapped: BucketRates = {};
    if (r.cacheRead !== undefined) mapped.cacheRead = f(r.cacheRead);
    if (r.cacheWrite !== undefined) mapped.cacheWrite = f(r.cacheWrite);
    if (r.output !== undefined) mapped.output = f(r.output);
    out[m] = mapped;
  }
  if (rates.tool?.output !== undefined) out.tool = { output: f(rates.tool.output) };
  return out;
}

/** Whether two price tables state the same prices (an empty modality table states none). */
export function sameRates(a: UsageRates, b: UsageRates): boolean {
  if (a.cacheRead !== b.cacheRead || a.cacheWrite !== b.cacheWrite || a.output !== b.output) {
    return false;
  }
  for (const m of PRICED_MODALITIES) {
    const x = a[m] ?? {};
    const y = b[m] ?? {};
    if (x.cacheRead !== y.cacheRead || x.cacheWrite !== y.cacheWrite || x.output !== y.output) {
      return false;
    }
  }
  return a.tool?.output === b.tool?.output;
}

/** Whether a row prices anything above zero, modality and per-call prices included. */
export function hasNonZeroRate(rates: UsageRates): boolean {
  let any = rates.cacheRead !== 0 || rates.cacheWrite !== 0 || rates.output !== 0;
  mapRates(rates, (v) => {
    if (v !== 0) any = true;
    return v;
  });
  return any;
}
