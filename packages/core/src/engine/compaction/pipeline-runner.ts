/**
 * Sequential compaction pipeline runner and cold-cache `pre_turn` executor.
 *
 * Keeps `ContextEngine` focused on ReAct turn orchestration while housing the 5-primitive pipeline,
 * isolated `summarize.model` / `overflow_trim_head` execution, iterative headroom trimming, and
 * single-commit sidecar checkpoint staging in one cohesive module.
 */
import { extractCarriedUserRequest, parseModelSwitchMessage } from "@prismshadow/amsp/markers";
import type { CarriedUserRequestItem, ModelSwitchOrigin } from "@prismshadow/amsp/markers";
import { isSessionMeta, userText } from "@prismshadow/amsp/records";
import type {
  AmspRecord,
  CompactionMode,
  CompactionReason,
  ErrorCode,
  StopReason,
  TextPayload,
  TextSender,
  TokenCounts,
  ToolCallPayload,
} from "@prismshadow/amsp/records";
import type {
  ApproveFn,
  EnvironmentInterface,
  LLMInterface,
  LLMOutcome,
  ToolDefinition,
} from "../../interfaces/index.js";
import { approximateMessagesTokens, approximateTokens } from "../../llm/context-limits.js";
import {
  DEFAULT_COMPACTION_HANDOFF_NOTE,
  DEFAULT_COMPACTION_MAX_CONSECUTIVE_FAILURES,
  DEFAULT_ZERO_LLM_HANDOFF_NOTE,
} from "../../state/compaction-config.js";
import type {
  CompiledCompactionStep,
  CompiledKeepTailStep,
  CompiledMaskObservationsStep,
  CompiledPreTurnMaskObservations,
  CompiledRestoreStateStep,
  CompiledSummarizeStep,
} from "../../state/compaction-config.js";
import { hasInputImages, replaceInputImages } from "../rejected-images.js";
import { assembleHistoryAndCarryOver, cloneCanonicalTurn } from "./canonical-turns.js";
import { stageClosureCheckpointEntry, writeCompactionStateCheckpoint } from "./checkpoints.js";
import { selectCompactionTools } from "./compaction-tool-filter.js";
import { computeHeadroomLimits, runIterativeHeadroomTrim } from "./headroom.js";
import { partitionKeepTail, promoteLocalTurnsToShard } from "./keep-tail.js";
import {
  applyPersistedSlotMasks,
  evaluateObservationMasking,
  qualifyLocalSlotKeys,
} from "./mask-observations.js";
import { assembleOpeningMessage } from "./opening-assembly.js";
import type { OpeningOutcomeKind } from "./opening-assembly.js";
import { collectRestoreState } from "./restore-state.js";
import type { RestoredStateBundle } from "./restore-state.js";
import { extractOpeningSemanticBody, parseShardFilename } from "./slice-pointer.js";
import {
  buildIsolatedSummarizeSeed,
  buildSummarizePromptText,
  extractSummarizeStepOutput,
  trimOldestTwentyPercentTurns,
} from "./summarize-step.js";
import { projectTurnsForModel } from "./wire-projection.js";
import type {
  CanonicalTurn,
  CompactionRuntimeState,
  IsolatedCompactionClientHandle,
  IsolatedCompactionClientRequest,
  RestorationPolicy,
} from "./types.js";

export interface CompactionTurnResult {
  toolOutputs: AmspRecord[];
  toolCalls: AmspRecord<ToolCallPayload>[];
  assistantSegments: AmspRecord[];
  receivedContent: boolean;
  outcome: LLMOutcome;
}

export interface PipelineOpenedContext {
  llm: LLMInterface;
  sessionMeta?: AmspRecord;
  modelHasVision?: boolean;
  maxTurns?: number;
  maxContextLength?: number;
  postTurnRatio?: number;
  records: AmspRecord[];
}

export interface EffectivePipelineSpec {
  maxContextLength: number;
  maxSessionTurns: number;
  postTurnRatio?: number;
  maxConsecutiveFailures: number;
  mode: CompactionMode;
  steps: readonly CompiledCompactionStep[];
  /** True when compiled from `compileCompactionPipeline` (Agent config) rather than bare test `CompactionSettings`. */
  fromCompiledPipeline: boolean;
  /** True when `max_rounds === 0` should append the one-line direct-summary instruction. */
  appendDirectZeroRoundsInstruction: boolean;
  zeroLlmHandoffNote?: string;
  defaultErrorHandoffNote?: string;
  legacyHandoffTemplate?: string;
}

export interface PipelineRunnerCallbacks {
  emitCompactionBegin(reason: CompactionReason, mode: CompactionMode): AsyncGenerator<AmspRecord>;
  emitCompactionEnd(
    reason: CompactionReason,
    mode: CompactionMode,
    status: StopReason,
    detail?: { attempt?: number; errorCode?: ErrorCode; errorMessage?: string },
  ): AsyncGenerator<AmspRecord>;
  commitCompactionEndStrict?(
    reason: CompactionReason,
    mode: CompactionMode,
    detail?: { attempt?: number; errorCode?: ErrorCode; errorMessage?: string },
  ): Promise<AmspRecord | null>;
  writeTrace(msg: AmspRecord): Promise<void>;
  runInBandTurn(
    input: AmspRecord[],
    opts: {
      attempts: number;
      retryInMs: (outcome: LLMOutcome) => number | undefined;
      approve: ApproveFn;
      signal?: AbortSignal;
    },
  ): AsyncGenerator<AmspRecord, CompactionTurnResult>;
  runIsolatedTurn(
    llm: LLMInterface,
    input: AmspRecord[],
    opts: {
      attempts: number;
      provider?: string;
      modelId?: string;
      retryInMs: (outcome: LLMOutcome) => number | undefined;
      signal?: AbortSignal;
    },
  ): AsyncGenerator<AmspRecord, CompactionTurnResult>;
  answerCompactionCalls(
    toolCalls: AmspRecord<ToolCallPayload>[],
    allowRound: boolean,
    approve: ApproveFn,
    signal?: AbortSignal,
  ): AsyncGenerator<AmspRecord, AmspRecord[]>;
  retryDelayMs(attempt: number): number | undefined;
  backoff(attempt: number, signal?: AbortSignal): Promise<boolean>;
  openNextContext(): Promise<PipelineOpenedContext>;
  buildLegacyHandoff(template?: string, tracePath?: string): Promise<AmspRecord>;
  createIsolatedClient?: (
    req: IsolatedCompactionClientRequest,
  ) => Promise<IsolatedCompactionClientHandle | null>;
}

export interface ExecutePipelineOptions {
  reason: CompactionReason;
  spec: EffectivePipelineSpec;
  priorOpening: AmspRecord | null;
  committedTurns: readonly CanonicalTurn[];
  shardTotalTurns: ReadonlyMap<number, number>;
  existingMaskedSlots: readonly string[];
  existingStrippedImageSlots: readonly string[];
  /** Tool outputs owed to the active client's final committed assistant turn (folded into in-band summarize). */
  foldedToolOutputs: readonly AmspRecord[];
  /** Non-tool, non-synthetic user inputs pending on the closing shard (embedded in `[Carried user request]`). */
  pendingHumanInputs: readonly AmspRecord[];
  /** Transient `[turn_aborted]` / `[turn_retried]` records pending on the closing shard. */
  syntheticResiduals: readonly AmspRecord[];
  focus?: string;
  isModelSwitch?: boolean;
  signal?: AbortSignal;
  approve: ApproveFn;
  compactionState: CompactionRuntimeState;
  sessionTokens: TokenCounts;
  sessionId: string;
  closingShardIndex: number;
  closingTracePath?: string;
  tracesRootDir?: string;
  workspaceDir: string;
  sessionScratchpadDir?: string;
  activeContextMeta?: AmspRecord;
  activeTools: readonly ToolDefinition[];
  env: EnvironmentInterface;
  restorationPolicy?: RestorationPolicy;
  /** Custom handoff record override (e.g. a model switch passing its `[model_switch_from]` fallback). */
  handoffOverride?: AmspRecord;
  /** True when compacting on an open shard with 0 completed turns during an `"auto"` model switch. */
  skipSummarizeZeroTurns?: boolean;
  /** True when `pendingHumanInputs` represent a brand-new unanswered user request (pre-dispatch ceiling shed) that must ride onto the successor shard even after in-band summarization. */
  preservePendingHumanInputs?: boolean;
  /** True during a model switch when the outgoing model is unreachable for in-band summarization, so zero-LLM pipeline steps still run cleanly. */
  skipUnreachableInBandSummarize?: boolean;
  callbacks: PipelineRunnerCallbacks;
}

