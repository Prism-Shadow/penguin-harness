/**
 * Window- and tier-derived request limits — pure arithmetic shared by the per-request
 * output-token clamp (GenerativeModel) and the compaction-threshold derivation (Agent,
 * server context reports, and Web gauges).
 *
 * Per-request output clamping fits `estimated input + max_tokens` inside `context_window`.
 * Context-size compaction keeps {@link compactionReserve} below the smaller of the model's
 * usable `context_window` and its first usable prompt-surcharge boundary when
 * `compaction.max_context_length` is unset, or caps an explicit positive manual threshold
 * at `context_window − compactionReserve(context_window)`. Everything here is derived at use
 * from the configured values; stored config is never rewritten.
 */
import type { AmspRecord } from "@prismshadow/amsp/records";

/**
 * Assumed context window when a model entry has no usable `context_window` configured.
 * Mirrors the web app's display default (`packages/web/src/lib/context.ts`,
 * `DEFAULT_CONTEXT_WINDOW`) so every consumer of an unknown window reasons from the same
 * number. Only the compaction-threshold derivation uses this assumption; the per-request
 * output clamp is disabled without a configured window (see effectiveMaxOutputTokens).
 * Models with a *smaller* real window still need `context_window` set on their entry —
 * no derivation can protect a window it doesn't know about.
 */
export const DEFAULT_CONTEXT_WINDOW = 128000;

/**
 * Automatic compaction ceiling for pre-four-bucket (`input`-less, tier-less) stored model
 * pricing entries.
 *
 * COMPAT (until 1.0, removed by whoever prepares 1.0 once three-bucket `.project_config.toml`
 * pricing entries are retired): legacy three-bucket entries carry no `tiers` metadata, so
 * their automatic threshold keeps the historical `min(256000, W - reserve(W))` cap until the
 * owner edits the row's pricing or runs Restore defaults. Current four-bucket and uncosted
 * entries never consult this number.
 */
export const LEGACY_THREE_BUCKET_MAX_CONTEXT_LENGTH = 256000;

/**
 * @deprecated New Agents omit `compaction.max_context_length` and current model entries derive
 * their automatic threshold from the model's window and pricing tiers; retained as an alias of
 * {@link LEGACY_THREE_BUCKET_MAX_CONTEXT_LENGTH}.
 */
export const DEFAULT_MAX_CONTEXT_LENGTH = LEGACY_THREE_BUCKET_MAX_CONTEXT_LENGTH;

/**
 * How a Session's context-size compaction threshold was resolved:
 * - `automatic`: `compaction.max_context_length` is unset; derived from the active model's
 *   window and raw pricing shape.
 * - `manual`: `compaction.max_context_length` is a positive integer; capped at `W - reserve(W)`.
 * - `disabled`: `compaction.max_context_length` is non-positive (`<= 0`).
 */
export type CompactionThresholdMode = "automatic" | "manual" | "disabled";

export interface ResolvedCompactionThreshold {
  mode: CompactionThresholdMode;
  /** Resolved integer token threshold when enabled, or `null` when `disabled`. */
  threshold: number | null;
}

/** Accepts both TOML snake_case (`ModelPricingTier`) and API DTO camelCase (`ModelPricingTierDto`). */
export interface CompactionPricingTierLike {
  above_prompt_tokens?: number;
  abovePromptTokens?: number;
  input?: number;
  cache_read?: number;
  cacheRead?: number;
  cache_write?: number;
  cacheWrite?: number;
  output?: number;
}

/** Accepts both raw TOML `ModelPricing` and API DTO `ModelPricingDto`. */
export interface CompactionPricingLike {
  input?: number;
  cache_read?: number;
  cacheRead?: number;
  cache_write?: number;
  cacheWrite?: number;
  output?: number;
  tiers?: readonly CompactionPricingTierLike[];
}

/**
 * Smallest `context_window` value taken at face value. Anything below is treated as
 * unconfigured (no real model has a window under 4096; such values are typos or unit
 * mistakes), which routes the derivations to their unconfigured behavior instead of
 * clamping every request into uselessness against a bogus number.
 */
export const MIN_USABLE_CONTEXT_WINDOW = 4096;

/**
 * Safety margin (tokens) kept between `estimated input + output cap` and the window.
 * It absorbs what the estimate cannot see: provider-side chat-template and tool-schema
 * serialization overhead, and the error of the character heuristic on input appended since
 * the last real `token_usage`. 1024 comfortably covers those sources while staying
 * negligible against every real window (>= 8k).
 */
export const OUTPUT_SAFETY_MARGIN = 1024;

