/**
 * Window-derived request limits (issue #218) — pure arithmetic shared by the per-request
 * output-token clamp (GenerativeModel) and the compaction-threshold derivation (Agent).
 *
 * The problem both solve: a model entry's `max_tokens` and the Agent's
 * `compaction.max_context_length` are fixed numbers, while the space they must fit into is
 * the model's `context_window` minus whatever the input already occupies. Small-window
 * models (a local vLLM with `--max-model-len 32768`, say) reject any request whose
 * `input + max_tokens` exceeds the window with a non-retryable 400, even on the first
 * request. Compute limits per request without rewriting stored configuration.
 *
 * `OUTPUT_SAFETY_MARGIN` is the tunable of the per-request margin: the output floor is derived
 * from it (PR #235 review), so the floor cannot drift above the margin. The compaction room
 * under the window ({@link compactionReserve}) is its own fact, as are
 * `DEFAULT_CONTEXT_WINDOW`, `DEFAULT_MAX_CONTEXT_LENGTH` and `IMAGE_TOKEN_ESTIMATE`.
 *
 * Thinking-level interaction (considered, out of scope): on a high-reasoning session a
 * small derived cap can be consumed by thinking tokens before any visible answer, ending
 * the request as length -> failed. The arithmetic has no notion of the thinking level;
 * the compaction threshold firing the reserve below the window keeps caps from staying
 * small for long, which bounds the exposure.
 */
import type { AmspRecord } from "@prismshadow/amsp/records";

/**
 * Assumed context window when a model entry has no usable `context_window` configured.
 * Mirrors the web app's display default (`packages/web/src/lib/context.ts`,
 * `DEFAULT_CONTEXT_WINDOW`) so every consumer of an unknown window reasons from the same
 * number. Both derivations reason from it when the entry has no usable window: the
 * compaction threshold and the per-request output clamp (see effectiveMaxOutputTokens).
 * Models with a *smaller* real window still need `context_window` set on their entry —
 * no derivation can protect a window it doesn't know about.
 *
 * Not {@link DEFAULT_MAX_CONTEXT_LENGTH}, the compaction-threshold default below — a separate
 * number that happens to concern the same axis. The seeded threshold sits above this
 * assumption, so an entry without a usable `context_window` effectively compacts at
 * `DEFAULT_CONTEXT_WINDOW − compactionReserve(DEFAULT_CONTEXT_WINDOW)` (112000).
 */
export const DEFAULT_CONTEXT_WINDOW = 128000;

/**
 * Seeded `compaction.max_context_length`: the context-token threshold newly created Agents
 * start with, and the value {@link effectiveMaxContextLength}'s callers substitute for an Agent
 * whose config carries none. Set high on purpose, because the model's own `context_window` is
 * the backstop: the effective threshold is the smaller of this value and the window minus
 * {@link compactionReserve}, taken at use. A window with no room for this value plus that
 * reserve therefore decides the trigger point, so a small-window model still compacts inside
 * its window rather than never; on a roomier window (288768 tokens and up) this value is what
 * fires. A model entry with no usable `context_window` falls back to
 * {@link DEFAULT_CONTEXT_WINDOW}, which is a different number from this one and must not be
 * conflated with it.
 *
 * Lives beside the derivation rather than with the rest of the seeded config, so that both
 * halves of the threshold rule — the default and the cap applied to it — reach a browser
 * bundle through one dependency-free module: the web app draws the composer's context ring
 * against this same effective threshold and must not re-derive either number.
 *
 * Persisted per-agent in system_config.yaml — existing agents keep their stored value.
 */
export const DEFAULT_MAX_CONTEXT_LENGTH = 256000;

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
 * Resolves a model entry's `context_window` to a usable number: a finite number at or
 * above {@link MIN_USABLE_CONTEXT_WINDOW} wins; anything else — unset, non-numeric,
 * non-positive, or implausibly small — is `undefined` ("unconfigured"), and both the output
 * clamp and the compaction derivation then fall back to {@link DEFAULT_CONTEXT_WINDOW}.
 */
export function resolveContextWindow(contextWindow: unknown): number | undefined {
  return typeof contextWindow === "number" &&
    Number.isFinite(contextWindow) &&
    contextWindow >= MIN_USABLE_CONTEXT_WINDOW
    ? contextWindow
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
 * timestamps and provider signatures (covering user text, tool outputs and tool calls uniformly; the JSON syntax counted along the way is a small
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
    // Signatures and encrypted reasoning are opaque to the model: a provider counts the thinking
    // they stand for, not their characters, which can be many times as many.
    const p = { ...msg.payload } as typeof msg.payload & { fidelity?: unknown };
    delete p.fidelity;
    if ("type" in p && (p.type === "image_url" || p.type === "inline_data")) {
      total += IMAGE_TOKEN_ESTIMATE;
    } else if ("started_at" in p && (p.type === "thinking" || p.type === "tool_call")) {
      // The first fragment's timestamp belongs to Trace playback. Tool arguments may carry
      // their own and are part of the request.
      const { started_at, ...content } = p;
      total += approximateTokens(JSON.stringify(content));
    } else if ("images" in p && Array.isArray(p.images)) {
      const { images, ...rest } = p;
      total += images.length * IMAGE_TOKEN_ESTIMATE + approximateTokens(JSON.stringify(rest));
    } else {
      total += approximateTokens(JSON.stringify(p));
    }
  }
  return total;
}