export interface PendingTurnOneTrimState {
  outcome: OpeningOutcomeKind;
  summaryBody?: string;
  customHandoffTemplate?: string;
  defaultZeroLlmTemplate?: string;
  defaultErrorTemplate?: string;
  errorCode?: ErrorCode;
  errorMessage?: string;
  evictedPrefix: CanonicalTurn[];
  restoredState: RestoredStateBundle | null;
  focus?: string;
  carriedItems: CarriedUserRequestItem[];
  carriedRecords: AmspRecord[];
  tracePath?: string;
  modelSwitchOrigin?: ModelSwitchOrigin;
  summarizeRanOnEvicted: boolean;
  closingShardIndex: number;
}

export type ExecutePipelineResult =
  | {
      status: "completed";
      opened: PipelineOpenedContext;
      /** Full opening written to `_002.jsonl` head (`null` on `discard` with no carried inputs). */
      traceOpening: AmspRecord | null;
      /** Opening sent in Turn 1's `newMessages` when `retainedTurns` is empty (`null` when seeded in `history` or `discard`). */
      wirePendingOpening: AmspRecord | null;
      /** Next context's initial `pendingCarryOver` (final retained tool outputs + carried human inputs + surviving synthetic residuals). */
      nextCarryOver: AmspRecord[];
      /** Retained turns promoted to predecessor shard indices for the new context's live memory. */
      retainedTurns: CanonicalTurn[];
      /** Updated predecessor shard turn-count map. */
      shardTotalTurns: Map<number, number>;
      /** Cumulative qualified slot keys on `retainedTurns`. */
      retainedMaskedSlots: string[];
      retainedStrippedImageSlots: string[];
      /** Minimal mandatory total tokens when `noReclaimArmed` was set. */
      noReclaimFloor: number;
      /** Structured opening state for deferred Turn-1 headroom re-trim (`null` when `discard` or verbatim `handoffOverride`). */
      pendingTrimState?: PendingTurnOneTrimState | null;
    }
  | {
      status: "aborted" | "fatal";
      pending: AmspRecord[];
      /** Any non-isolated in-band compaction turns committed on the active client before abort/fatal. */
      inBandCommittedTurns: {
        userInputs: AmspRecord[];
        assistant: AmspRecord[];
        toolOutputs: AmspRecord[];
      }[];
      errorMessage?: string;
    };

function fillReminder(template: string, used: number, max: number): string {
  return template
    .replaceAll("{{ROUNDS_USED}}", String(used))
    .replaceAll("{{ROUNDS_LEFT}}", String(max - used));
}

function isTransientOutcome(o: LLMOutcome): boolean {
  return o.status === "retryable" && o.errorCode !== "output_truncated";
}

function toCarriedRequestItems(records: readonly AmspRecord[]): CarriedUserRequestItem[] {
  const items: CarriedUserRequestItem[] = [];
  for (const msg of records) {
    if (msg.type !== "model_msg") continue;
    const p = msg.payload as {
      type?: string;
      role?: string;
      text?: string;
      sender?: TextSender;
      mime_type?: string;
    };
    if (p.role !== "user") continue;
    if (p.type === "text" && typeof p.text === "string") {
      items.push({
        text: p.text,
        ...(p.sender !== undefined ? { sender: p.sender } : {}),
      });
    } else if (p.type === "image_url") {
      items.push({ text: "[attached image carried across context compaction]" });
    } else if (p.type === "inline_data") {
      items.push({
        text: `[attached ${p.mime_type ?? "binary"} item carried across context compaction]`,
      });
    }
  }
  return items;
}

function carriedItemsToRecords(items: readonly CarriedUserRequestItem[]): AmspRecord[] {
  return items.map((it) =>
    it.sender !== undefined ? userText(it.text, it.sender) : userText(it.text),
  );
}

function estimateContextBaseTokens(llm: LLMInterface, sessionMeta?: AmspRecord): number {
  if (typeof llm.baseInputTokens === "number" && llm.baseInputTokens > 0) {
    return llm.baseInputTokens;
  }
  const sp = sessionMeta && isSessionMeta(sessionMeta) ? sessionMeta.payload.system_prompt : "";
  return approximateTokens(sp);
}

function contextWindowFromMeta(sessionMeta?: AmspRecord): number | undefined {
  if (!sessionMeta || !isSessionMeta(sessionMeta)) return undefined;
  return typeof sessionMeta.payload.model_context_window === "number"
    ? sessionMeta.payload.model_context_window
    : undefined;
}

function modelFromMeta(
  sessionMeta?: AmspRecord,
): { provider: string; modelId: string } | undefined {
  if (!sessionMeta || !isSessionMeta(sessionMeta)) return undefined;
  return {
    provider: sessionMeta.payload.provider,
    modelId: sessionMeta.payload.model_id,
  };
}

/**
 * Executes the configured compaction pipeline from `compaction_begin` through `compaction_end` and
 * successor context seeding.
 */