/**
 * Floor for the derived output cap: the minimal useful output budget. The clamp never
 * emits a non-positive (or uselessly tiny) `max_tokens` — when the remaining window is
 * smaller than this, compaction should already have fired (its threshold sits
 * {@link compactionReserve} below the window); if it hasn't (compaction disabled, or a
 * misconfigured window), a deterministic small cap is still better than sending a
 * negative/zero cap the provider rejects outright. Derived at half the margin so a
 * floored request still fits inside the window when the input estimate is accurate.
 */
export const MIN_OUTPUT_TOKENS = Math.floor(OUTPUT_SAFETY_MARGIN / 2);

/** Smallest {@link compactionReserve}: what a 64k window or a smaller one keeps under it. */
export const COMPACTION_RESERVE_MIN = 8192;
/** Largest {@link compactionReserve}: what a 256k window or a larger one keeps under it. */
export const COMPACTION_RESERVE_MAX = 32768;

/**
 * Room under the window a compaction needs: the turn's pending outputs, the Prompt, the margin,
 * and output for a sectioned summary and hand-off files rather than the floor (the compaction
 * request runs through the same per-request clamp as any other). On a 32768 window this makes
 * compaction fire at 24576 instead of never — the seeded default threshold
 * ({@link DEFAULT_MAX_CONTEXT_LENGTH}, 256000) sits far outside such a window, so without this cap
 * the window's hard limit would always be hit first.
 */
export function compactionReserve(window: number): number {
  const reserve = Math.min(
    COMPACTION_RESERVE_MAX,
    Math.max(COMPACTION_RESERVE_MIN, Math.floor(window / 8)),
  );
  // Never more than half the window: the smallest usable windows (4096–16384) keep a positive
  // threshold instead of falling into the `<= 0` range that means compaction is off.
  return Math.min(reserve, Math.floor(window / 2));
}

/**
 * Flat allowance for one image input: provider vision token counts vary widely
 * (~100–2000+); counting a data URI's base64 characters instead would overestimate a
 * hundredfold.
 */
const IMAGE_TOKEN_ESTIMATE = 1600;

/**
 * Resolves a model entry's `context_window` to a usable integer: a finite number at or
 * above {@link MIN_USABLE_CONTEXT_WINDOW} is floored; anything else — unset, non-numeric,
 * non-positive, or implausibly small — is `undefined` ("unconfigured"). Callers decide
 * what unconfigured means for them: the output clamp switches itself off, the compaction
 * derivation falls back to {@link DEFAULT_CONTEXT_WINDOW}.
 */
export function resolveContextWindow(contextWindow: unknown): number | undefined {
  return typeof contextWindow === "number" &&
    Number.isFinite(contextWindow) &&
    contextWindow >= MIN_USABLE_CONTEXT_WINDOW
    ? Math.floor(contextWindow)
    : undefined;
}

/**
 * Crude token estimate for a text: ASCII at ~4 characters per token, everything else
 * (CJK etc.) at 1 token per character. Deliberately a character heuristic, not a
 * tokenizer — it only ever feeds derivations that keep {@link OUTPUT_SAFETY_MARGIN} in
 * reserve, and the non-ASCII bucket errs high (safe direction: a high input estimate
 * shrinks the output cap, a low one risks a provider 400).
 */
export function approximateTokens(text: string): number {
  let ascii = 0;
  let wide = 0;
  for (const ch of text) {
    if ((ch.codePointAt(0) ?? 0) < 0x80) ascii += 1;
    else wide += 1;
  }
  return Math.ceil(ascii / 4) + wide;
}

/**
 * Token estimate for a batch of input messages: image content gets a flat allowance,
 * everything else is estimated from its serialized payload excluding Trace-only work
 * timestamps (covering user text, tool outputs and tool calls uniformly; the JSON syntax counted along the way is a small
 * overestimate — the safe direction, and it also stands in for chat-template structure).
 *
 * Images appear in two shapes and both must bypass the character count: as a payload of
 * their own (`image_url` / `inline_data`), and as the `images` array of data URLs riding
 * on a tool output (complete or partial — `read_file` on an image and screenshot-returning tools).
 * Serializing those data URLs would count every base64 character: a 1 MB image would
 * estimate ≈ 262k "tokens" (~163x over) and floor the next request's output cap even on a
 * 128k window (PR #235 review).
 */
