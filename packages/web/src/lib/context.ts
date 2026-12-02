/**
 * Context window resolution and the basis the composer's context ring fills against.
 *
 * Two different upper bounds live here, and confusing them is what this module exists to
 * prevent. `resolveContextWindow` answers "how much can this model hold at all" and falls back
 * to 128000 when a model entry has no `context_window`; it is what the Trace page's per-round
 * donuts and the model readouts want. The composer's ring wants the other one: the point
 * **compaction fires**, which is what decides whether to keep going or compact now. On a model
 * whose window dwarfs the Agent's threshold the two are far apart — 64k used against a 128k
 * threshold on a 1M window is half full, not 6% full — so the ring reads the threshold.
 *
 * The threshold arithmetic itself is core's (`effectiveMaxContextLength`), imported rather than
 * restated: the number drawn here has to be the number the Agent actually compacts at, and two
 * copies of that rule would eventually disagree.
 *
 * The panel's bar keeps the window as its scale, and marks the threshold on it with a draggable
 * cutter; the second half of this module is that cutter's arithmetic — pointer position to
 * proposed tokens, tokens to bar position, and what the window does to a value typed past it.
 * It lives here rather than in the component because it is the part worth pinning down: a
 * rounding or clamping mistake in a gesture that rewrites an Agent's configuration is not
 * something a render test would catch.
 */
import {
  compactionPricingKey,
  effectiveMaxContextLength,
  resolveCompactionThreshold,
  resolveContextWindow as resolveCoreContextWindow,
} from "@prismshadow/penguin-core/context-limits";
import type {
  CompactionPricingLike,
  CompactionThresholdMode,
  ResolvedCompactionThreshold,
} from "@prismshadow/penguin-core/context-limits";

export { compactionPricingKey };
export type { CompactionPricingLike, CompactionThresholdMode, ResolvedCompactionThreshold };

/**
 * The Agent's configured `compaction.max_context_length`: `null` when unset (automatic per-model
 * derivation), a positive integer when manually configured, or `<= 0` when compaction is disabled.
 */
export type ConfiguredCompactionLimit = number | null;

/** Default upper bound when a model has no configured context window. */
export const DEFAULT_CONTEXT_WINDOW = 128000;

/**
 * Resolves the context window upper bound: floors finite values at or above core's usable-window
 * floor (4,096 tokens, accepting numeric strings from Trace records), otherwise falls back to
 * 128,000.
 */
export function resolveContextWindow(x: number | string | undefined | null): number {
  const n = typeof x === "string" ? (x.trim() === "" ? Number.NaN : Number(x)) : x;
  return resolveCoreContextWindow(n) ?? DEFAULT_CONTEXT_WINDOW;
}

/**
 * Normalizes the Agent's `compaction.max_context_length` from its config DTO: finite numbers stay
 * as configured (`> 0` manual, `<= 0` disabled), while an omitted key becomes `null` (automatic).
 */
export function configuredCompactionLimit(
  maxContextLength: number | null | undefined,
): ConfiguredCompactionLimit {
  return typeof maxContextLength === "number" && Number.isFinite(maxContextLength)
    ? maxContextLength
    : null;
}

/**
 * Resolves the gauge's threshold and mode for the active model when Agent config has loaded, or
 * `null` when no Agent config is at hand (the subagent composer, and the moment before the config
 * fetch settles).
 */
export function resolveGaugeCompaction(
  compactionLimit: ConfiguredCompactionLimit | undefined,
  contextWindow: number | string | undefined | null,
  pricing?: CompactionPricingLike,
): ResolvedCompactionThreshold | null {
  if (compactionLimit === undefined) return null;
  const windowTokens = resolveContextWindow(contextWindow);
  return resolveCompactionThreshold(compactionLimit, windowTokens, pricing);
}

/**
 * Upper bound the context ring, its panel header and its bar are all drawn against: the
 * effective compaction threshold — derived automatically from the model's window and pricing tiers
 * when unset (`null`), or the manual threshold capped by what the window leaves room for — so a
 * full ring means "compaction is about to fire".
 *
 * Falls back to the resolved window in the two cases where no threshold applies: compaction
 * switched off (`<= 0`), and a caller with no Agent config at hand (the subagent composer,
 * and the moment before the config arrives), which passes `undefined`.
 */