/**
 * Effective output-token cap for one request: the smallest of three ceilings —
 * `min(configured max_tokens, the model's own output cap, max(window − estimated input −
 * OUTPUT_SAFETY_MARGIN, MIN_OUTPUT_TOKENS))`. Each term only ever *lowers* the cap: the floor
 * applies to the window term alone, so a configured cap already below it (a pinned meta
 * budget) comes back verbatim, and so does one under the model's own cap.
 *
 * `undefined` when no positive cap is configured — the "no explicit cap" contract (`-1` /
 * unset) is preserved: the key stays off the wire and the provider's own default applies
 * (which is bounded by the model's limit and, on OpenAI-compatible servers, vLLM included,
 * by the remaining window).
 *
 * `modelOutputCap` is the provider's limit on output tokens as the model entry records it
 * (`max_output_tokens`, written by the catalog or a Penguin Go delivery); unset, non-numeric
 * or non-positive, it takes no part. Core knows no model: the number only ever comes from the
 * entry.
 *
 * With no usable `contextWindow` the window term derives from {@link DEFAULT_CONTEXT_WINDOW}
 * even when the configured cap fills the entire assumed window. Sending such a cap
 * verbatim would make every request to a smaller-window model a
 * non-retryable 400; bounded by the assumption, the cost is that a large-window model whose
 * entry omits `context_window`, with compaction disabled, has its outputs narrowed as the
 * context nears the assumed mark. With compaction on it never gets there: the threshold
 * derives from the same assumption and fires {@link compactionReserve} below it.
 */
export function effectiveMaxOutputTokens(
  configured: number | undefined,
  contextWindow: number | undefined,
  estimatedInputTokens: number,
  modelOutputCap?: number,
): number | undefined {
  if (configured === undefined || configured <= 0) return undefined;
  // A hand-edited file can hold anything: only a finite positive number takes part.
  const ceiling =
    typeof modelOutputCap === "number" && Number.isFinite(modelOutputCap) && modelOutputCap > 0
      ? Math.min(configured, modelOutputCap)
      : configured;
  const window = contextWindow ?? DEFAULT_CONTEXT_WINDOW;
  const remaining = window - estimatedInputTokens - OUTPUT_SAFETY_MARGIN;
  return Math.min(ceiling, Math.max(remaining, MIN_OUTPUT_TOKENS));
}

/**
 * Effective compaction threshold: the configured `compaction.max_context_length` capped at
 * `context_window − compactionReserve(context_window)` — the threshold must stay below the
 * hard window limit by enough to fit the compaction itself, otherwise small-window models get
 * rejected by the provider (a non-retryable 400) before compaction even triggers, or their
 * summary is clamped to a stub. An unconfigured window (unset, or below
 * {@link MIN_USABLE_CONTEXT_WINDOW}) derives from {@link DEFAULT_CONTEXT_WINDOW}, as the
 * output clamp does: a threshold derived from the assumption is harmless-to-helpful — it
 * only makes compaction fire by the assumed mark. Not clamped when `<=0` (compaction
 * disabled — the value keeps its "off" meaning); with every usable window at least
 * `MIN_USABLE_CONTEXT_WINDOW`, the derived threshold is always positive and can never
 * silently flip into the "disabled" contract.
 */
export function effectiveMaxContextLength(configured: number, contextWindow: unknown): number {
  if (configured <= 0) return configured;
  const window = resolveContextWindow(contextWindow) ?? DEFAULT_CONTEXT_WINDOW;
  return Math.min(configured, window - compactionReserve(window));
}

export type CompactionThresholdMode = "automatic" | "manual" | "disabled";

export interface ResolvedCompactionThreshold {
  mode: CompactionThresholdMode;
  /** Effective compaction trigger in tokens when enabled, or `null` when `disabled`. */
  threshold: number | null;
  /** Usable integer context window `W` (or assumed `DEFAULT_CONTEXT_WINDOW`). */
  window: number;
}

/**
 * Resolves the effective compaction threshold (PRFC-0045 / PRFC-0046):
 * - `maxContextLength === undefined || maxContextLength === "auto"` -> automatic
 *   `min(DEFAULT_MAX_CONTEXT_LENGTH, W - reserve(W))`
 * - `typeof maxContextLength === "number" && maxContextLength <= 0` -> disabled (`null`)
 * - `typeof maxContextLength === "number" && maxContextLength > 0` -> manual `min(n, W - reserve(W))`
 */
export function resolveCompactionThreshold(
  maxContextLength: number | "auto" | null | undefined,
  contextWindow: unknown,
): ResolvedCompactionThreshold {
  const window = Math.floor(resolveContextWindow(contextWindow) ?? DEFAULT_CONTEXT_WINDOW);
  if (typeof maxContextLength === "number" && maxContextLength <= 0) {
    return { mode: "disabled", threshold: null, window };
  }
  const windowCap = Math.max(1, window - compactionReserve(window));
  if (typeof maxContextLength === "number") {
    return { mode: "manual", threshold: Math.min(Math.floor(maxContextLength), windowCap), window };
  }
  return {
    mode: "automatic",
    threshold: Math.min(DEFAULT_MAX_CONTEXT_LENGTH, windowCap),
    window,
  };
}