export async function* executeCompactionPipeline(
  opts: ExecutePipelineOptions,
): AsyncGenerator<AmspRecord, ExecutePipelineResult> {
  const { reason, spec, callbacks, compactionState } = opts;
  const isAuto = reason === "context" || reason === "turns";
  const carriedItems = toCarriedRequestItems(opts.pendingHumanInputs);
  const carriedRecords = carriedItemsToRecords(carriedItems);

  const persistCompactionState = async (): Promise<void> => {
    if (opts.tracesRootDir && opts.sessionId) {
      await writeCompactionStateCheckpoint(
        opts.tracesRootDir,
        opts.sessionId,
        compactionState,
      ).catch(() => undefined);
    }
  };

  // -------------------------------------------------------------------------
  // Sole-step `discard` pipeline
  // -------------------------------------------------------------------------
  if (spec.mode === "discard") {
    if (reason === "manual") {
      compactionState.consecutiveSummarizeFailures = 0;
      delete compactionState.lastSummarizeErrorCode;
      compactionState.consecutiveFatalRotations = 0;
    }

    let beginTimestamp: string | undefined;
    for await (const ev of callbacks.emitCompactionBegin(reason, "discard")) {
      beginTimestamp = ev.timestamp;
      yield ev;
    }

    let opened: PipelineOpenedContext;
    try {
      opened = await callbacks.openNextContext();
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : String(err);
      if (isAuto) {
        compactionState.consecutiveFatalRotations += 1;
        await persistCompactionState();
      }
      yield* callbacks.emitCompactionEnd(reason, "discard", "fatal", { errorMessage });
      return {
        status: "fatal",
        pending: [
          ...opts.foldedToolOutputs,
          ...opts.pendingHumanInputs,
          ...opts.syntheticResiduals,
        ],
        inBandCommittedTurns: [],
        errorMessage,
      };
    }

    const traceOpening = assembleOpeningMessage({
      outcome: "discard",
      evictedPrefix: [],
      retainedTail: [],
      restoredState: null,
      carriedItems,
      retainedSegments: [],
      workspaceDir: opts.workspaceDir,
    });

    const prevStateSnapshot = { ...compactionState };
    compactionState.consecutiveFatalRotations = 0;
    compactionState.noReclaimArmed = false;
    delete compactionState.noReclaimFloor;

    try {
      if (opts.closingTracePath) {
        const staged = await stageClosureCheckpointEntry(opts.closingTracePath, {
          commitKind: "compaction",
          ...(beginTimestamp !== undefined ? { compactionBeginTimestamp: beginTimestamp } : {}),
          mode: "discard",
          ...(opts.isModelSwitch && modelFromMeta(opened.sessionMeta) !== undefined
            ? { isModelSwitch: true, targetModel: modelFromMeta(opened.sessionMeta)! }
            : {}),
          ...(traceOpening !== null ? { openingMessage: traceOpening } : {}),
          pendingInputsAtClosure: [...carriedRecords],
          syntheticResiduals: [],
          sessionTokens: opts.sessionTokens,
          compactionState: { ...compactionState },
        });
        if (
          staged === null &&
          parseShardFilename(opts.closingTracePath.split(/[\\/]/).pop() ?? "") !== null
        ) {
          throw new Error("Failed to stage discard closure checkpoint.");
        }
      }
      if (callbacks.commitCompactionEndStrict) {
        const committedEnd = await callbacks.commitCompactionEndStrict(reason, "discard");
        if (committedEnd === null) {
          throw new Error("Failed to persist compaction_end to Trace.");
        }
        await persistCompactionState();
        yield committedEnd;
      } else {
        await persistCompactionState();
        yield* callbacks.emitCompactionEnd(reason, "discard", "completed");
      }
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : String(err);
      Object.assign(compactionState, prevStateSnapshot);
      if (isAuto) {
        compactionState.consecutiveFatalRotations += 1;
      }
      await persistCompactionState();
      yield* callbacks.emitCompactionEnd(reason, "discard", "fatal", { errorMessage });
      return {
        status: "fatal",
        pending: [
          ...opts.foldedToolOutputs,
          ...opts.pendingHumanInputs,
          ...opts.syntheticResiduals,
        ],
        inBandCommittedTurns: [],
        errorMessage,
      };
    }

    return {
      status: "completed",
      opened,
      traceOpening,
      wirePendingOpening: null,
      nextCarryOver: [...carriedRecords],
      retainedTurns: [],
      shardTotalTurns: new Map(),
      retainedMaskedSlots: [],
      retainedStrippedImageSlots: [],
      noReclaimFloor: 0,
    };
  }

  // -------------------------------------------------------------------------
  // Non-`discard` pipeline
  // -------------------------------------------------------------------------
  if (reason === "manual") {
    compactionState.consecutiveSummarizeFailures = 0;
    delete compactionState.lastSummarizeErrorCode;
    compactionState.consecutiveFatalRotations = 0;
    await persistCompactionState();
  }

  let beginTimestamp: string | undefined;
  for await (const ev of callbacks.emitCompactionBegin(reason, "summarize")) {
    beginTimestamp = ev.timestamp;
    yield ev;
  }

  const nextShardTotalTurns = new Map<number, number>(opts.shardTotalTurns);
  const localTurnsCount = opts.committedTurns.filter((t) => t.source === "local").length;
  nextShardTotalTurns.set(opts.closingShardIndex, localTurnsCount);

  const maskStep = spec.steps.find(
    (s): s is CompiledMaskObservationsStep => s.kind === "mask_observations",
  );
  const keepTailStep = spec.steps.find((s): s is CompiledKeepTailStep => s.kind === "keep_tail");
  const summarizeStep = spec.steps.find((s): s is CompiledSummarizeStep => s.kind === "summarize");
  const restoreStateStep = spec.steps.find(
    (s): s is CompiledRestoreStateStep => s.kind === "restore_state",
  );
  const fallbackStep = spec.steps.find(
    (s): s is Extract<CompiledCompactionStep, { kind: "handoff_fallback"; mode: "handoff_note" }> =>
      s.kind === "handoff_fallback" && s.mode === "handoff_note",
  );

  // Estimate upfront tail ceiling for Stage 1 `keep_tail`.
  const approxWindow = contextWindowFromMeta(opts.activeContextMeta);
  const approxLimits = computeHeadroomLimits({
    contextWindow: approxWindow,
    effectiveThreshold: spec.maxContextLength,
    postTurnRatio: spec.postTurnRatio,
  });
  const approxBase =
    approximateTokens(
      opts.activeContextMeta && isSessionMeta(opts.activeContextMeta)
        ? opts.activeContextMeta.payload.system_prompt
        : "",
    ) + approximateTokens(JSON.stringify(opts.activeTools));
  const initialFramingTokens =
    approximateMessagesTokens([...carriedRecords, ...opts.syntheticResiduals]) +
    (opts.focus ? approximateTokens(opts.focus) + 16 : 0) +
    64;
  const initialHeadroom = Math.max(
    0,
    Number.isFinite(approxLimits.softLimit)
      ? approxLimits.softLimit - approxBase - initialFramingTokens
      : Number.POSITIVE_INFINITY,
  );
  const upfrontTailCeiling = Number.isFinite(initialHeadroom)
    ? Math.max(0, initialHeadroom - Math.min(2048, initialHeadroom))
    : undefined;

  // Stage 1: `mask_observations` and `keep_tail` in declared order.
  let evictedPrefix: CanonicalTurn[] = opts.committedTurns.map(cloneCanonicalTurn);
  let retainedTail: CanonicalTurn[] = [];
  let evictedForIsolated: CanonicalTurn[] = evictedPrefix.map(cloneCanonicalTurn);
  let allMaskedSlots = [...opts.existingMaskedSlots];
  let allStrippedImageSlots = [...opts.existingStrippedImageSlots];

  const maskIdx = maskStep ? spec.steps.indexOf(maskStep) : -1;
  const keepIdx = keepTailStep ? spec.steps.indexOf(keepTailStep) : -1;

  if (maskStep && keepTailStep) {
    if (maskIdx < keepIdx) {
      // `mask_observations` precedes `keep_tail`: mask across all committed turns first.
      const masked = evaluateObservationMasking(opts.committedTurns, maskStep, {
        workspaceDir: opts.workspaceDir,
        existingMaskedSlots: allMaskedSlots,
        existingStrippedImageSlots: allStrippedImageSlots,
      });
      allMaskedSlots = masked.allMaskedSlots;
      allStrippedImageSlots = masked.allStrippedImageSlots;
      const part = partitionKeepTail(masked.turns, keepTailStep, {
        closingShardIndex: opts.closingShardIndex,
        upfrontTokenCeiling: upfrontTailCeiling,
        isManualCompact: reason === "manual",
        hasSummarizeStep: summarizeStep !== undefined,
      });
      evictedPrefix = part.evictedPrefix;
      evictedForIsolated = part.evictedPrefix.map(cloneCanonicalTurn);
      retainedTail = part.retainedTail;

      // Single-turn manual `/compact` without `summarize`: force progress with zero recent protection if still unmasked.
      if (
        reason === "manual" &&
        !summarizeStep &&
        opts.committedTurns.length === 1 &&
        evictedPrefix.length === 0 &&
        retainedTail.length === 1 &&
        masked.savedTokens === 0
      ) {
        const forced = evaluateObservationMasking(
          retainedTail,
          { ...maskStep, keepRecentCalls: 0, keepRecentTokens: 0 },
          {
            workspaceDir: opts.workspaceDir,
            existingMaskedSlots: allMaskedSlots,
            existingStrippedImageSlots: allStrippedImageSlots,
          },
        );
        if (forced.savedTokens > 0) {
          retainedTail = forced.turns;
          allMaskedSlots = forced.allMaskedSlots;
          allStrippedImageSlots = forced.allStrippedImageSlots;
        } else {
          evictedPrefix = retainedTail;
          evictedForIsolated = evictedPrefix.map(cloneCanonicalTurn);
          retainedTail = [];
        }
      }
    } else {
      // `keep_tail` precedes `mask_observations`: partition first using raw sizes, then mask `retained_tail` + isolated `evicted_prefix`.
      const part = partitionKeepTail(opts.committedTurns, keepTailStep, {
        closingShardIndex: opts.closingShardIndex,
        upfrontTokenCeiling: upfrontTailCeiling,
        isManualCompact: reason === "manual",
        hasSummarizeStep: summarizeStep !== undefined,
      });
      evictedPrefix = part.evictedPrefix;
      retainedTail = part.retainedTail;

      if (retainedTail.length > 0) {
        const effectiveMaskCfg =
          reason === "manual" &&
          !summarizeStep &&
          opts.committedTurns.length === 1 &&
          evictedPrefix.length === 0
            ? { ...maskStep, keepRecentCalls: 0, keepRecentTokens: 0 }
            : maskStep;
        const maskedTail = evaluateObservationMasking(retainedTail, effectiveMaskCfg, {
          workspaceDir: opts.workspaceDir,
          existingMaskedSlots: allMaskedSlots,
          existingStrippedImageSlots: allStrippedImageSlots,
        });
        if (
          reason === "manual" &&
          !summarizeStep &&
          opts.committedTurns.length === 1 &&
          evictedPrefix.length === 0 &&
          maskedTail.savedTokens === 0
        ) {
          evictedPrefix = retainedTail;
          evictedForIsolated = evictedPrefix.map(cloneCanonicalTurn);
          retainedTail = [];
        } else {
          retainedTail = maskedTail.turns;
          allMaskedSlots = maskedTail.allMaskedSlots;
          allStrippedImageSlots = maskedTail.allStrippedImageSlots;
        }
      }

      if (evictedPrefix.length > 0) {
        const maskedEvicted = evaluateObservationMasking(evictedPrefix, maskStep, {
          workspaceDir: opts.workspaceDir,
          existingMaskedSlots: opts.existingMaskedSlots,
          existingStrippedImageSlots: opts.existingStrippedImageSlots,
        });
        evictedForIsolated = maskedEvicted.turns;
      }
    }
  } else if (keepTailStep) {
    const part = partitionKeepTail(opts.committedTurns, keepTailStep, {
      closingShardIndex: opts.closingShardIndex,
      upfrontTokenCeiling: upfrontTailCeiling,
      isManualCompact: reason === "manual",
      hasSummarizeStep: summarizeStep !== undefined,
    });
    evictedPrefix = part.evictedPrefix;
    if (
      reason === "manual" &&
      !summarizeStep &&
      opts.committedTurns.length === 1 &&
      evictedPrefix.length === 0 &&
      part.retainedTail.length === 1
    ) {
      evictedPrefix = part.retainedTail;
      retainedTail = [];
    } else {
      retainedTail = part.retainedTail;
    }
    evictedForIsolated = evictedPrefix.map(cloneCanonicalTurn);
  } else if (maskStep) {
    if (reason === "manual" && !summarizeStep && opts.committedTurns.length === 1) {
      const forced = evaluateObservationMasking(
        opts.committedTurns,
        { ...maskStep, keepRecentCalls: 0, keepRecentTokens: 0 },
        {
          workspaceDir: opts.workspaceDir,
          existingMaskedSlots: allMaskedSlots,
          existingStrippedImageSlots: allStrippedImageSlots,
        },
      );
      if (forced.savedTokens > 0) {
        retainedTail = forced.turns;
        evictedPrefix = [];
        evictedForIsolated = [];
        allMaskedSlots = forced.allMaskedSlots;
        allStrippedImageSlots = forced.allStrippedImageSlots;
      }
    }
    if (evictedPrefix.length > 0) {
      const maskedEvicted = evaluateObservationMasking(evictedPrefix, maskStep, {
        workspaceDir: opts.workspaceDir,
        existingMaskedSlots: opts.existingMaskedSlots,
        existingStrippedImageSlots: opts.existingStrippedImageSlots,
      });
      evictedForIsolated = maskedEvicted.turns;
    }
  }

  // Stage 2: `summarize` (in-band warm prefix, out-of-band `summarize.model`, `strip_analysis`, `overflow_trim_head`).
  const priorSemanticBody = extractOpeningSemanticBody(opts.priorOpening);
  let summaryBody: string | undefined;
  let inBandAbsorbedPending = false;
  let summarizeError: { errorCode: ErrorCode; errorMessage?: string } | undefined;
  let summarizeRanOnEvicted = false;
  let attemptsCount = 0;
  let pendingForRollback: AmspRecord[] = [
    ...opts.foldedToolOutputs,
    ...opts.pendingHumanInputs,
    ...opts.syntheticResiduals,
  ];
  const inBandCommittedTurns: {
    userInputs: AmspRecord[];
    assistant: AmspRecord[];
    toolOutputs: AmspRecord[];
  }[] = [];

  if (summarizeStep && !opts.skipSummarizeZeroTurns) {
    const emptyAutoEvicted =
      isAuto &&
      evictedPrefix.length === 0 &&
      priorSemanticBody === "" &&
      opts.syntheticResiduals.length === 0;

    if (isAuto && compactionState.consecutiveSummarizeFailures >= spec.maxConsecutiveFailures) {
      const code = compactionState.lastSummarizeErrorCode ?? "malformed";
      summarizeError = {
        errorCode: code,
        errorMessage: `Summarization skipped after ${compactionState.consecutiveSummarizeFailures} consecutive automatic failures (circuit breaker).`,
      };
    } else if (!emptyAutoEvicted) {
      summarizeRanOnEvicted = true;

      const writeCompactionPrompt = async (text: string): Promise<AmspRecord> => {
        const msg = userText(text);
        await callbacks.writeTrace(msg);
        return msg;
      };

      const promptText = buildSummarizePromptText({
        step: summarizeStep,
        evictedCount: evictedPrefix.length,
        retainedTail,
        focus: opts.focus,
        appendZeroRoundsInstruction:
          summarizeStep.maxRounds <= 0 && spec.appendDirectZeroRoundsInstruction,
      });

      type SummarizeAttemptOutcome =
        | { kind: "summary"; summary: string }
        | { kind: "failed"; errorCode: ErrorCode; errorMessage?: string }
        | { kind: "aborted" };

      let attemptOutcome: SummarizeAttemptOutcome;

      if (summarizeStep.model !== undefined) {
        // Out-of-band auxiliary model execution (`isolated: true`).
        const allowedTools = selectCompactionTools(
          opts.activeTools,
          opts.env,
          summarizeStep.maxRounds,
        );
        let isolatedHandle: IsolatedCompactionClientHandle | null = null;
        let setupErr: string | undefined;
        if (callbacks.createIsolatedClient) {
          try {
            isolatedHandle = await callbacks.createIsolatedClient({
              model: summarizeStep.model,
              tools: allowedTools,
            });
          } catch (err) {
            setupErr = err instanceof Error ? err.message : String(err);
          }
        }
        if (!isolatedHandle || typeof isolatedHandle.llm.setHistory !== "function") {
          attemptOutcome = {
            kind: "failed",
            errorCode: "unsupported",
            errorMessage:
              setupErr ??
              `Auxiliary compaction model ${summarizeStep.model.provider}/${summarizeStep.model.modelId} is not configured or does not support isolated history seeding.`,
          };
        } else {
          attemptOutcome = { kind: "failed", errorCode: "malformed" };
          let seed: ReturnType<typeof buildIsolatedSummarizeSeed> | null = null;
          let seedOk = false;
          try {
            seed = buildIsolatedSummarizeSeed({
              priorOpeningSemanticBody: priorSemanticBody,
              evictedTurns: evictedForIsolated,
              residualRecords: opts.syntheticResiduals,
              targetModel: {
                provider: isolatedHandle.provider,
                modelId: isolatedHandle.modelId,
              },
              targetVision: isolatedHandle.vision,
            });
            isolatedHandle.llm.setHistory(seed.seededHistory);
            seedOk = true;
          } catch (err) {
            attemptOutcome = {
              kind: "failed",
              errorCode: "invalid_input",
              errorMessage: err instanceof Error ? err.message : String(err),
            };
          }

          if (seed !== null && seedOk) {
            let requests = 0;
            let rounds = 0;
            let transport = 0;
            let input = [...seed.firstTurnPrefix, await writeCompactionPrompt(promptText)];

            for (;;) {
              if (opts.signal?.aborted) {
                attemptOutcome = { kind: "aborted" };
                break;
              }
              const turn = yield* callbacks.runIsolatedTurn(isolatedHandle.llm, input, {
                attempts: requests - rounds,
                provider: isolatedHandle.provider,
                modelId: isolatedHandle.modelId,
                retryInMs: (o) =>
                  isTransientOutcome(o) ? callbacks.retryDelayMs(transport + 1) : undefined,
                signal: opts.signal,
              });
              requests += 1;
              const r = turn.outcome;
              if (r.status === "aborted") {
                attemptOutcome = { kind: "aborted" };
                break;
              }
              if (r.status === "completed") {
                const text = turn.assistantSegments
                  .filter((m) => (m.payload as { type?: string }).type === "text")
                  .map((m) => (m.payload as TextPayload).text)
                  .join("");
                const called = turn.toolCalls.length > 0;
                const open = rounds < summarizeStep.maxRounds;
                const extracted = extractSummarizeStepOutput(
                  text,
                  called,
                  summarizeStep.stripAnalysis,
                );
                const toolResults = called
                  ? yield* callbacks.answerCompactionCalls(
                      turn.toolCalls,
                      open,
                      opts.approve,
                      opts.signal,
                    )
                  : [];
                if (opts.signal?.aborted) {
                  rounds += 1;
                  attemptOutcome = { kind: "aborted" };
                  break;
                }
                if (extracted !== null) {
                  attemptOutcome = { kind: "summary", summary: extracted };
                  break;
                }
                const reminder =
                  open && summarizeStep.reminder.trim() !== ""
                    ? fillReminder(summarizeStep.reminder, rounds + 1, summarizeStep.maxRounds)
                    : "";
                if (!open || (toolResults.length === 0 && reminder === "")) {
                  attemptOutcome = {
                    kind: "failed",
                    errorCode: "malformed",
                    errorMessage: called
                      ? "the response called tools instead of writing a summary"
                      : "the response contained no usable summary",
                  };
                  break;
                }
                rounds += 1;
                input =
                  reminder === ""
                    ? toolResults
                    : [...toolResults, await writeCompactionPrompt(reminder)];
                continue;
              }

              if (r.errorCode === "image_rejected" && hasInputImages(input)) {
                input = replaceInputImages(input);
                continue;
              }
              attemptOutcome = {
                kind: "failed",
                errorCode: r.errorCode ?? "malformed",
                ...(r.errorMessage !== undefined ? { errorMessage: r.errorMessage } : {}),
              };
              if (!isTransientOutcome(r) || callbacks.retryDelayMs(transport + 1) === undefined) {
                break;
              }
              transport += 1;
              if (!(await callbacks.backoff(transport, opts.signal))) {
                attemptOutcome = { kind: "aborted" };
                break;
              }
            }
            attemptsCount += Math.max(0, requests - rounds);
          }
        }
      } else if (opts.skipUnreachableInBandSummarize) {
        attemptOutcome = {
          kind: "failed",
          errorCode: "unsupported",
          errorMessage: "Outgoing model is unreachable for in-band summarization.",
        };
      } else {
        // In-band warm-prefix execution on the active client (NEVER mutating active client's committed history).
        let requests = 0;
        let rounds = 0;
        let transport = 0;
        let pending = [
          ...opts.foldedToolOutputs,
          ...(opts.preservePendingHumanInputs ? [] : opts.pendingHumanInputs),
          ...opts.syntheticResiduals,
        ];
        let input = [...pending, await writeCompactionPrompt(promptText)];
        attemptOutcome = { kind: "failed", errorCode: "malformed" };

        for (;;) {
          if (opts.signal?.aborted) {
            attemptOutcome = { kind: "aborted" };
            break;
          }
          const turn = yield* callbacks.runInBandTurn(input, {
            attempts: requests - rounds,
            retryInMs: (o) =>
              isTransientOutcome(o) ? callbacks.retryDelayMs(transport + 1) : undefined,
            approve: opts.approve,
            signal: opts.signal,
          });
          requests += 1;
          const r = turn.outcome;
          if (r.status === "aborted") {
            attemptOutcome = { kind: "aborted" };
            break;
          }
          if (r.status === "completed") {
            const text = turn.assistantSegments
              .filter((m) => (m.payload as { type?: string }).type === "text")
              .map((m) => (m.payload as TextPayload).text)
              .join("");
            const called = turn.toolCalls.length > 0;
            const open = rounds < summarizeStep.maxRounds;
            const extracted = extractSummarizeStepOutput(text, called, summarizeStep.stripAnalysis);
            pending = called
              ? yield* callbacks.answerCompactionCalls(
                  turn.toolCalls,
                  open,
                  opts.approve,
                  opts.signal,
                )
              : [];
            inBandCommittedTurns.push({
              userInputs: input.filter(
                (m) => (m.payload as { type?: string }).type !== "tool_call_output",
              ),
              assistant: [...turn.assistantSegments, ...turn.toolCalls],
              toolOutputs: [...pending],
            });
            pendingForRollback = [
              ...pending,
              ...(opts.preservePendingHumanInputs ? opts.pendingHumanInputs : []),
            ];

            if (opts.signal?.aborted) {
              rounds += 1;
              attemptOutcome = { kind: "aborted" };
              break;
            }
            if (extracted !== null) {
              attemptOutcome = { kind: "summary", summary: extracted };
              break;
            }
            const reminder =
              open && summarizeStep.reminder.trim() !== ""
                ? fillReminder(summarizeStep.reminder, rounds + 1, summarizeStep.maxRounds)
                : "";
            if (!open || (pending.length === 0 && reminder === "")) {
              attemptOutcome = {
                kind: "failed",
                errorCode: "malformed",
                errorMessage: called
                  ? "the response called tools instead of writing a summary"
                  : "the response contained no usable summary",
              };
              break;
            }
            rounds += 1;
            input = reminder === "" ? pending : [...pending, await writeCompactionPrompt(reminder)];
            continue;
          }

          if (r.errorCode === "image_rejected" && hasInputImages(input)) {
            input = replaceInputImages(input);
            continue;
          }
          attemptOutcome = {
            kind: "failed",
            errorCode: r.errorCode ?? "malformed",
            ...(r.errorMessage !== undefined ? { errorMessage: r.errorMessage } : {}),
          };
          if (!isTransientOutcome(r) || callbacks.retryDelayMs(transport + 1) === undefined) {
            break;
          }
          transport += 1;
          if (!(await callbacks.backoff(transport, opts.signal))) {
            attemptOutcome = { kind: "aborted" };
            break;
          }
        }
        attemptsCount += Math.max(0, requests - rounds);
        if (attemptOutcome.kind === "summary" && !opts.preservePendingHumanInputs) {
          inBandAbsorbedPending = true;
        }
      }

      // Head-trimming overflow recovery (`overflow_trim_head`) on an ephemeral isolated client (up to 3 retries).
      if (
        attemptOutcome.kind === "failed" &&
        attemptOutcome.errorCode === "rejected" &&
        summarizeStep.overflowTrimHead &&
        !opts.signal?.aborted &&
        callbacks.createIsolatedClient
      ) {
        let remainingEvicted = evictedForIsolated.map(cloneCanonicalTurn);
        let remainingOpening = priorSemanticBody;
        let totalTrimmedTurns = 0;

        for (let retry = 1; retry <= 3; retry++) {
          if (opts.signal?.aborted) {
            attemptOutcome = { kind: "aborted" };
            break;
          }
          if (remainingEvicted.length > 0) {
            const trimmed = trimOldestTwentyPercentTurns(remainingEvicted);
            remainingEvicted = trimmed.remaining;
            totalTrimmedTurns += trimmed.droppedCount;
            if (remainingEvicted.length === 0 && remainingOpening === "") {
              break;
            }
          } else if (remainingOpening !== "") {
            remainingOpening = "";
          } else {
            break;
          }

          let ephemeral: IsolatedCompactionClientHandle | null = null;
          try {
            ephemeral = await callbacks.createIsolatedClient({
              ...(summarizeStep.model !== undefined ? { model: summarizeStep.model } : {}),
              tools: [],
            });
          } catch {
            break;
          }
          if (!ephemeral || typeof ephemeral.llm.setHistory !== "function") {
            break;
          }

          let seed: ReturnType<typeof buildIsolatedSummarizeSeed>;
          try {
            seed = buildIsolatedSummarizeSeed({
              priorOpeningSemanticBody: remainingEvicted.length > 0 ? remainingOpening : "",
              evictedTurns: remainingEvicted,
              residualRecords: opts.syntheticResiduals,
              targetModel: {
                provider: ephemeral.provider,
                modelId: ephemeral.modelId,
              },
              targetVision: ephemeral.vision,
              trimmedTurnsCount: Math.max(1, totalTrimmedTurns),
            });
            ephemeral.llm.setHistory(seed.seededHistory);
          } catch {
            break;
          }

          const overflowPromptText = buildSummarizePromptText({
            step: summarizeStep,
            evictedCount: remainingEvicted.length,
            retainedTail,
            focus: opts.focus,
            appendZeroRoundsInstruction: true,
          });
          const overflowInput = [
            ...seed.firstTurnPrefix,
            await writeCompactionPrompt(overflowPromptText),
          ];

          const retryTurn = yield* callbacks.runIsolatedTurn(ephemeral.llm, overflowInput, {
            attempts: attemptsCount,
            ...(summarizeStep.model !== undefined
              ? { provider: ephemeral.provider, modelId: ephemeral.modelId }
              : {}),
            retryInMs: () => undefined,
            signal: opts.signal,
          });
          attemptsCount += 1;

          if (retryTurn.outcome.status === "aborted") {
            attemptOutcome = { kind: "aborted" };
            break;
          }
          if (retryTurn.outcome.status === "completed") {
            const text = retryTurn.assistantSegments
              .filter((m) => (m.payload as { type?: string }).type === "text")
              .map((m) => (m.payload as TextPayload).text)
              .join("");
            const extracted = extractSummarizeStepOutput(
              text,
              retryTurn.toolCalls.length > 0,
              summarizeStep.stripAnalysis,
            );
            if (extracted !== null) {
              attemptOutcome = { kind: "summary", summary: extracted };
              break;
            }
            attemptOutcome = {
              kind: "failed",
              errorCode: "malformed",
              errorMessage: "the response contained no usable summary",
            };
            break;
          }
          attemptOutcome = {
            kind: "failed",
            errorCode: retryTurn.outcome.errorCode ?? "malformed",
            ...(retryTurn.outcome.errorMessage !== undefined
              ? { errorMessage: retryTurn.outcome.errorMessage }
              : {}),
          };
          if (attemptOutcome.errorCode !== "rejected") {
            break;
          }
        }
      }

      if (attemptOutcome.kind !== "summary" && opts.signal?.aborted) {
        attemptOutcome = { kind: "aborted" };
      }

      if (attemptOutcome.kind === "aborted") {
        yield* callbacks.emitCompactionEnd(
          reason,
          "summarize",
          "aborted",
          attemptsCount > 0 ? { attempt: attemptsCount } : undefined,
        );
        return {
          status: "aborted",
          pending: pendingForRollback,
          inBandCommittedTurns,
        };
      }

      if (attemptOutcome.kind === "summary") {
        summaryBody = attemptOutcome.summary;
        compactionState.consecutiveSummarizeFailures = 0;
        delete compactionState.lastSummarizeErrorCode;
      } else {
        summarizeError = {
          errorCode: attemptOutcome.errorCode,
          ...(attemptOutcome.errorMessage !== undefined
            ? { errorMessage: attemptOutcome.errorMessage }
            : {}),
        };
        if (isAuto) {
          compactionState.consecutiveSummarizeFailures += 1;
          compactionState.lastSummarizeErrorCode = attemptOutcome.errorCode;
        }
      }
    }
  }

  // Stage 3: `restore_state` (confined working-state restoration).
  let restoredState: RestoredStateBundle | null = null;
  if (restoreStateStep) {
    restoredState = await collectRestoreState({
      step: restoreStateStep,
      evictedPrefix,
      allTurns: [...evictedPrefix, ...retainedTail],
      workspaceDir: opts.workspaceDir,
      sessionScratchpadDir: opts.sessionScratchpadDir,
      sessionId: opts.sessionId,
      env: opts.env,
      restorationPolicy: opts.restorationPolicy,
    });
  }

  // Open successor context BEFORE `compaction_end` so a broken opener leaves the current context intact.
  let opened: PipelineOpenedContext;
  try {
    opened = await callbacks.openNextContext();
  } catch (err) {
    const errorMessage = err instanceof Error ? err.message : String(err);
    if (isAuto) {
      compactionState.consecutiveFatalRotations += 1;
    }
    await persistCompactionState();
    yield* callbacks.emitCompactionEnd(reason, "summarize", "fatal", {
      ...(attemptsCount > 0 ? { attempt: attemptsCount } : {}),
      errorMessage,
    });
    return {
      status: "fatal",
      pending: pendingForRollback,
      inBandCommittedTurns,
      errorMessage,
    };
  }

  // Granular SDK capability gate: if target `opened.llm` lacks `setHistory`, convert `retainedTail`
  // into bounded turn excerpts instead of seeding history.
  const targetSupportsHistory = typeof opened.llm.setHistory === "function";
  const effectiveMeta = opened.sessionMeta ?? opts.activeContextMeta;
  const targetWindow = contextWindowFromMeta(effectiveMeta);
  const targetBaseTokens = estimateContextBaseTokens(opened.llm, effectiveMeta);
  const targetLimits = computeHeadroomLimits({
    contextWindow: targetWindow,
    effectiveThreshold: opened.maxContextLength ?? spec.maxContextLength,
    postTurnRatio: opened.postTurnRatio ?? spec.postTurnRatio,
  });

  const outcomeKind: OpeningOutcomeKind =
    summaryBody !== undefined
      ? "summary"
      : summarizeError !== undefined
        ? "fallback_error"
        : "zero_llm";

  // Determine `modelSwitchOrigin` when `handoffOverride` is a `[model_switch_from]` message
  // and no LLM summary was produced (`fallback_error` or `zero_llm`).
  let modelSwitchOrigin: ModelSwitchOrigin | undefined;
  if (
    outcomeKind !== "summary" &&
    opts.handoffOverride &&
    opts.handoffOverride.type === "model_msg"
  ) {
    const ht = (opts.handoffOverride.payload as { text?: string }).text ?? "";
    const parsedSwitch = parseModelSwitchMessage(ht);
    if (parsedSwitch) modelSwitchOrigin = parsedSwitch;
  }

  const effectiveCarriedItems = inBandAbsorbedPending ? [] : carriedItems;
  const effectiveCarriedRecords = inBandAbsorbedPending ? [] : carriedRecords;

  // Preserve exact legacy bare-note / `buildHandoff` path when `spec.fromCompiledPipeline` is false
  // (standalone `ContextEngine` tests without `steps`) and no pipeline-only features are active.
  const useLegacyFallbackBuilder =
    !spec.fromCompiledPipeline &&
    outcomeKind === "fallback_error" &&
    restoredState === null &&
    retainedTail.length === 0 &&
    !opts.focus;

  let traceOpening: AmspRecord | null;
  let wireOpeningRecord: AmspRecord | null;
  let survivingRetainedTail = targetSupportsHistory ? retainedTail : [];
  let noReclaimFloor = 0;

  if (useLegacyFallbackBuilder) {
    // Emit `compaction_end` first when `deps.buildHandoff` reads the closing Trace file (including `compaction_end`),
    // matching legacy `ContextEngine.rotate` order.
    compactionState.consecutiveFatalRotations = 0;
    await persistCompactionState();
    yield* callbacks.emitCompactionEnd(reason, "summarize", "completed", {
      ...(attemptsCount > 0 ? { attempt: attemptsCount } : {}),
      ...(summarizeError ?? {}),
    });
    const legacyBuilt =
      opts.handoffOverride ??
      (await callbacks.buildLegacyHandoff(spec.legacyHandoffTemplate, opts.closingTracePath));
    traceOpening = legacyBuilt;
    wireOpeningRecord = legacyBuilt;
  } else {
    const rawInitialTail = targetSupportsHistory ? retainedTail : [];
    const initialTailForTrim =
      rawInitialTail.length > 0 && opened.modelHasVision === false
        ? projectTurnsForModel(rawInitialTail, [], { targetVision: false }).turns
        : rawInitialTail;
    const initialEvictedForTrim = targetSupportsHistory
      ? evictedPrefix
      : [...evictedPrefix, ...retainedTail];

    const survivingSyntheticForNext = summaryBody !== undefined ? [] : [...opts.syntheticResiduals];

    const trimResult = runIterativeHeadroomTrim({
      limits: targetLimits,
      targetBaseTokens,
      assembly: {
        outcome: outcomeKind,
        ...(summaryBody !== undefined ? { summaryBody } : {}),
        ...(fallbackStep?.template !== undefined
          ? { customHandoffTemplate: fallbackStep.template }
          : {}),
        defaultZeroLlmTemplate: spec.zeroLlmHandoffNote ?? DEFAULT_ZERO_LLM_HANDOFF_NOTE,
        defaultErrorTemplate: spec.defaultErrorHandoffNote ?? DEFAULT_COMPACTION_HANDOFF_NOTE,
        ...(summarizeError?.errorCode !== undefined ? { errorCode: summarizeError.errorCode } : {}),
        ...(summarizeError?.errorMessage !== undefined
          ? { errorMessage: summarizeError.errorMessage }
          : {}),
        evictedPrefix: initialEvictedForTrim,
        retainedTail: initialTailForTrim,
        restoredState,
        ...(opts.focus !== undefined ? { focus: opts.focus } : {}),
        carriedItems: effectiveCarriedItems,
        ...(opts.closingTracePath !== undefined ? { tracePath: opts.closingTracePath } : {}),
        workspaceDir: opts.workspaceDir,
        ...(modelSwitchOrigin !== undefined ? { modelSwitchOrigin } : {}),
      },
      summarizeRanOnEvicted,
      sessionId: opts.sessionId,
      closingShardIndex: opts.closingShardIndex,
      shardTotalTurns: nextShardTotalTurns,
      allMaskedSlots,
      allStrippedImageSlots,
      extraPendingInputs: survivingSyntheticForNext,
    });

    // Preserve exact `[model_switch_from]` or custom `handoffOverride` on fallback_error when no extra sections/slices/focus/carried items apply.
    const hasNonEmptyRestored =
      restoredState !== null &&
      restoredState !== undefined &&
      (restoredState.userMessages.length > 0 ||
        restoredState.fileCandidates.length > 0 ||
        Boolean(restoredState.scratchpad?.planContent) ||
        (restoredState.scratchpad?.fileListing.length ?? 0) > 0 ||
        Boolean(restoredState.backgroundTasksSection));
    const usedVerbatimHandoffOverride =
      outcomeKind === "fallback_error" &&
      Boolean(opts.handoffOverride) &&
      !hasNonEmptyRestored &&
      trimResult.retainedTail.length === 0 &&
      effectiveCarriedItems.length === 0 &&
      !opts.focus;
    if (usedVerbatimHandoffOverride) {
      traceOpening = opts.handoffOverride!;
    } else {
      traceOpening = trimResult.openingMessage;
    }
    const pendingTrimState: PendingTurnOneTrimState | null = usedVerbatimHandoffOverride
      ? null
      : {
          outcome: outcomeKind,
          ...(summaryBody !== undefined ? { summaryBody } : {}),
          ...(fallbackStep?.template !== undefined
            ? { customHandoffTemplate: fallbackStep.template }
            : {}),
          defaultZeroLlmTemplate: spec.zeroLlmHandoffNote ?? DEFAULT_ZERO_LLM_HANDOFF_NOTE,
          defaultErrorTemplate: spec.defaultErrorHandoffNote ?? DEFAULT_COMPACTION_HANDOFF_NOTE,
          ...(summarizeError?.errorCode !== undefined
            ? { errorCode: summarizeError.errorCode }
            : {}),
          ...(summarizeError?.errorMessage !== undefined
            ? { errorMessage: summarizeError.errorMessage }
            : {}),
          evictedPrefix: trimResult.evictedPrefix,
          restoredState: trimResult.restoredState,
          ...(opts.focus !== undefined ? { focus: opts.focus } : {}),
          carriedItems: effectiveCarriedItems,
          carriedRecords: [...effectiveCarriedRecords],
          ...(opts.closingTracePath !== undefined ? { tracePath: opts.closingTracePath } : {}),
          ...(modelSwitchOrigin !== undefined ? { modelSwitchOrigin } : {}),
          summarizeRanOnEvicted,
          closingShardIndex: opts.closingShardIndex,
        };

    survivingRetainedTail = trimResult.retainedTail;
    const prevStateSnapshot = { ...compactionState };
    compactionState.consecutiveFatalRotations = 0;
    compactionState.noReclaimArmed = trimResult.exceededHardLimit;
    noReclaimFloor = trimResult.exceededHardLimit ? trimResult.minimalTotal : 0;
    if (noReclaimFloor > 0) {
      compactionState.noReclaimFloor = noReclaimFloor;
    } else {
      delete compactionState.noReclaimFloor;
    }

    // Extract `openingWithoutCarried` from `traceOpening` so carried human items appear once on the wire.
    wireOpeningRecord = traceOpening;
    if (traceOpening !== null && effectiveCarriedItems.length > 0) {
      const rawText = (traceOpening.payload as { text?: string }).text ?? "";
      const { openingWithoutCarried } = extractCarriedUserRequest(rawText);
      wireOpeningRecord =
        openingWithoutCarried !== "" ? userText(openingWithoutCarried, "harness") : null;
    }

    const survivingSynthetics = summaryBody !== undefined ? [] : [...opts.syntheticResiduals];
    const promotedRetained = promoteLocalTurnsToShard(
      survivingRetainedTail,
      opts.sessionId,
      opts.closingShardIndex,
    );
    const qualifiedMasks = qualifyLocalSlotKeys(allMaskedSlots, opts.closingShardIndex);
    const qualifiedStrips = qualifyLocalSlotKeys(allStrippedImageSlots, opts.closingShardIndex);

    let seededCarryOver: AmspRecord[] | null = null;
    try {
      // Seed candidate client BEFORE staging/committing closure so a `setHistory` throw never
      // leaves the closing shard marked completed while the live Session stays on the old context.
      if (promotedRetained.length > 0 && targetSupportsHistory) {
        const targetModel = modelFromMeta(effectiveMeta);
        const projected = projectTurnsForModel(promotedRetained, [], {
          ...(targetModel !== undefined ? { targetModel } : {}),
          ...(opened.modelHasVision !== undefined ? { targetVision: opened.modelHasVision } : {}),
        });
        const { history, carryOver } = assembleHistoryAndCarryOver({
          priorOpening: wireOpeningRecord,
          retainedTurns: projected.turns,
          localTurns: [],
          carriedUserInputs: effectiveCarriedRecords,
          pendingUserInputs: survivingSynthetics,
        });
        opened.llm.setHistory!(history);
        seededCarryOver = carryOver;
      }

      if (opts.closingTracePath) {
        const staged = await stageClosureCheckpointEntry(opts.closingTracePath, {
          commitKind: "compaction",
          ...(beginTimestamp !== undefined ? { compactionBeginTimestamp: beginTimestamp } : {}),
          mode: "summarize",
          ...(opts.isModelSwitch && modelFromMeta(opened.sessionMeta) !== undefined
            ? { isModelSwitch: true, targetModel: modelFromMeta(opened.sessionMeta)! }
            : {}),
          ...(traceOpening !== null ? { openingMessage: traceOpening } : {}),
          pendingInputsAtClosure: [...effectiveCarriedRecords],
          syntheticResiduals: survivingSyntheticForNext,
          sessionTokens: opts.sessionTokens,
          compactionState: { ...compactionState },
          ...(summarizeError?.errorCode !== undefined
            ? { errorCode: summarizeError.errorCode }
            : {}),
          ...(summarizeError?.errorMessage !== undefined
            ? { errorMessage: summarizeError.errorMessage }
            : {}),
        });
        if (
          staged === null &&
          parseShardFilename(opts.closingTracePath.split(/[\\/]/).pop() ?? "") !== null
        ) {
          throw new Error("Failed to stage summarize closure checkpoint.");
        }
      }

      const endDetail = {
        ...(attemptsCount > 0 ? { attempt: attemptsCount } : {}),
        ...(summarizeError ?? {}),
      };
      if (callbacks.commitCompactionEndStrict) {
        const committedEnd = await callbacks.commitCompactionEndStrict(
          reason,
          "summarize",
          endDetail,
        );
        if (committedEnd === null) {
          throw new Error("Failed to persist compaction_end to Trace.");
        }
        await persistCompactionState();
        yield committedEnd;
      } else {
        await persistCompactionState();
        yield* callbacks.emitCompactionEnd(reason, "summarize", "completed", endDetail);
      }
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : String(err);
      Object.assign(compactionState, prevStateSnapshot);
      if (isAuto) {
        compactionState.consecutiveFatalRotations += 1;
      }
      await persistCompactionState();
      yield* callbacks.emitCompactionEnd(reason, "summarize", "fatal", {
        ...(attemptsCount > 0 ? { attempt: attemptsCount } : {}),
        errorMessage,
      });
      return {
        status: "fatal",
        pending: pendingForRollback,
        inBandCommittedTurns,
        errorMessage,
      };
    }

    if (seededCarryOver !== null) {
      return {
        status: "completed",
        opened,
        traceOpening,
        wirePendingOpening: null,
        nextCarryOver: seededCarryOver,
        retainedTurns: promotedRetained,
        shardTotalTurns: nextShardTotalTurns,
        retainedMaskedSlots: qualifiedMasks,
        retainedStrippedImageSlots: qualifiedStrips,
        noReclaimFloor,
        pendingTrimState,
      };
    }

    return {
      status: "completed",
      opened,
      traceOpening,
      wirePendingOpening: wireOpeningRecord,
      nextCarryOver: [...effectiveCarriedRecords, ...survivingSynthetics],
      retainedTurns: [],
      shardTotalTurns: new Map(),
      retainedMaskedSlots: [],
      retainedStrippedImageSlots: [],
      noReclaimFloor,
      pendingTrimState,
    };
  }

  return {
    status: "completed",
    opened,
    traceOpening,
    wirePendingOpening: wireOpeningRecord,
    nextCarryOver: [
      ...effectiveCarriedRecords,
      ...(summaryBody !== undefined ? [] : [...opts.syntheticResiduals]),
    ],
    retainedTurns: [],
    shardTotalTurns: new Map(),
    retainedMaskedSlots: [],
    retainedStrippedImageSlots: [],
    noReclaimFloor,
  };
}

