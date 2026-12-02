/**
 * Iterative full-payload first-request headroom calculator and deterministic trim ladder.
 *
 * Enforces `soft_limit`, `hard_limit`, and `window_ceiling` across system prompt, tool schemas,
 * assembled opening (with actual serialized trailers), surviving `retained_tail`, carried human
 * requests, and pending/new first-request inputs.
 */
import { extractCarriedUserRequest } from "@prismshadow/amsp/markers";
import { userText } from "@prismshadow/amsp/records";
import type { AmspRecord } from "@prismshadow/amsp/records";
import {
  approximateMessagesTokens,
  compactionReserve,
  DEFAULT_CONTEXT_WINDOW,
  MIN_OUTPUT_TOKENS,
  MIN_USABLE_CONTEXT_WINDOW,
  OUTPUT_SAFETY_MARGIN,
} from "../../llm/context-limits.js";
import { cloneCanonicalTurn } from "./canonical-turns.js";
import { approximateCanonicalTurnTokens } from "./mask-observations.js";
import { assembleOpeningMessage } from "./opening-assembly.js";
import type { OpeningAssemblyInput } from "./opening-assembly.js";
import type { RestoredStateBundle } from "./restore-state.js";
import type { CanonicalTurn } from "./types.js";

export interface HeadroomLimits {
  /** Target model's usable window (`Infinity` when disabled with no usable `context_window`). */
  usableWindow: number;
  /** Maximum usable input ceiling inside the model window (`Infinity` when unbounded). */
  windowCeiling: number;
  /** Effective compaction trigger (`effective_threshold` or `floor(post_turn_ratio * effective_threshold)`). */
  effectiveTrigger: number;
  /** Strict post-compaction ceiling (`min(windowCeiling, effectiveTrigger - 1)` when enabled). */
  hardLimit: number;
  /** Target post-compaction working headroom (`min(hardLimit, max(min(2048, hardLimit), floor(0.60 * effectiveTrigger)))`). */
  softLimit: number;
}

/** Computes `window_ceiling`, `hard_limit`, and `soft_limit` for a target model and pipeline. */
export function computeHeadroomLimits(opts: {
  contextWindow?: number;
  effectiveThreshold: number;
  postTurnRatio?: number;
}): HeadroomLimits {
  const hasUsableWindow =
    typeof opts.contextWindow === "number" &&
    Number.isFinite(opts.contextWindow) &&
    opts.contextWindow >= MIN_USABLE_CONTEXT_WINDOW;

  if (opts.effectiveThreshold > 0) {
    const W = hasUsableWindow ? Math.floor(opts.contextWindow!) : DEFAULT_CONTEXT_WINDOW;
    const windowCeiling = Math.max(1, W - compactionReserve(W));
    const effectiveTrigger =
      opts.postTurnRatio !== undefined
        ? Math.max(1, Math.floor(opts.postTurnRatio * opts.effectiveThreshold))
        : opts.effectiveThreshold;
    const hardLimit = Math.min(windowCeiling, Math.max(1, effectiveTrigger - 1));
    const softLimit = Math.min(
      hardLimit,
      Math.max(Math.min(2048, hardLimit), Math.floor(0.6 * effectiveTrigger)),
    );
    return {
      usableWindow: W,
      windowCeiling,
      effectiveTrigger,
      hardLimit,
      softLimit,
    };
  }

  // Context-size compaction disabled (`max_context_length <= 0`).
  if (!hasUsableWindow) {
    return {
      usableWindow: Number.POSITIVE_INFINITY,
      windowCeiling: Number.POSITIVE_INFINITY,
      effectiveTrigger: -1,
      hardLimit: Number.POSITIVE_INFINITY,
      softLimit: Number.POSITIVE_INFINITY,
    };
  }

  const W = Math.floor(opts.contextWindow!);
  const windowCeiling = Math.max(1, W - OUTPUT_SAFETY_MARGIN - MIN_OUTPUT_TOKENS);
  return {
    usableWindow: W,
    windowCeiling,
    effectiveTrigger: -1,
    hardLimit: windowCeiling,
    softLimit: windowCeiling,
  };
}

