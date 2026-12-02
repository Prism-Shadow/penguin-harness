/**
 * Iterative full-payload first-request headroom calculator and deterministic trim ladder.
 *
 * Enforces `soft_limit`, `hard_limit`, and `window_ceiling` across system prompt, tool schemas,
 * assembled opening (with actual serialized trailers), surviving `retained_tail`, carried human
 * requests, and pending/new first-request inputs.
 */
import { extractCarriedUserRequest } from "@prismshadow/amsp/markers";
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
import { buildRetainedSliceSegments } from "./keep-tail.js";
import { assembleOpeningMessage } from "./opening-assembly.js";
import type { OpeningAssemblyInput } from "./opening-assembly.js";
import type { RestoredStateBundle } from "./restore-state.js";
import type { CanonicalTurn, RetainedSliceSegment } from "./types.js";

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
 * Estimates tokens of the single deduplicated projected first-request sequence:
 *   `targetBaseTokens + openingWithoutCarried + retainedTail + carriedItems + newFirstRequestInputs`
 */
export function estimateFirstRequestTotalTokens(opts: {
  targetBaseTokens: number;
  openingMessage: AmspRecord | null;
  retainedTail: readonly CanonicalTurn[];
  extraPendingInputs: readonly AmspRecord[];
}): number {
  let openingTokens = 0;
  let carriedTokens = 0;
  if (opts.openingMessage !== null) {
    const rawText = (opts.openingMessage.payload as { text?: string }).text ?? "";
    const { openingWithoutCarried, carriedItems } = extractCarriedUserRequest(rawText);
    if (openingWithoutCarried !== "") {
      openingTokens = Math.ceil(openingWithoutCarried.length / 3) + 4;
    }
    for (const item of carriedItems) {
      carriedTokens += Math.ceil(item.text.length / 3) + 4;
    }
  }
  const retainedTokens = opts.retainedTail.reduce(
    (sum, t) => sum + approximateCanonicalTurnTokens(t),
    0,
  );
  const extraTokens = approximateMessagesTokens(opts.extraPendingInputs as AmspRecord[]);
  return opts.targetBaseTokens + openingTokens + retainedTokens + carriedTokens + extraTokens;
}

export interface HeadroomTrimOptions {
  limits: HeadroomLimits;
  targetBaseTokens: number;
  assembly: Omit<OpeningAssemblyInput, "retainedSegments" | "lateEvictedTurns">;
  /** True when `summarize` already covered `evictedPrefix` (late-evicted turns from `retainedTail` were NOT in `summarize`). */
  summarizeRanOnEvicted: boolean;
  sessionId: string;
  closingShardIndex: number;
  shardTotalTurns: ReadonlyMap<number, number>;
  allMaskedSlots: readonly string[];
  allStrippedImageSlots: readonly string[];
  /** Non-carried extra first-request inputs (e.g. new user message, hook context, steering). */
  extraPendingInputs?: readonly AmspRecord[];
}

export interface HeadroomTrimResult {
  openingMessage: AmspRecord | null;
  evictedPrefix: CanonicalTurn[];
  retainedTail: CanonicalTurn[];
  retainedSegments: RetainedSliceSegment[];
  restoredState: RestoredStateBundle | null;
  totalTokens: number;
  minimalTotal: number;
  exceededHardLimit: boolean;
  exceededWindowCeiling: boolean;
}

const MIN_OPENING_BODY_CHARS = 1600;

/**
 * Runs the iterative deterministic headroom trim ladder (steps a -> f) until `totalTokens <= softLimit`
 * (and `<= hardLimit`), returning the trimmed opening, surviving `retainedTail`, and overflow flags.
 */