export function approximateMessagesTokens(messages: AmspRecord[]): number {
  let total = 0;
  for (const msg of messages) {
    const p = msg.payload;
    if ("type" in p && (p.type === "image_url" || p.type === "inline_data")) {
      total += IMAGE_TOKEN_ESTIMATE;
    } else if ("started_at" in p && (p.type === "thinking" || p.type === "tool_call")) {
      // The first fragment's timestamp belongs to Trace playback. Tool arguments and
      // provider fidelity may carry their own timestamps and are part of the request.
      const { started_at, ...content } = p;
      total += approximateTokens(JSON.stringify(content));
    } else if ("images" in p && Array.isArray(p.images)) {
      const { images, ...rest } = p;
      total += images.length * IMAGE_TOKEN_ESTIMATE + approximateTokens(JSON.stringify(rest));
    } else {
      total += approximateTokens(JSON.stringify(msg.payload));
    }
  }
  return total;
}

/**
 * Effective output-token cap for one request:
 * `min(configured max_tokens, max(context_window − estimated input − OUTPUT_SAFETY_MARGIN,
 * MIN_OUTPUT_TOKENS))` — floor the remaining window, then never exceed the configured cap,
 * so the clamp only ever *lowers* a cap (a configured cap already below the floor, e.g. a
 * pinned meta budget, comes back verbatim).
 *
 * `undefined` when no positive cap is configured — the "no explicit cap" contract (`-1` /
 * unset) is preserved: the key stays off the wire and the provider's own default applies
 * (OpenAI-compatible servers, vLLM included, then bound the output by the remaining window
 * themselves). With no usable `contextWindow` the configured cap is returned unchanged:
 * a hard per-request clamp must not be derived from an assumption — a large-window model
 * whose entry simply omits `context_window` would otherwise get its outputs floored past
 * the assumed mark when compaction is disabled (PR #235 review). For big-window models the
 * subtraction stays far above the configured cap, so `min` returns it unchanged — a no-op
 * in practice.
 */
export function effectiveMaxOutputTokens(
  configured: number | undefined,
  contextWindow: number | undefined,
  estimatedInputTokens: number,
): number | undefined {
  if (configured === undefined || configured <= 0) return undefined;
  if (contextWindow === undefined) return configured;
  const remaining = contextWindow - estimatedInputTokens - OUTPUT_SAFETY_MARGIN;
  return Math.min(configured, Math.max(remaining, MIN_OUTPUT_TOKENS));
}