// ---------------------------------------------------------------------------
// Cold-cache `pre_turn` execution helper
// ---------------------------------------------------------------------------

export interface PreTurnEvaluationInput {
  config: CompiledPreTurnMaskObservations;
  elapsedIdleMs: number;
  priorOpening: AmspRecord | null;
  retainedTurns: readonly CanonicalTurn[];
  localTurns: readonly CanonicalTurn[];
  existingMaskedSlots: readonly string[];
  existingStrippedImageSlots: readonly string[];
  workspaceDir: string;
  activeModel?: { provider: string; modelId: string };
  targetVision?: boolean;
}

export interface PreTurnEvaluationResult {
  maskedRetainedTurns: CanonicalTurn[];
  maskedLocalTurns: CanonicalTurn[];
  newlyMaskedSlots: string[];
  newlyStrippedImageSlots: string[];
  allMaskedSlots: string[];
  allStrippedImageSlots: string[];
  newHistory: AmspRecord[];
  finalTurnToolOutputs: AmspRecord[];
  savedTokens: number;
}

/**
 * Evaluates cold-cache `pre_turn.mask_observations` before attempt 1 of an ordinary ReAct turn.
 * Returns `null` when inside the `idle_minutes` cache window or below `min_savings_tokens`.
 */
export function evaluateColdCachePreTurn(
  input: PreTurnEvaluationInput,
): PreTurnEvaluationResult | null {
  const requiredIdleMs = input.config.idleMinutes * 60_000;
  if (input.elapsedIdleMs < requiredIdleMs) {
    return null;
  }
  const combinedTurns = [...input.retainedTurns, ...input.localTurns];
  if (combinedTurns.length === 0) return null;

  const maskResult = evaluateObservationMasking(combinedTurns, input.config, {
    workspaceDir: input.workspaceDir,
    existingMaskedSlots: input.existingMaskedSlots,
    existingStrippedImageSlots: input.existingStrippedImageSlots,
  });

  if (
    maskResult.savedTokens < input.config.minSavingsTokens ||
    (maskResult.newlyMaskedSlots.length === 0 && maskResult.newlyStrippedImageSlots.length === 0)
  ) {
    return null;
  }

  const retainedLen = input.retainedTurns.length;
  const maskedRetainedTurns = maskResult.turns.slice(0, retainedLen);
  const maskedLocalTurns = maskResult.turns.slice(retainedLen);

  const projected = projectTurnsForModel(maskResult.turns, [], {
    ...(input.activeModel !== undefined ? { targetModel: input.activeModel } : {}),
    ...(input.targetVision !== undefined ? { targetVision: input.targetVision } : {}),
  });
  const { history, carryOver } = assembleHistoryAndCarryOver({
    priorOpening: input.priorOpening,
    retainedTurns: projected.turns.slice(0, retainedLen),
    localTurns: projected.turns.slice(retainedLen),
    pendingUserInputs: [],
  });

  return {
    maskedRetainedTurns,
    maskedLocalTurns,
    newlyMaskedSlots: maskResult.newlyMaskedSlots,
    newlyStrippedImageSlots: maskResult.newlyStrippedImageSlots,
    allMaskedSlots: maskResult.allMaskedSlots,
    allStrippedImageSlots: maskResult.allStrippedImageSlots,
    newHistory: history,
    finalTurnToolOutputs: carryOver,
    savedTokens: maskResult.savedTokens,
  };
}

