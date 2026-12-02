/**
 * Pure four-bucket and prompt-tiered model pricing types, validation, and rate resolution
 * (PRFC-0041). Imports nothing from Node so both server and browser bundles can share one set
 * of rules.
 */

/**
 * A prompt-length surcharge tier on a Model's pricing (`[[models.pricing.tiers]]` or inline):
 * when a single LLM attempt's total prompt volume `(input ?? 0) + cache_read + cache_write`
 * strictly exceeds `above_prompt_tokens`, the entire attempt is billed at this tier's rates
 * instead of the base rates (the last matching tier in ascending order wins).
 */
export interface ModelPricingTier {
  /** Strictly positive integer prompt-token threshold (`promptTokens > above_prompt_tokens`). */
  above_prompt_tokens: number;
  input: number;
  cache_read: number;
  /** Optional cache-write rate; when omitted, effective `cache_write` inherits this tier's `input`. */
  cache_write?: number;
  output: number;
}

/**
 * Pricing for a single Model, in USD per million tokens across four buckets plus optional
 * prompt-length surcharge tiers.
 * Docs: /docs/configuration § "Project config".
 */
export interface ModelPricing {
  /** Pricing unit tag; currently only `usd_per_mtok` (USD per million tokens). */
  unit: "usd_per_mtok";
  /**
   * Plain uncached input price. Explicit on all four-bucket entries (and required whenever
   * `tiers` is declared); optional only so legacy three-bucket `.project_config.toml` entries
   * keep loading on read without rewriting files on disk (their effective `input` rate falls back
   * to `cache_write`).
   */
  input?: number;
  cache_read: number;
  /**
   * Cache-creation price. Optional on four-bucket entries: when `input` is present and
   * `cache_write` is omitted, effective `cache_write` inherits `input` (including after later
   * edits to `input`). Always present on legacy three-bucket entries normalized on read.
   */
  cache_write?: number;
  output: number;
  /** Optional ascending prompt-length rate overrides (`above_prompt_tokens` strictly increasing). */
  tiers?: ModelPricingTier[];
}

/** Resolved four-bucket rates (USD per million tokens) for one attempt. */
export interface ResolvedPricingRates {
  input: number;
  cache_read: number;
  cache_write: number;
  output: number;
}

/** Rounds a discounted or currency-converted rate to 6 decimal places so float noise never leaks. */
export function roundPricingRate(rate: number): number {
  return Math.round(rate * 1e6) / 1e6;
}

/** Scales resolved four-bucket rates by `kept` (`(1 - offPeak) * (1 - promotion)`), rounded to 6 decimals. */
export function scalePricingRates(rates: ResolvedPricingRates, kept: number): ResolvedPricingRates {
  if (kept === 1) return rates;
  return {
    input: roundPricingRate(rates.input * kept),
    cache_read: roundPricingRate(rates.cache_read * kept),
    cache_write: roundPricingRate(rates.cache_write * kept),
    output: roundPricingRate(rates.output * kept),
  };
}

/**
 * Resolves the effective four-bucket rates of `pricing` for a single request attempt with
 * `promptTokens = (input ?? 0) + cache_read + cache_write`:
 * 1. Walks `tiers` in ascending `above_prompt_tokens` order and picks the last tier with
 *    `promptTokens > tier.above_prompt_tokens`, or the base rates when none matches.
 * 2. Resolves an omitted `cache_write` to that tier's `input`, and on a legacy `input`-less
 *    base entry resolves `input` to `cache_write ?? 0`.
 */