function nonNegativeRate(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : undefined;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/**
 * Classifies a model entry's raw `pricing` shape before read-time `input <- cache_write`
 * normalization:
 * - `legacy-three-bucket`: `pricing` is present, omits `input`, declares no `tiers`, and
 *   carries at least one legacy prompt bucket (`cache_read` or `cache_write`).
 * - `current`: `pricing` is absent, output-only, or declares `input` / `tiers`. When `tiers`
 *   are present, `firstSurchargeBoundary` is the smallest integer `above_prompt_tokens >= 4096`
 *   whose tier raises at least one bucket rate strictly above the base rates.
 */
function classifyCompactionPricing(pricing: unknown): {
  kind: "legacy-three-bucket" | "current";
  firstSurchargeBoundary: number | undefined;
} {
  if (!isPlainRecord(pricing)) {
    return { kind: "current", firstSurchargeBoundary: undefined };
  }
  const input = nonNegativeRate(pricing.input);
  const cacheRead = nonNegativeRate(pricing.cache_read ?? pricing.cacheRead);
  const cacheWrite = nonNegativeRate(pricing.cache_write ?? pricing.cacheWrite);
  const output = nonNegativeRate(pricing.output);
  const rawTiers = pricing.tiers;

  const hasTiers = Array.isArray(rawTiers) && rawTiers.length > 0;
  if (
    pricing.input === undefined &&
    !hasTiers &&
    (cacheRead !== undefined || cacheWrite !== undefined)
  ) {
    return { kind: "legacy-three-bucket", firstSurchargeBoundary: undefined };
  }

  if (!hasTiers) {
    return { kind: "current", firstSurchargeBoundary: undefined };
  }

  const baseInput = input ?? cacheWrite ?? 0;
  const baseCacheRead = cacheRead ?? 0;
  const baseCacheWrite = cacheWrite ?? baseInput;
  const baseOutput = output ?? 0;

  let firstSurchargeBoundary: number | undefined;
  for (const item of rawTiers) {
    if (!isPlainRecord(item)) continue;
    const rawAbove = item.above_prompt_tokens ?? item.abovePromptTokens;
    if (
      typeof rawAbove !== "number" ||
      !Number.isInteger(rawAbove) ||
      rawAbove < MIN_USABLE_CONTEXT_WINDOW
    ) {
      continue;
    }
    const rawTierInput = item.input;
    const rawTierCacheRead = item.cache_read ?? item.cacheRead;
    const rawTierCacheWrite = item.cache_write ?? item.cacheWrite;
    const rawTierOutput = item.output;
    if (
      (rawTierInput !== undefined && nonNegativeRate(rawTierInput) === undefined) ||
      (rawTierCacheRead !== undefined && nonNegativeRate(rawTierCacheRead) === undefined) ||
      (rawTierCacheWrite !== undefined && nonNegativeRate(rawTierCacheWrite) === undefined) ||
      (rawTierOutput !== undefined && nonNegativeRate(rawTierOutput) === undefined)
    ) {
      continue;
    }
    const tierInput = nonNegativeRate(rawTierInput);
    const tierCacheRead = nonNegativeRate(rawTierCacheRead);
    const tierCacheWrite = nonNegativeRate(rawTierCacheWrite);
    const tierOutput = nonNegativeRate(rawTierOutput);
    if (
      tierInput === undefined &&
      tierCacheRead === undefined &&
      tierCacheWrite === undefined &&
      tierOutput === undefined
    ) {
      continue;
    }
    const effInput = tierInput ?? baseInput;
    const effCacheRead = tierCacheRead ?? baseCacheRead;
    const effCacheWrite = tierCacheWrite ?? tierInput ?? baseCacheWrite;
    const effOutput = tierOutput ?? baseOutput;
    if (
      effInput > baseInput ||
      effCacheRead > baseCacheRead ||
      effCacheWrite > baseCacheWrite ||
      effOutput > baseOutput
    ) {
      firstSurchargeBoundary =
        firstSurchargeBoundary === undefined
          ? rawAbove
          : Math.min(firstSurchargeBoundary, rawAbove);
    }
  }
  return { kind: "current", firstSurchargeBoundary };
}

/**
 * Stable cache key fragment for the pricing facts that can move a Session's automatic
 * compaction threshold (`legacy-three-bucket` vs `current`, and the first usable surcharge
 * boundary when present).
 */
export function compactionPricingKey(pricing: unknown): string {
  const classified = classifyCompactionPricing(pricing);
  return classified.kind === "legacy-three-bucket"
    ? "legacy3"
    : `current:${classified.firstSurchargeBoundary ?? "flat"}`;
}

/**
 * Resolves both the compaction threshold mode (`automatic`, `manual`, or `disabled`) and the
 * integer token threshold for a Session's active model:
 * - `configured <= 0`: `disabled` (`threshold: null`);
 * - `configured > 0`: `manual` (`min(floor(configured), W - reserve(W))`);
 * - `configured` unset (`undefined` or `null`): `automatic` — `min(256000, W - reserve(W))` on
 *   a legacy three-bucket pricing entry, else `ceiling - reserve(ceiling)` where `ceiling` is
 *   the smaller of `W` and the first usable surcharge boundary `T >= 4096`.
 */
export function resolveCompactionThreshold(
  configured: number | null | undefined,
  contextWindow: unknown,
  pricing?: unknown,
): ResolvedCompactionThreshold {
  if (typeof configured === "number" && !Number.isNaN(configured) && configured <= 0) {
    return { mode: "disabled", threshold: null };
  }
  const window = resolveContextWindow(contextWindow) ?? DEFAULT_CONTEXT_WINDOW;
  if (typeof configured === "number" && Number.isFinite(configured) && configured > 0) {
    return {
      mode: "manual",
      threshold: Math.min(Math.max(1, Math.floor(configured)), window - compactionReserve(window)),
    };
  }
  const classified = classifyCompactionPricing(pricing);
  if (classified.kind === "legacy-three-bucket") {
    return {
      mode: "automatic",
      threshold: Math.min(
        LEGACY_THREE_BUCKET_MAX_CONTEXT_LENGTH,
        window - compactionReserve(window),
      ),
    };
  }
  const ceiling =
    classified.firstSurchargeBoundary !== undefined
      ? Math.min(window, classified.firstSurchargeBoundary)
      : window;
  return {
    mode: "automatic",
    threshold: ceiling - compactionReserve(ceiling),
  };
}

/**
 * Effective compaction threshold for the engine's `context` trigger: returns a non-positive
 * `configured` value verbatim (compaction disabled), or the resolved positive integer token
 * threshold from {@link resolveCompactionThreshold} when automatic or manual.
 */
export function effectiveMaxContextLength(
  configured: number | null | undefined,
  contextWindow: unknown,
  pricing?: unknown,
): number {
  if (typeof configured === "number" && !Number.isNaN(configured) && configured <= 0) {
    return configured;
  }
  return resolveCompactionThreshold(configured, contextWindow, pricing).threshold!;
}