/**
 * Reconstructs `PendingTurnOneTrimState` from a `sender: "harness"` opening record after process
 * restart before `_002.jsonl` publication so Turn-1 headroom re-trimming works identically across
 * uninterrupted and resumed Sessions.
 */
export function reconstructTrimStateFromOpening(
  openingRecord: AmspRecord | null,
  closingShardIndex: number,
  workspaceDir: string,
): PendingTurnOneTrimState | null {
  if (!openingRecord || openingRecord.type !== "model_msg") return null;
  const p = openingRecord.payload as { type?: string; text?: string; sender?: TextSender };
  if (p.type !== "text" || typeof p.text !== "string" || p.sender !== "harness") return null;

  const { openingWithoutCarried, carriedItems } = extractCarriedUserRequest(p.text);
  const carriedRecords = carriedItems.map((it) =>
    it.sender !== undefined ? userText(it.text, it.sender) : userText(it.text),
  );
  const modelSwitchOrigin = parseModelSwitchMessage(openingWithoutCarried) ?? undefined;
  const traceMatch = /^Trace file of the compacted context [^:\n]*:\s*(\S[^\n]*)$/m.exec(
    openingWithoutCarried,
  );
  const body = extractOpeningSemanticBody(
    openingWithoutCarried !== "" ? userText(openingWithoutCarried, "harness") : null,
  );
  if (body === "" && carriedItems.length === 0) return null;

  const headingRe =
    /(?:^|\n)(?=## (?:Recent user requests|Restored workspace files|Session scratchpad|Running background tasks|Compaction focus)\b)/g;
  const splitIndices: number[] = [];
  for (const m of body.matchAll(headingRe)) {
    splitIndices.push(m.index! + (body[m.index!] === "\n" ? 1 : 0));
  }

  let summaryBody = splitIndices.length > 0 ? body.slice(0, splitIndices[0]!).trim() : body.trim();
  const userMessages: string[] = [];
  const fileCandidates: RestoredStateBundle["fileCandidates"] = [];
  let scratchpad: RestoredStateBundle["scratchpad"];
  let backgroundTasksSection: string | undefined;
  let focus: string | undefined;

  for (let i = 0; i < splitIndices.length; i++) {
    const start = splitIndices[i]!;
    const end = i + 1 < splitIndices.length ? splitIndices[i + 1]! : body.length;
    const chunk = body.slice(start, end).trim();
    if (chunk.startsWith("## Recent user requests\n")) {
      const rest = chunk.slice("## Recent user requests\n".length).trim();
      for (const item of rest.split(/\n\n(?=\d+\.\s)/)) {
        const stripped = item.replace(/^\d+\.\s*/, "").trim();
        if (stripped) userMessages.push(stripped);
      }
    } else if (chunk.startsWith("## Restored workspace files\n")) {
      const rest = chunk.slice("## Restored workspace files\n".length).trim();
      const blockRe =
        /(?:^|\n)### ([^\n]+?)( \(truncated\))?\n```\n([\s\S]*?)\n```(?=\n\n### |\s*$)/g;
      for (const bm of rest.matchAll(blockRe)) {
        const displayPath = bm[1]!.trim();
        const truncated = bm[2] !== undefined;
        const sliceText = bm[3]!;
        fileCandidates.push({
          canonicalPath: `${workspaceDir.replace(/\/$/, "")}/${displayPath}`,
          displayPath,
          sliceText,
          lineCount: sliceText === "" ? 0 : sliceText.split("\n").length,
          truncated,
        });
      }
    } else if (chunk.startsWith("## Session scratchpad\n")) {
      const rest = chunk.slice("## Session scratchpad\n".length).trim();
      let planContent: string | undefined;
      let planTruncated = false;
      const fileListing: { relPath: string; sizeBytes: number }[] = [];
      const planMatch =
        /^### PLAN\.md( \(truncated\))?\n([\s\S]*?)(?=\n\n### Scratchpad files\n|$)/.exec(rest);
      if (planMatch) {
        planTruncated = planMatch[1] !== undefined;
        planContent = planMatch[2]!;
      }
      const listIdx = rest.indexOf("### Scratchpad files\n");
      if (listIdx >= 0) {
        const listBody = rest.slice(listIdx + "### Scratchpad files\n".length).trim();
        for (const line of listBody.split("\n")) {
          const lm = /^- (.+) \((\d+) bytes\)$/.exec(line.trim());
          if (lm) fileListing.push({ relPath: lm[1]!, sizeBytes: Number(lm[2]) });
        }
      }
      if (planContent !== undefined || fileListing.length > 0) {
        scratchpad = {
          ...(planContent !== undefined ? { planContent, planTruncated } : {}),
          fileListing,
        };
      }
    } else if (chunk.startsWith("## Running background tasks")) {
      backgroundTasksSection = chunk;
    } else if (chunk.startsWith("## Compaction focus\n")) {
      focus = chunk.slice("## Compaction focus\n".length).trim();
    }
  }

  const hasRestored =
    userMessages.length > 0 ||
    fileCandidates.length > 0 ||
    scratchpad !== undefined ||
    backgroundTasksSection !== undefined;
  const restoredState: RestoredStateBundle | null = hasRestored
    ? {
        userMessages,
        fileCandidates,
        maxFiles: fileCandidates.length,
        maxTotalFileTokens: Number.MAX_SAFE_INTEGER,
        ...(scratchpad !== undefined ? { scratchpad } : {}),
        ...(backgroundTasksSection !== undefined ? { backgroundTasksSection } : {}),
      }
    : null;

  if (!summaryBody) summaryBody = "Prior conversation compacted.";

  return {
    outcome: "summary",
    summaryBody,
    evictedPrefix: [],
    restoredState,
    ...(focus !== undefined ? { focus } : {}),
    carriedItems,
    carriedRecords,
    ...(traceMatch?.[1] !== undefined ? { tracePath: traceMatch[1] } : {}),
    ...(modelSwitchOrigin !== undefined ? { modelSwitchOrigin } : {}),
    summarizeRanOnEvicted: true,
    closingShardIndex: Math.max(1, closingShardIndex),
  };
}
