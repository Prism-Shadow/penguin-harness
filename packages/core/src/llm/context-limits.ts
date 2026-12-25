/**
 * Window-derived request limits (issue #218) — pure arithmetic shared by the per-request
 * output-token clamp (GenerativeModel) and the compaction-threshold derivation (Agent,
 * server context reports, and Web gauges).
 *
 * The problem both solve: a model entry's `max_tokens` and the Agent's
 * `compaction.max_context_length` are fixed numbers, while the space they must fit into is
 * the model's `context_window` minus whatever the input already occupies. Small-window
 * models (a local vLLM with `--max-model-len 32768`, say) reject any request whose
 * `input + max_tokens` exceeds the window with a non-retryable 400, even on the first
 * request. Compute limits per request without rewriting stored configuration.
 *
 * An Agent that sets no `compaction.max_context_length` has an automatic threshold,
 * `min(DEFAULT_MAX_CONTEXT_LENGTH, W − compactionReserve(W))` for the running model's window
 * `W`; a positive value is a manual threshold under the same cap.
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
 */
export const DEFAULT_CONTEXT_WINDOW = 128000;

/**
 * Upper bound of the automatic compaction threshold: an Agent that sets no
 * `compaction.max_context_length` compacts at `min(DEFAULT_MAX_CONTEXT_LENGTH, W −
 * compactionReserve(W))` for the window `W` of the model serving its running context. Newly
 * created Agents no longer store this number; an Agent whose config still carries it (the
 * former seed) reads it as a manual threshold, which resolves to the same value.
 *
 * Not {@link DEFAULT_CONTEXT_WINDOW} — a separate number on the same axis. Lives beside the
 * derivation so the web app's composer ring draws against the same rule without re-deriving it.
 */
export const DEFAULT_MAX_CONTEXT_LENGTH = 256000;

/**
 * How a Session's context-size compaction threshold was resolved:
 * - `automatic`: `compaction.max_context_length` is unset; derived from the active model's window.
 * - `manual`: `compaction.max_context_length` is a positive integer; capped at `W - reserve(W)`.
 * - `disabled`: `compaction.max_context_length` is non-positive (`<= 0`).
 */
export type CompactionThresholdMode = "automatic" | "manual" | "disabled";

export interface ResolvedCompactionThreshold {
  mode: CompactionThresholdMode;
  /** Resolved integer token threshold when enabled, or `null` when `disabled`. */
  threshold: number | null;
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
 * compaction fire at 24576 instead of never — the automatic threshold's upper bound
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
 * non-positive, or implausibly small — is `undefined` ("unconfigured"), and both the output
 * clamp and the compaction derivation then fall back to {@link DEFAULT_CONTEXT_WINDOW}.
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
 * Resolves both the compaction threshold mode (`automatic`, `manual`, or `disabled`) and the
 * integer token threshold for a Session's active model window `W` (an unusable window derives
 * from {@link DEFAULT_CONTEXT_WINDOW}):
 * - `configured <= 0`: `disabled` (`threshold: null`);
 * - `configured > 0`: `manual` (`min(floor(configured), W - reserve(W))`);
 * - `configured` unset (`undefined` or `null`): `automatic`
 *   (`min(DEFAULT_MAX_CONTEXT_LENGTH, W - reserve(W))`).
 */
export function resolveCompactionThreshold(
  configured: number | null | undefined,
  contextWindow: unknown,
): ResolvedCompactionThreshold {
  if (typeof configured === "number" && !Number.isNaN(configured) && configured <= 0) {
    return { mode: "disabled", threshold: null };
  }
  const window = resolveContextWindow(contextWindow) ?? DEFAULT_CONTEXT_WINDOW;
  const cap = window - compactionReserve(window);
  if (typeof configured === "number" && Number.isFinite(configured) && configured > 0) {
    return { mode: "manual", threshold: Math.min(Math.max(1, Math.floor(configured)), cap) };
  }
  return { mode: "automatic", threshold: Math.min(DEFAULT_MAX_CONTEXT_LENGTH, cap) };
}

/**
 * Effective compaction threshold for the engine's `context` trigger: returns a non-positive
 * `configured` value verbatim (compaction disabled), or the resolved positive integer token
 * threshold from {@link resolveCompactionThreshold} when automatic or manual.
 */
export function effectiveMaxContextLength(
  configured: number | null | undefined,
  contextWindow: unknown,
): number {
  if (typeof configured === "number" && !Number.isNaN(configured) && configured <= 0) {
    return configured;
  }
  return resolveCompactionThreshold(configured, contextWindow).threshold!;
}