export function runIterativeHeadroomTrim(opts: HeadroomTrimOptions): HeadroomTrimResult {
  const { limits, targetBaseTokens } = opts;
  const extraInputs = opts.extraPendingInputs ?? [];

  let evictedPrefix = opts.assembly.evictedPrefix.map(cloneCanonicalTurn);
  let retainedTail = opts.assembly.retainedTail.map(cloneCanonicalTurn);
  const lateEvictedTurns: CanonicalTurn[] = [];
  let restoredState = cloneRestoredState(opts.assembly.restoredState);
  let summaryBody = opts.assembly.summaryBody;
  let customHandoffTemplate = opts.assembly.customHandoffTemplate;
  let focus = opts.assembly.focus;

  const rebuild = () => {
    const segments = buildRetainedSliceSegments(
      retainedTail,
      opts.sessionId,
      opts.closingShardIndex,
      opts.shardTotalTurns,
      opts.allMaskedSlots,
      opts.allStrippedImageSlots,
    );
    const opening = assembleOpeningMessage({
      ...opts.assembly,
      summaryBody,
      customHandoffTemplate,
      evictedPrefix,
      retainedTail,
      lateEvictedTurns,
      restoredState,
      focus,
      retainedSegments: segments,
    });
    const total = estimateFirstRequestTotalTokens({
      targetBaseTokens,
      openingMessage: opening,
      retainedTail,
      extraPendingInputs: extraInputs,
    });
    return { opening, segments, total };
  };

  let current = rebuild();

  // Fast path: already fits inside `softLimit`.
  if (!Number.isFinite(limits.softLimit) || current.total <= limits.softLimit) {
    return {
      openingMessage: current.opening,
      evictedPrefix,
      retainedTail,
      retainedSegments: current.segments,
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

  // Step (b): drop oldest messages from `restore_state.recent_user_messages_tokens` (rechecking `{{USER_MESSAGES}}` automatically in `assembleOpeningMessage`).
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

  // Step (e): drop oldest canonical turns from `retained_tail`, recording bounded turn excerpts
  // when `summarize` did not cover those late-evicted turns, re-checking `recent_files`, and re-serializing pointer.
  while (current.total > limits.softLimit && retainedTail.length > 0) {
    const dropped = retainedTail.shift()!;
    evictedPrefix.push(dropped);
    if (opts.summarizeRanOnEvicted) {
      lateEvictedTurns.push(dropped);
    }
    current = rebuild();
  }
  if (current.total > limits.softLimit && lateEvictedTurns.length > 0) {
    lateEvictedTurns.length = 0;
    current = rebuild();
  }

  // Step (f): truncate oversized `summary_body` or custom fallback prose (preserving concise mandatory openings intact), and finally `focus` if still above `hardLimit`.
  const minFloorChars = Number.isFinite(limits.windowCeiling)
    ? Math.min(MIN_OPENING_BODY_CHARS, Math.max(400, Math.floor(limits.windowCeiling * 0.5)))
    : MIN_OPENING_BODY_CHARS;

  if (current.total > limits.hardLimit) {
    if (summaryBody !== undefined && summaryBody.length > minFloorChars) {
      const targetChars = Math.max(
        minFloorChars,
        summaryBody.length - Math.max(0, (current.total - limits.softLimit) * 3),
      );
      summaryBody = `${summaryBody.slice(0, targetChars)}\n… [summary truncated to fit context headroom]`;
      current = rebuild();
      if (current.total > limits.hardLimit && summaryBody.length > minFloorChars) {
        summaryBody = `${summaryBody.slice(0, minFloorChars)}\n… [summary truncated to fit context headroom]`;
        current = rebuild();
      }
    } else if (
      customHandoffTemplate !== undefined &&
      customHandoffTemplate.length > minFloorChars
    ) {
      customHandoffTemplate = `${customHandoffTemplate.slice(0, minFloorChars)}\n{{TRACE_PATH}}`;
      current = rebuild();
    }

    if (current.total > limits.hardLimit && focus !== undefined && focus.length > 256) {
      focus = `${focus.slice(0, 256)}…`;
      current = rebuild();
    }
  }

  const minimalTotal = current.total;
  const exceededHardLimit = Number.isFinite(limits.hardLimit) && current.total > limits.hardLimit;
  const exceededWindowCeiling =
    Number.isFinite(limits.windowCeiling) && current.total > limits.windowCeiling;

  return {
    openingMessage: current.opening,
    evictedPrefix,
    retainedTail,
    retainedSegments: current.segments,
    restoredState,
    totalTokens: current.total,
    minimalTotal,
    exceededHardLimit,
    exceededWindowCeiling,
  };
}