export function resolveModelPricingRates(
  pricing: ModelPricing,
  promptTokens = 0,
): ResolvedPricingRates {
  let matched: ModelPricingTier | undefined;
  if (pricing.tiers !== undefined) {
    for (const tier of pricing.tiers) {
      if (promptTokens > tier.above_prompt_tokens) {
        matched = tier;
      }
    }
  }
  if (matched !== undefined) {
    return {
      input: matched.input,
      cache_read: matched.cache_read,
      cache_write: matched.cache_write ?? matched.input,
      output: matched.output,
    };
  }
  const baseInput = pricing.input ?? pricing.cache_write ?? 0;
  const baseCacheWrite = pricing.cache_write ?? pricing.input ?? 0;
  return {
    input: baseInput,
    cache_read: pricing.cache_read,
    cache_write: baseCacheWrite,
    output: pricing.output,
  };
}

/**
 * Whether `pricing` represents a genuinely free ($0) model: every effective rate bucket across
 * the base pricing AND all declared `tiers` is `0`.
 */
export function isZeroModelPricing(pricing: ModelPricing): boolean {
  const base = resolveModelPricingRates(pricing, 0);
  if (base.input !== 0 || base.cache_read !== 0 || base.cache_write !== 0 || base.output !== 0) {
    return false;
  }
  for (const tier of pricing.tiers ?? []) {
    const cw = tier.cache_write ?? tier.input;
    if (tier.input !== 0 || tier.cache_read !== 0 || cw !== 0 || tier.output !== 0) {
      return false;
    }
  }
  return true;
}

/** Deep-copies a `ModelPricing` (including `tiers` and omitted `cache_write`). */
export function cloneModelPricing(pricing: ModelPricing): ModelPricing {
  return {
    unit: pricing.unit,
    ...(pricing.input !== undefined ? { input: pricing.input } : {}),
    cache_read: pricing.cache_read,
    ...(pricing.cache_write !== undefined ? { cache_write: pricing.cache_write } : {}),
    output: pricing.output,
    ...(pricing.tiers !== undefined && pricing.tiers.length > 0
      ? {
          tiers: pricing.tiers.map((t) => ({
            above_prompt_tokens: t.above_prompt_tokens,
            input: t.input,
            cache_read: t.cache_read,
            ...(t.cache_write !== undefined ? { cache_write: t.cache_write } : {}),
            output: t.output,
          })),
        }
      : {}),
  };
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === "object" && !Array.isArray(v) && !(v instanceof Date);
}

function assertNonNegativeFinite(where: string, field: string, value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    throw new Error(`${where}: ${field} must be a finite number >= 0.`);
  }
  return value;
}

/**
 * Validates and normalizes a model's `pricing` table on read or write (copied, never mutating
 * the caller's object in place):
 * - Every present rate field must be a finite number >= 0, and at least one numeric rate field
 *   must be present on `pricing`.
 * - Entries declaring `tiers` must carry explicit base `input`, `cache_read`, and `output` rates,
 *   and non-empty `tiers` must list strictly increasing positive integer `above_prompt_tokens`
 *   values with finite >= 0 `input`, `cache_read`, `output`, and optional `cache_write`.
 * - When `input` is present on a four-bucket entry, an omitted `cache_write` stays omitted so
 *   later edits to `input` continue to inherit into `cache_write`.
 *
 * Legacy three-bucket `.project_config.toml` tolerance (PRFC-0041):
 * - When `input` is omitted on an existing entry without `tiers`, missing legacy buckets read as
 *   `0` and `input` remains omitted on disk so `resolveModelPricingRates` falls back to
 *   `cache_write ?? 0` (preserving single-field `output`-only configs as `input = 0`).
 * - Lifetime & removal: stays until an owner-designated major configuration baseline retires
 *   pre-PRFC-0041 three-bucket `[models.pricing]` files (owner release-planning call per
 *   PRFC-0041). Whoever cuts that baseline requires `pricing.input` unconditionally here, makes
 *   `ModelPricing.input` non-optional, drops the `pricing.input ?? pricing.cache_write` fallback
 *   in `resolveModelPricingRates`, and updates the legacy TOML tests in `packages/core/test/state.test.ts`.
 */