function cloneRestoredState(bundle: RestoredStateBundle | null): RestoredStateBundle | null {
  if (!bundle) return null;
  return {
    userMessages: [...bundle.userMessages],
    fileCandidates: bundle.fileCandidates.map((f) => ({ ...f })),
    maxFiles: bundle.maxFiles,
    maxTotalFileTokens: bundle.maxTotalFileTokens,
    ...(bundle.scratchpad
      ? {
          scratchpad: {
            ...(bundle.scratchpad.planContent !== undefined
              ? { planContent: bundle.scratchpad.planContent }
              : {}),
            ...(bundle.scratchpad.planTruncated !== undefined
              ? { planTruncated: bundle.scratchpad.planTruncated }
              : {}),
            fileListing: bundle.scratchpad.fileListing.map((e) => ({ ...e })),
          },
        }
      : {}),
    ...(bundle.backgroundTasksSection !== undefined
      ? { backgroundTasksSection: bundle.backgroundTasksSection }
      : {}),
  };
}

/**
 * Estimates tokens of the single deduplicated projected first-request sequence using the same
 * `approximateMessagesTokens` estimator as live request dispatch:
 *   `targetBaseTokens + openingWithoutCarried + retainedTail + carriedItems + newFirstRequestInputs`
 */
export function estimateFirstRequestTotalTokens(opts: {
  targetBaseTokens: number;
  openingMessage: AmspRecord | null;
  retainedTail: readonly CanonicalTurn[];
  extraPendingInputs: readonly AmspRecord[];
}): number {
  const projected: AmspRecord[] = [];
  if (opts.openingMessage !== null) {
    const rawText = (opts.openingMessage.payload as { text?: string }).text ?? "";
    const { openingWithoutCarried, carriedItems } = extractCarriedUserRequest(rawText);
    if (openingWithoutCarried !== "") {
      projected.push(userText(openingWithoutCarried, "harness"));
    }
    for (const item of carriedItems) {
      projected.push(userText(item.text, item.sender));
    }
  }
  for (const turn of opts.retainedTail) {
    projected.push(...turn.userInputs, ...turn.assistant, ...turn.toolOutputs);
  }
  for (const extra of opts.extraPendingInputs) {
    projected.push(extra);
  }
  return opts.targetBaseTokens + approximateMessagesTokens(projected);
}

export interface HeadroomTrimOptions {
  limits: HeadroomLimits;
  targetBaseTokens: number;
  assembly: Omit<OpeningAssemblyInput, "lateEvictedTurns" | "lateExcerptMaxChars">;
  /** True when `summarize` already covered `evictedPrefix` (late-evicted turns from `retainedTail` were NOT in `summarize`). */
  summarizeRanOnEvicted: boolean;
  /** Non-carried extra first-request inputs (e.g. new user message, hook context, steering). */
  extraPendingInputs?: readonly AmspRecord[];
  /**
   * When true (Stage 4 closure), protects the upfront-selected `retainedTail` suffix through
   * closure: optional restoration and oversized prose/focus trim first to fit, and `retainedTail`
   * is only evicted if the payload still exceeds `hardLimit`. Defaults to `false` (post-closure
   * pre-Turn-1 input growth, which still trims optional restoration and prose before evicting turns
   * and preserves bounded excerpts whenever a turn is evicted).
   */
  protectRetainedTail?: boolean;
}

export interface HeadroomTrimResult {
  openingMessage: AmspRecord | null;
  evictedPrefix: CanonicalTurn[];
  retainedTail: CanonicalTurn[];
  restoredState: RestoredStateBundle | null;
  totalTokens: number;
  minimalTotal: number;
  exceededHardLimit: boolean;
  exceededWindowCeiling: boolean;
}

const MIN_OPENING_BODY_CHARS = 1600;
const EXCERPT_CHAR_STEPS = [240, 120, 60] as const;

/**
 * Runs the iterative deterministic headroom trim ladder until `totalTokens <= softLimit`
 * (and `<= hardLimit`), protecting already-selected `retainedTail` turns ahead of prose/restoration
 * and preserving bounded excerpts if `hardLimit` overflow genuinely forces tail eviction.
 */