export function contextFillBasis(
  compactionLimit: ConfiguredCompactionLimit | undefined,
  contextWindow: number | string | undefined | null,
  pricing?: CompactionPricingLike,
): number {
  const windowTokens = resolveContextWindow(contextWindow);
  const resolved = resolveGaugeCompaction(compactionLimit, windowTokens, pricing);
  return resolved?.threshold ?? windowTokens;
}

/**
 * Whether the selected model cannot hold what the Agent is manually configured to compact at: the
 * model declares a usable window smaller than a positive `compaction.max_context_length`.
 *
 * Automatic mode (`null`) never raises this notice because an automatic threshold is derived
 * inside the active model's window. Also false when the model has no usable configured window or
 * when compaction is off (`<= 0`).
 */
export function modelWindowBelowCompactionLimit(
  modelContextWindow: number | undefined,
  compactionLimit: ConfiguredCompactionLimit | undefined,
): boolean {
  if (
    modelContextWindow === undefined ||
    compactionLimit === undefined ||
    compactionLimit === null
  ) {
    return false;
  }
  const usableWindow = resolveCoreContextWindow(modelContextWindow);
  if (usableWindow === undefined) return false;
  return compactionLimit > 0 && usableWindow < compactionLimit;
}

/**
 * Granularity of the panel's threshold cutter, in tokens. A threshold is a coarse quantity —
 * nobody means 127,431 — so a drag and an arrow key both land on this lattice, which is also
 * what makes a dragged value readable the moment it appears.
 */
export const THRESHOLD_STEP = 1000;

/**
 * Floor of the cutter's travel. One step, so the extreme left is on the same lattice as every
 * other stop, and above all NOT zero: zero is the configured value that means "compaction off",
 * and a gesture aimed at "compact very early" must never be read as "never compact". Switching
 * compaction off stays an Agent-settings decision, where the field says what the value means.
 */
export const MIN_COMPACTION_THRESHOLD = THRESHOLD_STEP;

/**
 * Rounds a proposed threshold onto the step lattice and clamps it to the cutter's travel —
 * `[MIN_COMPACTION_THRESHOLD, the model window]`.
 *
 * The upper clamp is applied AFTER rounding and is the window itself, not the nearest step
 * below it: a 32768-token window would otherwise stop the cutter at 32,000 and leave the bar's
 * right edge unreachable. Beyond the window is refused here because there is nothing to point
 * at past the bar's end — the confirmation dialog's number field is where a threshold above the
 * window is typed deliberately, and it says there what the window will do to it.
 */
export function snapThreshold(tokens: number, windowTokens: number): number {
  const max = Math.max(windowTokens, MIN_COMPACTION_THRESHOLD);
  const stepped = Math.round(tokens / THRESHOLD_STEP) * THRESHOLD_STEP;
  return Math.min(Math.max(stepped, MIN_COMPACTION_THRESHOLD), max);
}

/**
 * Where along the bar (0..1) a threshold is drawn. The bar's scale is the model window, so this
 * is the plain ratio — clamped, because a threshold above the window has to pin the cutter to
 * the right edge rather than leave the bar: the cutter is the control that lowers such a
 * threshold, so it is the last thing that may disappear when the threshold is wrong.
 */
export function thresholdFraction(threshold: number, windowTokens: number): number {
  if (!(windowTokens > 0)) return 0;
  return Math.min(1, Math.max(0, threshold / windowTokens));
}

/**
 * Pointer position to proposed threshold: the x coordinate is read against the bar's own box
 * (viewport coordinates, as `getBoundingClientRect` gives them), turned into a fraction of the
 * window, then snapped. A zero-width box — a bar measured while the panel is mid-animation —
 * yields the floor rather than a NaN that would travel into the dialog.
 */
export function thresholdFromPointer(
  pointerX: number,
  barLeft: number,
  barWidth: number,
  windowTokens: number,
): number {
  if (!(barWidth > 0)) return MIN_COMPACTION_THRESHOLD;
  const fraction = Math.min(1, Math.max(0, (pointerX - barLeft) / barWidth));
  return snapThreshold(fraction * windowTokens, windowTokens);
}

/**
 * The threshold actually in force for a value the user typed, when the model window cuts it
 * down; null when the typed value is what will run. Feeds the dialog's hint, which has to name
 * the number rather than only warn that one exists.
 */
export function thresholdCappedByWindow(
  threshold: number,
  contextWindow: number | string | undefined | null,
): number | null {
  const windowTokens = resolveContextWindow(contextWindow);
  const effective = effectiveMaxContextLength(threshold, windowTokens);
  return effective < threshold ? effective : null;
}