export function parseModelPricing(where: string, raw: unknown): ModelPricing | undefined {
  if (raw === undefined) return undefined;
  if (!isPlainObject(raw)) {
    throw new Error(`${where}: pricing must be a table.`);
  }
  if (raw.unit !== undefined && raw.unit !== "usd_per_mtok") {
    throw new Error(`${where}: pricing.unit must be "usd_per_mtok".`);
  }

  const input =
    raw.input !== undefined
      ? assertNonNegativeFinite(where, "pricing.input", raw.input)
      : undefined;
  const cacheRead =
    raw.cache_read !== undefined
      ? assertNonNegativeFinite(where, "pricing.cache_read", raw.cache_read)
      : undefined;
  const cacheWrite =
    raw.cache_write !== undefined
      ? assertNonNegativeFinite(where, "pricing.cache_write", raw.cache_write)
      : undefined;
  const output =
    raw.output !== undefined
      ? assertNonNegativeFinite(where, "pricing.output", raw.output)
      : undefined;

  if (
    input === undefined &&
    cacheRead === undefined &&
    cacheWrite === undefined &&
    output === undefined
  ) {
    throw new Error(`${where}: pricing must declare at least one numeric rate field.`);
  }

  let tiers: ModelPricingTier[] | undefined;
  if (raw.tiers !== undefined) {
    if (!Array.isArray(raw.tiers)) {
      throw new Error(`${where}: pricing.tiers must be an array.`);
    }
    if (input === undefined || cacheRead === undefined || output === undefined) {
      throw new Error(
        `${where}: pricing declaring tiers must carry explicit base input, cache_read, and output rates.`,
      );
    }
    let prevThreshold = 0;
    const parsedTiers: ModelPricingTier[] = [];
    for (let i = 0; i < raw.tiers.length; i++) {
      const item = raw.tiers[i];
      const tierWhere = `${where} pricing.tiers[${i}]`;
      if (!isPlainObject(item)) {
        throw new Error(`${tierWhere} must be a table.`);
      }
      const threshold = item.above_prompt_tokens;
      if (typeof threshold !== "number" || !Number.isInteger(threshold) || threshold <= 0) {
        throw new Error(`${tierWhere}.above_prompt_tokens must be a positive integer.`);
      }
      if (threshold <= prevThreshold) {
        throw new Error(
          `${tierWhere}.above_prompt_tokens must be strictly increasing (${threshold} <= ${prevThreshold}).`,
        );
      }
      prevThreshold = threshold;
      const tierInput = assertNonNegativeFinite(tierWhere, "input", item.input);
      const tierCacheRead = assertNonNegativeFinite(tierWhere, "cache_read", item.cache_read);
      const tierCacheWrite =
        item.cache_write !== undefined
          ? assertNonNegativeFinite(tierWhere, "cache_write", item.cache_write)
          : undefined;
      const tierOutput = assertNonNegativeFinite(tierWhere, "output", item.output);
      parsedTiers.push({
        above_prompt_tokens: threshold,
        input: tierInput,
        cache_read: tierCacheRead,
        ...(tierCacheWrite !== undefined ? { cache_write: tierCacheWrite } : {}),
        output: tierOutput,
      });
    }
    if (parsedTiers.length > 0) {
      tiers = parsedTiers;
    }
  }

  if (input !== undefined) {
    return {
      unit: "usd_per_mtok",
      input,
      cache_read: cacheRead ?? 0,
      ...(cacheWrite !== undefined ? { cache_write: cacheWrite } : {}),
      output: output ?? 0,
      ...(tiers !== undefined ? { tiers } : {}),
    };
  }

  // Legacy three-bucket entry (`input` omitted, no `tiers`): keep `cache_write` present only when
  // authored so single-field `output`-only configs still inherit `input` on a later `--price-input` edit.
  return {
    unit: "usd_per_mtok",
    cache_read: cacheRead ?? 0,
    ...(cacheWrite !== undefined ? { cache_write: cacheWrite } : {}),
    output: output ?? 0,
  };
}