export function runIterativeHeadroomTrim(opts: HeadroomTrimOptions): HeadroomTrimResult {
  const { limits, targetBaseTokens } = opts;
  const extraInputs = opts.extraPendingInputs ?? [];

  let evictedPrefix = opts.assembly.evictedPrefix.map(cloneCanonicalTurn);
  let retainedTail = opts.assembly.retainedTail.map(cloneCanonicalTurn);
  const lateEvictedTurns: CanonicalTurn[] = [];
  let lateExcerptMaxChars: number = EXCERPT_CHAR_STEPS[0];
  let restoredState = cloneRestoredState(opts.assembly.restoredState);
  let summaryBody = opts.assembly.summaryBody;
  let customHandoffTemplate = opts.assembly.customHandoffTemplate;
  let focus = opts.assembly.focus;

  const rebuild = () => {
    const opening = assembleOpeningMessage({
      ...opts.assembly,
      summaryBody,
      customHandoffTemplate,
      evictedPrefix,
      retainedTail,
      lateEvictedTurns,
      lateExcerptMaxChars,
      restoredState,
      focus,
    });
    const total = estimateFirstRequestTotalTokens({
      targetBaseTokens,
      openingMessage: opening,
      retainedTail,
      extraPendingInputs: extraInputs,
    });
    return { opening, total };
  };

  let current = rebuild();

  // Fast path: already fits inside `softLimit`.
  if (!Number.isFinite(limits.softLimit) || current.total <= limits.softLimit) {
    return {
      openingMessage: current.opening,
      evictedPrefix,
      retainedTail,
      restoredState,
      totalTokens: current.total,
      minimalTotal: current.total,
      exceededHardLimit: false,
      exceededWindowCeiling: false,
    };
  }

  // Step (a): drop oldest files from `restore_state.recent_files` (`fileCandidates` is newest-first).
  while (
    current.total > limits.softLimit &&
    restoredState !== null &&
    restoredState.fileCandidates.length > 0 &&
    restoredState.maxFiles > 0
  ) {
    if (restoredState.fileCandidates.length > restoredState.maxFiles) {
      restoredState.fileCandidates = restoredState.fileCandidates.slice(0, restoredState.maxFiles);
    }
    restoredState.fileCandidates.pop();
    restoredState.maxFiles = Math.min(restoredState.maxFiles, restoredState.fileCandidates.length);
    current = rebuild();
  }

  // Step (b): drop oldest messages from `restore_state.recent_user_messages_tokens`.
  while (
    current.total > limits.softLimit &&
    restoredState !== null &&
    restoredState.userMessages.length > 0
  ) {
    restoredState.userMessages.shift();
    current = rebuild();
  }

  // Step (c): drop `restore_state.scratchpad_files` listing and truncate/drop inlined `PLAN.md`.
  if (current.total > limits.softLimit && restoredState?.scratchpad) {
    if (restoredState.scratchpad.fileListing.length > 0) {
      restoredState.scratchpad.fileListing = [];
      current = rebuild();
    }
    if (current.total > limits.softLimit && restoredState.scratchpad.planContent !== undefined) {
      const half = Math.floor(restoredState.scratchpad.planContent.length / 2);
      if (half >= 256) {
        restoredState.scratchpad.planContent = `${restoredState.scratchpad.planContent.slice(0, half)}\n… [truncated for context headroom]`;
        restoredState.scratchpad.planTruncated = true;
        current = rebuild();
      }
      if (current.total > limits.softLimit) {
        delete restoredState.scratchpad;
        current = rebuild();
      }
    }
  }

  // Step (d): drop `restore_state.running_background_tasks`.
  if (current.total > limits.softLimit && restoredState?.backgroundTasksSection !== undefined) {
    delete restoredState.backgroundTasksSection;
    current = rebuild();
  }

  // Step (e): trim oversized `summary_body`, `customHandoffTemplate`, and `focus` BEFORE touching
  // any upfront-selected `retainedTail` turns (so an oversized opening never displaces turns that
  // were intentionally excluded from summarization). When `retainedTail` is non-empty, allow prose
  // to shrink down to a small character floor (`80` chars) so dense CJK summaries cannot crowd out
  // a protected verbatim turn by hitting a high char floor.
  const baseFloorChars = Number.isFinite(limits.windowCeiling)
    ? Math.min(MIN_OPENING_BODY_CHARS, Math.max(400, Math.floor(limits.windowCeiling * 0.5)))
    : MIN_OPENING_BODY_CHARS;

  const trimProseToLimit = (targetLimit: number, floorChars = baseFloorChars): void => {
    if (current.total <= targetLimit) return;
    if (summaryBody !== undefined && summaryBody.length > floorChars) {
      const suffix = "\n… [summary truncated to fit context headroom]";
      const rawSummary = summaryBody;
      let hi = rawSummary.length;
      let lo = Math.min(floorChars, hi);
      // Fast proportional shrinkage first, then binary search if still over targetLimit.
      for (let i = 0; i < 6 && current.total > targetLimit && hi > floorChars; i++) {
        const overshoot = current.total - targetLimit;
        // Dense CJK text can be ~1.5 tokens/char; shrink proportionally to current total.
        const ratio = Math.max(0.1, 1 - overshoot / Math.max(1, current.total));
        const nextLen = Math.max(
          floorChars,
          Math.min(hi - 1, Math.floor(Math.min(hi * ratio, hi - Math.max(32, overshoot)))),
        );
        if (nextLen >= hi) break;
        hi = nextLen;
        summaryBody = `${rawSummary.slice(0, hi)}${suffix}`;
        current = rebuild();
      }
      if (current.total > targetLimit && hi > floorChars) {
        // Check whether even `floorChars` fits; if so, binary search for the longest fitting prefix.
        summaryBody = `${rawSummary.slice(0, floorChars)}${suffix}`;
        current = rebuild();
        if (current.total <= targetLimit) {
          lo = floorChars;
          let bestLen = floorChars;
          for (let i = 0; i < 8 && lo <= hi; i++) {
            const mid = Math.floor((lo + hi) / 2);
            summaryBody = `${rawSummary.slice(0, mid)}${suffix}`;
            current = rebuild();
            if (current.total <= targetLimit) {
              bestLen = mid;
              lo = mid + 1;
            } else {
              hi = mid - 1;
            }
          }
          summaryBody = `${rawSummary.slice(0, bestLen)}${suffix}`;
          current = rebuild();
        }
      }
    } else if (customHandoffTemplate !== undefined && customHandoffTemplate.length > floorChars) {
      const rawTemplate = customHandoffTemplate;
      let hi = rawTemplate.length;
      for (let i = 0; i < 6 && current.total > targetLimit && hi > floorChars; i++) {
        const overshoot = current.total - targetLimit;
        const ratio = Math.max(0.1, 1 - overshoot / Math.max(1, current.total));
        const nextLen = Math.max(
          floorChars,
          Math.min(hi - 1, Math.floor(Math.min(hi * ratio, hi - Math.max(32, overshoot)))),
        );
        if (nextLen >= hi) break;
        hi = nextLen;
        customHandoffTemplate = `${rawTemplate.slice(0, hi)}\n{{TRACE_PATH}}`;
        current = rebuild();
      }
      if (current.total > targetLimit && hi > floorChars) {
        customHandoffTemplate = `${rawTemplate.slice(0, floorChars)}\n{{TRACE_PATH}}`;
        current = rebuild();
      }
    }

    if (current.total > targetLimit && focus !== undefined && focus.length > 256) {
      focus = `${focus.slice(0, 256)}…`;
      current = rebuild();
    }
  };

  // When `retainedTail` is non-empty, trim oversized opening prose toward `softLimit` first, and if
  // prose alone still pushes past `hardLimit`, allow prose to shrink down to `80` chars before
  // ever evicting a turn excluded from summarization.
  if (retainedTail.length > 0) {
    trimProseToLimit(limits.softLimit, baseFloorChars);
    if (current.total > limits.hardLimit) {
      trimProseToLimit(limits.hardLimit, 80);
    }
  } else {
    trimProseToLimit(limits.hardLimit, baseFloorChars);
  }

  // Step (f): only if still exceeding `hardLimit` (e.g. post-closure input growth or mandatory
  // base+input pressure), evict oldest turns from `retainedTail` and preserve bounded excerpts
  // whenever those evicted turns were never summarized (including zero-LLM skips).
  const tailEvictThreshold = limits.hardLimit;
  while (current.total > tailEvictThreshold && retainedTail.length > 0) {
    const dropped = retainedTail.shift()!;
    evictedPrefix.push(dropped);
    if (opts.summarizeRanOnEvicted || opts.assembly.outcome === "zero_llm") {
      lateEvictedTurns.push(dropped);
    }
    current = rebuild();
  }

  // If bounded excerpts push past `hardLimit`, shrink excerpt size progressively before ever
  // dropping them; only drop excerpts if the payload still exceeds `windowCeiling`.
  if (current.total > limits.hardLimit && lateEvictedTurns.length > 0) {
    for (const cap of EXCERPT_CHAR_STEPS.slice(1)) {
      if (current.total <= limits.hardLimit) break;
      lateExcerptMaxChars = cap;
      current = rebuild();
    }
    if (current.total > limits.windowCeiling && lateEvictedTurns.length > 0) {
      lateEvictedTurns.length = 0;
      current = rebuild();
    }
  }

  // Final pass on prose/focus against `hardLimit` if eviction added excerpts or prose still exceeds.
  trimProseToLimit(limits.hardLimit);

  const minimalTotal = current.total;
  const exceededHardLimit = Number.isFinite(limits.hardLimit) && current.total > limits.hardLimit;
  const exceededWindowCeiling =
    Number.isFinite(limits.windowCeiling) && current.total > limits.windowCeiling;

  return {
    openingMessage: current.opening,
    evictedPrefix,
    retainedTail,
    restoredState,
    totalTokens: current.total,
    minimalTotal,
    exceededHardLimit,
    exceededWindowCeiling,
  };
}
