/**
 * Fixed 4-stage session compaction pipeline runner (PRFC-0046).
 *
 * Stage 1: Upfront `retain_tokens` fitting + deterministic `prune_tool_outputs`
 *          (skipping Stage 2 completely on automatic pressure triggers when pruning brings
 *          projected context `<= floor(0.75 * active_trigger)` and `< window_ceiling`).
 * Stage 2: Summarization (in-band warm prefix by default, single-shot `summarize_model` with
 *          warning+fallback, model-switch summarization on the outgoing model, overflow head-trim retry,
 *          analysis-block stripping, and summarize-failure circuit breaker).
 * Stage 3: Authorized, confined working-state restoration (`restore_state`).
 * Stage 4: Headroom bounding & durable AMSP closing-span commit (writing the assembled opening
 *          and exact carried `model_msg` turns right before `compaction_end(status: "completed")`).
 */
import path from "node:path";
import {
  extractCarriedUserRequest,
  MARKER_TAGS,
  parseInPlaceModelSwitch,
  parseModelSwitchMessage,
  startsWithMarker,
  unwrapSyntheticBlock,
} from "@prismshadow/amsp/markers";
import type { CarriedUserRequestItem, ModelSwitchOrigin } from "@prismshadow/amsp/markers";
import { compactionEnd, isCompleteModelMessage, userText } from "@prismshadow/amsp/records";
import type {
  AmspRecord,
  CompactionEndPayload,
  CompactionMode,
  CompactionReason,
  ErrorCode,
  SessionMetaPayload,
  StopReason,
  TokenCounts,
  ToolCallPayload,
} from "@prismshadow/amsp/records";
import type { ApproveFn, EnvironmentInterface, ToolDefinition } from "../../interfaces/index.js";
import type { LLMInterface } from "../../interfaces/llm.js";
import {
  approximateMessagesTokens,
  approximateTokens,
  resolveContextWindow,
} from "../../llm/context-limits.js";
import {
  DEFAULT_POST_PRUNE_BUDGET_RATIO,
  DEFAULT_ZERO_LLM_HANDOFF_NOTE,
} from "../../state/compaction-config.js";
import type { ResolvedCompactionPolicy } from "../../state/compaction-config.js";
import { COMPACTION_SCRATCHPAD_PLACEHOLDER } from "../../state/default-config.js";
import {
  applyCircuitBreakerTransition,
  assembleHistoryAndCarryOver,
  cloneCanonicalTurn,
  flattenCarriedTurnsToRecords,
} from "./canonical-turns.js";
import {
  computeHeadroomLimits,
  estimateFirstRequestTotalTokens,
  runIterativeHeadroomTrim,
} from "./headroom.js";
import type { HeadroomLimits } from "./headroom.js";
import { partitionRetainedTail } from "./keep-tail.js";
import { approximateCanonicalTurnTokens, evaluateToolOutputPruning } from "./mask-observations.js";
import { assembleOpeningMessage } from "./opening-assembly.js";
import type { OpeningOutcomeKind } from "./opening-assembly.js";
import { collectRestoreState, renderRestoredStateSections } from "./restore-state.js";
import type { RestoredStateBundle } from "./restore-state.js";
import { hasInputImages, replaceInputImages } from "../rejected-images.js";
import {
  buildIsolatedSummarizeSeed,
  buildSummarizePromptText,
  extractSummarizeStepOutput,
  trimOldestTwentyPercentTurns,
} from "./summarize-step.js";
import type {
  CanonicalTurn,
  CompactionRuntimeState,
  IsolatedCompactionClientHandle,
  IsolatedCompactionClientRequest,
  RestorationPolicy,
} from "./types.js";
import { projectTurnsForModel } from "./wire-projection.js";

const MAX_OVERFLOW_TRIM_RETRIES = 3;

export interface CompactionTurnResult {
  status: StopReason;
  errorCode?: ErrorCode;
  errorMessage?: string;
  text: string;
  toolCalls: AmspRecord<ToolCallPayload>[];
  assistantRecords: AmspRecord[];
}

export interface PipelineOpenedContext {
  llm: LLMInterface;
  sessionMeta?: SessionMetaPayload;
  modelHasVision?: boolean;
  maxTurns?: number;
  maxContextLength?: number;
  postTurnRatio?: number;
  records: AmspRecord[];
  /** Called if compaction commits durably (adopts target environment/hooks). */
  onCommit?: () => void;
  /** Called if compaction aborts or fails after `openNextContext()` (discards staged target). */
  onAbort?: () => void;
}

/** What a `compaction_end` carries beyond its reason, mode and status. */
export interface CompactionEndDetail {
  attempt?: number;
  errorCode?: ErrorCode;
  errorMessage?: string;
  /** The text the next context opens with where no summary could be had. */
  handoff?: { text: string; tracePath?: string };
}

export interface PipelineRunnerCallbacks {
  emitCompactionBegin(
    reason: CompactionReason,
    mode: CompactionMode,
  ): AsyncGenerator<AmspRecord, string | undefined>;
  emitCompactionEnd(
    reason: CompactionReason,
    mode: CompactionMode,
    status: StopReason,
    detail?: CompactionEndDetail,
  ): AsyncGenerator<AmspRecord, void>;
  /** Strictly writes a record to Trace before `compaction_end` commits; returns false on write error. */
  writeTraceStrict?(msg: AmspRecord): Promise<boolean>;
  commitCompactionEndStrict?(
    reason: CompactionReason,
    mode: CompactionMode,
    detail?: CompactionEndDetail,
  ): Promise<AmspRecord | null>;
  writeTrace(msg: AmspRecord): Promise<void>;
  /**
   * One request on the running context's own client. `attempt` is its 1-based ordinal among the
   * span's requests that are no tool round; `rung` is the reconnect wait that would follow it.
   */
  runInBandTurn(
    input: AmspRecord[],
    opts: { signal?: AbortSignal; attempt: number; rung: number },
  ): AsyncGenerator<AmspRecord, CompactionTurnResult>;
  runIsolatedTurn(
    llm: LLMInterface,
    input: AmspRecord[],
    opts: {
      signal?: AbortSignal;
      attempt: number;
      stream: boolean;
      provider?: string;
      modelId?: string;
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
  buildLegacyHandoff(
    template: string | undefined,
    tracePath: string | undefined,
    /** The `compaction_end` about to be written: the note quotes its error pair. */
    closing: AmspRecord<CompactionEndPayload>,
  ): AmspRecord | Promise<AmspRecord>;
  createIsolatedClient?(
    req: IsolatedCompactionClientRequest,
  ): Promise<IsolatedCompactionClientHandle | null>;
  /** Optional hook invoked right before `opened.onCommit()` (e.g. persisting `session_update` before adopting a switched model). */
  beforeCommit?(): Promise<void>;
  onWarning?(message: string): void;
}

export interface ExecutePipelineOptions {
  reason: CompactionReason;
  policy: ResolvedCompactionPolicy;
  /** Optional mode override (a model switch always summarizes). */
  modeOverride?: CompactionMode;
  /** True when triggered by the post-turn soft ratio (`post_turn_threshold` is the active trigger). */
  isPostTurnTrigger?: boolean;
  priorOpening: AmspRecord | null;
  committedTurns: readonly CanonicalTurn[];
  foldedToolOutputs: readonly AmspRecord[];
  pendingHumanInputs: readonly AmspRecord[];
  syntheticResiduals: readonly AmspRecord[];
  focus?: string;
  isModelSwitch?: boolean;
  preservePendingHumanInputs?: boolean;
  skipUnreachableInBandSummarize?: boolean;
  signal?: AbortSignal;
  approve: ApproveFn;
  compactionState: CompactionRuntimeState;
  sessionTokens: TokenCounts;
  sessionId: string;
  closingTracePath?: string;
  workspaceDir: string;
  sessionScratchpadDir?: string;
  activeContextMeta?: SessionMetaPayload;
  activeBaseTokens?: number;
  activeTools: readonly ToolDefinition[];
  env?: EnvironmentInterface;
  restorationPolicy?: RestorationPolicy;
  /** Evaluated fresh at Stage 3 so approval/tool changes during Stage 2 take effect immediately. */
  resolveRestorationPolicy?: () => RestorationPolicy | undefined;
  handoffOverride?: AmspRecord;
  /** Caller's explicit `handoffNote` setting when configured (`undefined` = built-in default). */
  rawHandoffTemplate?: string;
  callbacks: PipelineRunnerCallbacks;
}

export interface PendingTurnOneTrimState {
  limits: HeadroomLimits;
  targetBaseTokens: number;
  outcome: OpeningOutcomeKind;
  summaryBody?: string;
  customHandoffTemplate?: string;
  defaultZeroLlmTemplate?: string;
  defaultErrorTemplate?: string;
  errorCode?: ErrorCode;
  errorMessage?: string;
  evictedPrefix: CanonicalTurn[];
  retainedTail: CanonicalTurn[];
  restoredState: RestoredStateBundle | null;
  focus?: string;
  carriedItems: CarriedUserRequestItem[];
  tracePath?: string;
  workspaceDir: string;
  modelSwitchOrigin?: ModelSwitchOrigin;
  summarizeRanOnEvicted: boolean;
}

export type ExecutePipelineResult =
  | {
      status: "completed";
      opened: PipelineOpenedContext;
      traceOpening: AmspRecord | null;
      /** Wire opening (stripped of `[Carried user request]`) for `activePriorOpening` tracking. */
      wirePendingOpening?: AmspRecord | null;
      /**
       * Opening to prepend to the next request ONLY when it was NOT already seeded into
       * `opened.llm.setHistory(...)` (i.e. `null` when `setHistory` already starts with the opening).
       */
      pendingOpening?: AmspRecord | null;
      /**
       * Exact `carryOver` returned by `assembleHistoryAndCarryOver` after seeding `opened.llm`
       * (holds trailing `toolOutputs` of the last carried turn, never duplicating the opening).
       */
      postRotationCarryOver?: AmspRecord[];
      carriedTurns: CanonicalTurn[];
      pendingTrimState?: PendingTurnOneTrimState | null;
      noReclaimFloor: number;
      skippedLlmByPruning?: boolean;
      usedFallback?: boolean;
    }
  | {
      status: "aborted" | "fatal";
      errorMessage?: string;
      inBandCommittedTurns: {
        userInputs: AmspRecord[];
        assistant: AmspRecord[];
        toolOutputs: AmspRecord[];
      }[];
      /** When defined, replaces the caller's initial carry-over (e.g. after a committed compaction reply absorbed folded outputs or answered tool calls). */
      remainingCarryOver?: AmspRecord[];
    };

function messageOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function estimateContextBaseTokens(
  meta: SessionMetaPayload | undefined,
  tools: readonly ToolDefinition[],
): number {
  const sysTokens = meta?.system_prompt ? approximateTokens(meta.system_prompt) : 0;
  const toolsTokens = tools.length > 0 ? approximateTokens(JSON.stringify(tools)) : 0;
  return sysTokens + toolsTokens;
}

function extractEmittedTools(
  records: readonly AmspRecord[] | undefined,
): ToolDefinition[] | undefined {
  if (!records) return undefined;
  for (const r of records) {
    if (r.type === "event_msg") {
      const p = r.payload as { type?: string; tools?: ToolDefinition[] };
      if (p.type === "tool_list_ready" && Array.isArray(p.tools)) {
        return p.tools;
      }
    }
  }
  return undefined;
}

function resolveTargetBaseTokens(
  opened: PipelineOpenedContext | undefined,
  fallbackMeta: SessionMetaPayload | undefined,
  fallbackTools: readonly ToolDefinition[],
  fallbackBaseTokens?: number,
): number {
  if (
    typeof opened?.llm?.baseInputTokens === "number" &&
    Number.isFinite(opened.llm.baseInputTokens) &&
    opened.llm.baseInputTokens > 0
  ) {
    return opened.llm.baseInputTokens;
  }
  if (opened === undefined && typeof fallbackBaseTokens === "number" && fallbackBaseTokens > 0) {
    return fallbackBaseTokens;
  }
  const destMeta = opened?.sessionMeta ?? fallbackMeta;
  const destTools = extractEmittedTools(opened?.records) ?? fallbackTools;
  return estimateContextBaseTokens(destMeta, destTools);
}

function projectForDestination(
  turns: readonly CanonicalTurn[],
  opened: PipelineOpenedContext | undefined,
  fallbackMeta: SessionMetaPayload | undefined,
): CanonicalTurn[] {
  if (turns.length === 0) return [];
  const destMeta = opened?.sessionMeta ?? fallbackMeta;
  if (!destMeta) return turns.map(cloneCanonicalTurn);
  const projected = projectTurnsForModel(turns, [], {
    targetModel: { provider: destMeta.provider, modelId: destMeta.model_id },
    ...(opened?.modelHasVision !== undefined ? { targetVision: opened.modelHasVision } : {}),
  });
  return projected.turns;
}

function isContextOverflowRejection(result: CompactionTurnResult): boolean {
  if (result.errorCode !== "rejected") return false;
  const msg = (result.errorMessage ?? "").toLowerCase();
  if (msg === "") return false;
  // Never treat schema, tool, or parameter errors as prompt overflow.
  if (
    /\b(schema|invalid_param|invalid_argument|unsupported_parameter|unknown parameter|invalid tool|tool_use)\b/.test(
      msg,
    )
  ) {
    return false;
  }
  return (
    /\b413\b/.test(msg) ||
    msg.includes("context length") ||
    msg.includes("context_length") ||
    msg.includes("maximum context") ||
    msg.includes("too many tokens") ||
    msg.includes("prompt is too long") ||
    msg.includes("prompt too long") ||
    msg.includes("token limit") ||
    msg.includes("input is too long") ||
    msg.includes("exceeds the model") ||
    msg.includes("request too large") ||
    msg.includes("payload too large")
  );
}

function extractCarriedItems(inputs: readonly AmspRecord[]): CarriedUserRequestItem[] {
  const items: CarriedUserRequestItem[] = [];
  for (const m of inputs) {
    if (!isCompleteModelMessage(m)) continue;
    const p = m.payload as { type?: string; role?: string; text?: string; sender?: string };
    if (p.type === "text" && p.role === "user" && typeof p.text === "string") {
      if (unwrapSyntheticBlock(p.text) !== null) continue;
      items.push({
        text: p.text,
        ...(p.sender !== undefined ? { sender: p.sender as CarriedUserRequestItem["sender"] } : {}),
      });
    }
  }
  return items;
}

function extractPriorOpeningSemanticBody(priorOpening: AmspRecord | null): string {
  if (!priorOpening || !isCompleteModelMessage(priorOpening)) return "";
  const p = priorOpening.payload as { type?: string; text?: string };
  if (p.type !== "text" || typeof p.text !== "string") return "";
  const { openingWithoutCarried } = extractCarriedUserRequest(p.text);
  return openingWithoutCarried.trim();
}

function extractPriorOpeningInnerBody(priorOpening: AmspRecord | null): string | undefined {
  const semantic = extractPriorOpeningSemanticBody(priorOpening);
  if (semantic === "") return undefined;
  const stripped = semantic
    .replace(new RegExp(`^\\[${MARKER_TAGS.contextSummary}\\]\\n?`), "")
    .replace(new RegExp(`\\n?\\[/${MARKER_TAGS.contextSummary}\\]$`), "")
    .trim();
  return stripped !== "" ? stripped : undefined;
}

/** An opening, marked as the harness's own text: replay trusts only such a one. */
export function ensureHarnessSender(msg: AmspRecord | null): AmspRecord | null {
  if (!msg || !isCompleteModelMessage(msg)) return msg;
  const p = msg.payload as { type?: string; role?: string; text?: string; sender?: string };
  if (p.type === "text" && p.role === "user" && p.sender !== "harness") {
    return {
      ...msg,
      payload: {
        ...p,
        sender: "harness",
      },
    } as AmspRecord;
  }
  return msg;
}

function parseHandoffOrigin(
  handoff: AmspRecord | undefined,
  sessionId: string,
): ModelSwitchOrigin | undefined {
  if (!handoff || !isCompleteModelMessage(handoff)) return undefined;
  const p = handoff.payload as { type?: string; text?: string };
  if (p.type !== "text" || typeof p.text !== "string") return undefined;
  return parseInPlaceModelSwitch(p.text, sessionId) ?? parseModelSwitchMessage(p.text) ?? undefined;
}

function substituteScratchpad(template: string, scratchpadDir?: string): string {
  if (!scratchpadDir) return template;
  return template.split(COMPACTION_SCRATCHPAD_PLACEHOLDER).join(scratchpadDir);
}

/**
 * Executes the fixed 4-stage compaction pipeline (PRFC-0046).
 */
export async function* executeCompactionPipeline(
  opts: ExecutePipelineOptions,
): AsyncGenerator<AmspRecord, ExecutePipelineResult> {
  const { reason, policy, callbacks } = opts;
  const effectiveMode: CompactionMode = opts.modeOverride ?? policy.mode;
  const isModelSwitch = opts.isModelSwitch === true;
  const isManual = reason === "manual";
  const inBandCommittedTurns: {
    userInputs: AmspRecord[];
    assistant: AmspRecord[];
    toolOutputs: AmspRecord[];
  }[] = [];

  const activeTrigger =
    opts.isPostTurnTrigger && policy.postTurnThreshold !== undefined
      ? policy.postTurnThreshold
      : policy.maxContextLength;

  // Accept manual `/compact` resets both circuit-breaker counters immediately on start.
  applyCircuitBreakerTransition(opts.compactionState, { kind: "compaction_begin", reason });

  // Emit `compaction_begin` strictly persisted before proceeding; abort immediately on write error.
  const beginTs = yield* callbacks.emitCompactionBegin(reason, effectiveMode);
  if (beginTs === undefined) {
    const errorMessage = "Failed to persist compaction_begin to Trace.";
    applyCircuitBreakerTransition(opts.compactionState, {
      kind: "compaction_end",
      reason,
      mode: effectiveMode,
      status: "fatal",
    });
    return { status: "fatal", errorMessage, inBandCommittedTurns };
  }

  // Fast path: `discard` mode (non-model-switch, or model switch without summarization).
  if (effectiveMode === "discard" && !isModelSwitch) {
    const carriedItems = opts.preservePendingHumanInputs
      ? extractCarriedItems(opts.pendingHumanInputs)
      : [];
    const openingMsg = ensureHarnessSender(
      assembleOpeningMessage({
        outcome: "discard",
        evictedPrefix: [],
        retainedTail: [],
        restoredState: null,
        carriedItems,
        workspaceDir: opts.workspaceDir,
      }),
    );

    if (opts.signal?.aborted) {
      yield* callbacks.emitCompactionEnd(reason, "discard", "aborted");
      return { status: "aborted", inBandCommittedTurns };
    }

    let opened: PipelineOpenedContext;
    try {
      opened = await callbacks.openNextContext();
    } catch (err) {
      if (opts.signal?.aborted) {
        yield* callbacks.emitCompactionEnd(reason, "discard", "aborted");
        return { status: "aborted", inBandCommittedTurns };
      }
      const errorMessage = messageOf(err);
      applyCircuitBreakerTransition(opts.compactionState, {
        kind: "compaction_end",
        reason,
        mode: "discard",
        status: "fatal",
      });
      yield* callbacks.emitCompactionEnd(reason, "discard", "fatal", { errorMessage });
      return { status: "fatal", errorMessage, inBandCommittedTurns };
    }

    if (opts.signal?.aborted) {
      opened.onAbort?.();
      yield* callbacks.emitCompactionEnd(reason, "discard", "aborted");
      return { status: "aborted", inBandCommittedTurns };
    }

    // Verify destination capacity even for `discard` (e.g. oversized carried user request).
    const targetMeta = opened.sessionMeta ?? opts.activeContextMeta;
    const targetWindow = resolveContextWindow(targetMeta?.model_context_window);
    const targetLimits = computeHeadroomLimits({
      ...(targetWindow !== undefined ? { contextWindow: targetWindow } : {}),
      effectiveThreshold: opened.maxContextLength ?? policy.maxContextLength,
      ...(opened.postTurnRatio !== undefined
        ? { postTurnRatio: opened.postTurnRatio }
        : policy.postTurnRatio !== undefined
          ? { postTurnRatio: policy.postTurnRatio }
          : {}),
    });
    const targetBaseTokens = resolveTargetBaseTokens(
      opened,
      opts.activeContextMeta,
      opts.activeTools,
      opts.activeBaseTokens,
    );
    const discardTotal = estimateFirstRequestTotalTokens({
      targetBaseTokens,
      openingMessage: openingMsg,
      retainedTail: [],
      extraPendingInputs: [...opts.syntheticResiduals, ...opts.pendingHumanInputs],
    });
    if (Number.isFinite(targetLimits.windowCeiling) && discardTotal > targetLimits.windowCeiling) {
      opened.onAbort?.();
      const errorMessage = "Compacted opening exceeds destination model context window ceiling.";
      applyCircuitBreakerTransition(opts.compactionState, {
        kind: "compaction_end",
        reason,
        mode: "discard",
        status: "fatal",
      });
      yield* callbacks.emitCompactionEnd(reason, "discard", "fatal", {
        errorCode: "invalid_input",
        errorMessage,
      });
      return { status: "fatal", errorMessage, inBandCommittedTurns };
    }

    const commitRes = yield* commitClosingSpan({
      reason,
      mode: "discard",
      openingMessage: openingMsg,
      carriedTurns: [],
      ...(opts.signal !== undefined ? { signal: opts.signal } : {}),
      callbacks,
      compactionState: opts.compactionState,
      isManual,
    });
    if (!commitRes.ok) {
      opened.onAbort?.();
      if (commitRes.aborted) {
        return { status: "aborted", inBandCommittedTurns };
      }
      return { status: "fatal", errorMessage: commitRes.errorMessage, inBandCommittedTurns };
    }

    if (callbacks.beforeCommit) {
      try {
        await callbacks.beforeCommit();
      } catch (err) {
        opened.onAbort?.();
        throw err;
      }
    }
    opened.onCommit?.();
    const wireOpening = extractWireOpening(openingMsg);
    return {
      status: "completed",
      opened,
      traceOpening: openingMsg,
      wirePendingOpening: wireOpening,
      pendingOpening: wireOpening,
      postRotationCarryOver: [],
      carriedTurns: [],
      pendingTrimState: null,
      noReclaimFloor: 0,
    };
  }

  // Build active turn list (cloning so in-memory pruning never mutates active turns on abort/fatal).
  const activeTurns: CanonicalTurn[] = opts.committedTurns.map(cloneCanonicalTurn);
  const tracePath = opts.closingTracePath;
  const activeContextWindow = resolveContextWindow(opts.activeContextMeta?.model_context_window);
  const activeLimits = computeHeadroomLimits({
    ...(activeContextWindow !== undefined ? { contextWindow: activeContextWindow } : {}),
    effectiveThreshold: policy.maxContextLength,
    ...(policy.postTurnRatio !== undefined ? { postTurnRatio: policy.postTurnRatio } : {}),
  });
  const baseTokensEstimate = resolveTargetBaseTokens(
    undefined,
    opts.activeContextMeta,
    opts.activeTools,
    opts.activeBaseTokens,
  );
  const pendingTokensEstimate = approximateMessagesTokens([
    ...opts.pendingHumanInputs,
    ...opts.syntheticResiduals,
  ]);
  const defaultZeroLlmTemplate = substituteScratchpad(
    DEFAULT_ZERO_LLM_HANDOFF_NOTE,
    opts.sessionScratchpadDir,
  );
  const modelSwitchOrigin = isModelSwitch
    ? parseHandoffOrigin(opts.handoffOverride, opts.sessionId)
    : undefined;

  // -------------------------------------------------------------------------
  // Stage 1: Deterministic `prune_tool_outputs` + zero-LLM skip check
  //          and upfront `retain_tokens` fitting
  // -------------------------------------------------------------------------
  const canTryZeroLlmSkip =
    effectiveMode === "summarize" &&
    !isModelSwitch &&
    opts.handoffOverride === undefined &&
    !opts.skipUnreachableInBandSummarize &&
    policy.pruneToolOutputs.enabled &&
    activeTrigger > 0 &&
    (reason === "context" || (reason === "hook" && !opts.focus));

  if (canTryZeroLlmSkip && activeTurns.length > 0) {
    const pruneAll = evaluateToolOutputPruning(activeTurns, policy.pruneToolOutputs, {
      workspaceDir: opts.workspaceDir,
      ...(tracePath !== undefined ? { tracePath } : {}),
    });

    const priorOpeningBody = extractPriorOpeningInnerBody(opts.priorOpening);
    const postPruneBudget = Math.floor(DEFAULT_POST_PRUNE_BUDGET_RATIO * activeTrigger);
    const carriedItems = opts.preservePendingHumanInputs
      ? extractCarriedItems(opts.pendingHumanInputs)
      : [];
    const preCheckOpening = assembleOpeningMessage({
      outcome: "zero_llm",
      ...(priorOpeningBody !== undefined ? { summaryBody: priorOpeningBody } : {}),
      ...(opts.rawHandoffTemplate !== undefined
        ? { customHandoffTemplate: opts.rawHandoffTemplate }
        : {}),
      defaultZeroLlmTemplate,
      evictedPrefix: [],
      retainedTail: pruneAll.turns,
      restoredState: null,
      carriedItems,
      ...(tracePath !== undefined ? { tracePath } : {}),
      workspaceDir: opts.workspaceDir,
    });
    const projectedAfterPrune = estimateFirstRequestTotalTokens({
      targetBaseTokens: baseTokensEstimate,
      openingMessage: preCheckOpening,
      retainedTail: pruneAll.turns,
      extraPendingInputs: opts.syntheticResiduals,
    });

    if (
      (pruneAll.prunedToolCount > 0 || pruneAll.strippedImageCount > 0) &&
      projectedAfterPrune <= postPruneBudget &&
      projectedAfterPrune <= activeLimits.softLimit &&
      projectedAfterPrune < activeLimits.windowCeiling
    ) {
      if (opts.signal?.aborted) {
        yield* callbacks.emitCompactionEnd(reason, effectiveMode, "aborted");
        return { status: "aborted", inBandCommittedTurns };
      }

      let opened: PipelineOpenedContext;
      try {
        opened = await callbacks.openNextContext();
      } catch (err) {
        if (opts.signal?.aborted) {
          yield* callbacks.emitCompactionEnd(reason, effectiveMode, "aborted");
          return { status: "aborted", inBandCommittedTurns };
        }
        const errorMessage = messageOf(err);
        applyCircuitBreakerTransition(opts.compactionState, {
          kind: "compaction_end",
          reason,
          mode: effectiveMode,
          status: "fatal",
        });
        yield* callbacks.emitCompactionEnd(reason, effectiveMode, "fatal", { errorMessage });
        return { status: "fatal", errorMessage, inBandCommittedTurns };
      }

      if (opts.signal?.aborted) {
        opened.onAbort?.();
        yield* callbacks.emitCompactionEnd(reason, effectiveMode, "aborted");
        return { status: "aborted", inBandCommittedTurns };
      }

      if (typeof opened.llm?.setHistory === "function") {
        // Re-verify against the actual destination's projected turns, `baseInputTokens`,
        // `softLimit`, and `windowCeiling` so a zero-LLM skip NEVER silently drops any pruned turn.
        const destMeta = opened.sessionMeta ?? opts.activeContextMeta;
        const destWindow = resolveContextWindow(destMeta?.model_context_window);
        const destLimits = computeHeadroomLimits({
          ...(destWindow !== undefined ? { contextWindow: destWindow } : {}),
          effectiveThreshold: opened.maxContextLength ?? policy.maxContextLength,
          ...(opened.postTurnRatio !== undefined
            ? { postTurnRatio: opened.postTurnRatio }
            : policy.postTurnRatio !== undefined
              ? { postTurnRatio: policy.postTurnRatio }
              : {}),
        });
        const destBaseTokens = resolveTargetBaseTokens(
          opened,
          opts.activeContextMeta,
          opts.activeTools,
          opts.activeBaseTokens,
        );
        const destProjectedTurns = projectForDestination(
          pruneAll.turns,
          opened,
          opts.activeContextMeta,
        );
        const destCheckOpening = assembleOpeningMessage({
          outcome: "zero_llm",
          ...(priorOpeningBody !== undefined ? { summaryBody: priorOpeningBody } : {}),
          ...(opts.rawHandoffTemplate !== undefined
            ? { customHandoffTemplate: opts.rawHandoffTemplate }
            : {}),
          defaultZeroLlmTemplate,
          evictedPrefix: [],
          retainedTail: destProjectedTurns,
          restoredState: null,
          carriedItems,
          ...(tracePath !== undefined ? { tracePath } : {}),
          workspaceDir: opts.workspaceDir,
        });
        const destMinimalTotal = estimateFirstRequestTotalTokens({
          targetBaseTokens: destBaseTokens,
          openingMessage: destCheckOpening,
          retainedTail: destProjectedTurns,
          extraPendingInputs: opts.syntheticResiduals,
        });
        if (
          destMinimalTotal <= postPruneBudget &&
          destMinimalTotal <= destLimits.softLimit &&
          destMinimalTotal < destLimits.windowCeiling
        ) {
          // Zero-LLM skip succeeds without losing any turn or prior opening!
          const restoredState = await collectStage3RestoreState({
            policy,
            evictedPrefix: [],
            allTurns: destProjectedTurns,
            opts,
          });
          return yield* finalizeOpenedContext({
            opened,
            reason,
            effectiveMode,
            outcome: "zero_llm",
            ...(priorOpeningBody !== undefined ? { summaryBody: priorOpeningBody } : {}),
            evictedPrefix: [],
            retainedTail: destProjectedTurns,
            alreadyProjected: true,
            restoredState,
            defaultZeroLlmTemplate,
            defaultErrorTemplate: policy.handoffNote,
            summarizeRanOnEvicted: false,
            skippedLlmByPruning: true,
            opts,
            inBandCommittedTurns,
          });
        }
      }
      // Destination client lacks `setHistory` or cannot fit prior opening + all pruned turns
      // within `softLimit`: fall through to Stage 2 summarization (reusing `opened` below).
      return yield* runStage2Through4({
        preOpened: opened,
        activeTurns,
        activeLimits,
        baseTokensEstimate,
        pendingTokensEstimate,
        defaultZeroLlmTemplate,
        modelSwitchOrigin,
        reason,
        effectiveMode,
        opts,
        inBandCommittedTurns,
      });
    }
  }

  return yield* runStage2Through4({
    preOpened: undefined,
    activeTurns,
    activeLimits,
    baseTokensEstimate,
    pendingTokensEstimate,
    defaultZeroLlmTemplate,
    modelSwitchOrigin,
    reason,
    effectiveMode,
    opts,
    inBandCommittedTurns,
  });
}

async function collectStage3RestoreState(args: {
  policy: ResolvedCompactionPolicy;
  evictedPrefix: readonly CanonicalTurn[];
  allTurns: readonly CanonicalTurn[];
  opts: ExecutePipelineOptions;
}): Promise<RestoredStateBundle | null> {
  const { restoreState } = args.policy;
  if (!restoreState.recentFiles && !restoreState.scratchpadPlan && !restoreState.backgroundTasks) {
    return null;
  }
  const restorationPolicy = args.opts.resolveRestorationPolicy
    ? args.opts.resolveRestorationPolicy()
    : args.opts.restorationPolicy;
  return collectRestoreState({
    config: restoreState,
    evictedPrefix: args.evictedPrefix,
    allTurns: args.allTurns,
    workspaceDir: args.opts.workspaceDir,
    ...(args.opts.sessionScratchpadDir !== undefined
      ? { sessionScratchpadDir: args.opts.sessionScratchpadDir }
      : {}),
    sessionId: args.opts.sessionId,
    ...(args.opts.env !== undefined ? { env: args.opts.env } : {}),
    ...(restorationPolicy !== undefined ? { restorationPolicy } : {}),
  });
}

async function* runStage2Through4(args: {
  preOpened: PipelineOpenedContext | undefined;
  activeTurns: CanonicalTurn[];
  activeLimits: HeadroomLimits;
  baseTokensEstimate: number;
  pendingTokensEstimate: number;
  defaultZeroLlmTemplate: string;
  modelSwitchOrigin: ModelSwitchOrigin | undefined;
  reason: CompactionReason;
  effectiveMode: CompactionMode;
  opts: ExecutePipelineOptions;
  inBandCommittedTurns: {
    userInputs: AmspRecord[];
    assistant: AmspRecord[];
    toolOutputs: AmspRecord[];
  }[];
}): AsyncGenerator<AmspRecord, ExecutePipelineResult> {
  const {
    activeTurns,
    activeLimits,
    baseTokensEstimate,
    pendingTokensEstimate,
    defaultZeroLlmTemplate,
    modelSwitchOrigin,
    reason,
    effectiveMode,
    opts,
    inBandCommittedTurns,
  } = args;
  const { policy, callbacks } = opts;
  const isModelSwitch = opts.isModelSwitch === true;
  const isManual = reason === "manual";
  const tracePath = opts.closingTracePath;

  // Circuit breaker check for automatic summarization failures.
  const circuitBroken =
    !isManual &&
    !isModelSwitch &&
    opts.compactionState.consecutiveSummarizeFailures >= policy.maxConsecutiveFailures;

  const shouldAttemptSummarize =
    effectiveMode === "summarize" && !opts.skipUnreachableInBandSummarize && !circuitBroken;

  // Stage 1 upfront `retain_tokens` fitting: establish actual destination `setHistory` support,
  // window, threshold, and base tokens BEFORE partitioning so Stage 2 never omits turns that
  // Stage 4 would later discard for an unseedable or smaller destination.
  let opened = args.preOpened;
  if (policy.retainTokens > 0 && opened === undefined) {
    if (opts.signal?.aborted) {
      yield* callbacks.emitCompactionEnd(reason, effectiveMode, "aborted");
      return { status: "aborted", inBandCommittedTurns };
    }
    try {
      opened = await callbacks.openNextContext();
    } catch (err) {
      if (opts.signal?.aborted) {
        yield* callbacks.emitCompactionEnd(reason, effectiveMode, "aborted");
        return { status: "aborted", inBandCommittedTurns };
      }
      const errorMessage = messageOf(err);
      applyCircuitBreakerTransition(opts.compactionState, {
        kind: "compaction_end",
        reason,
        mode: effectiveMode,
        status: "fatal",
      });
      yield* callbacks.emitCompactionEnd(reason, effectiveMode, "fatal", { errorMessage });
      return { status: "fatal", errorMessage, inBandCommittedTurns };
    }
    if (opts.signal?.aborted) {
      opened.onAbort?.();
      yield* callbacks.emitCompactionEnd(reason, effectiveMode, "aborted");
      return { status: "aborted", inBandCommittedTurns };
    }
  }

  let partitionLimits = activeLimits;
  let partitionBaseTokens = baseTokensEstimate;
  if (opened !== undefined) {
    const destMeta = opened.sessionMeta ?? opts.activeContextMeta;
    const destWindow = resolveContextWindow(destMeta?.model_context_window);
    partitionLimits = computeHeadroomLimits({
      ...(destWindow !== undefined ? { contextWindow: destWindow } : {}),
      effectiveThreshold: opened.maxContextLength ?? policy.maxContextLength,
      ...(opened.postTurnRatio !== undefined
        ? { postTurnRatio: opened.postTurnRatio }
        : policy.postTurnRatio !== undefined
          ? { postTurnRatio: policy.postTurnRatio }
          : {}),
    });
    partitionBaseTokens = resolveTargetBaseTokens(
      opened,
      opts.activeContextMeta,
      opts.activeTools,
      opts.activeBaseTokens,
    );
  }

  const upfrontHeadroomCap = Number.isFinite(partitionLimits.softLimit)
    ? Math.max(0, partitionLimits.softLimit - partitionBaseTokens - pendingTokensEstimate - 1024)
    : undefined;

  // A model switch carries no verbatim turns to the target: the whole history is summarized on
  // the outgoing model, so every context's turns were produced on that context's own model.
  const canFitTail =
    policy.retainTokens > 0 &&
    !isModelSwitch &&
    opened !== undefined &&
    typeof opened.llm?.setHistory === "function";

  // Project candidate turns for destination sizing so `partitionRetainedTail` accounts for
  // destination-specific wire projection (e.g. text-only image stripping).
  const partitionInputTurns = canFitTail
    ? projectForDestination(activeTurns, opened, opts.activeContextMeta)
    : activeTurns;

  const partitioned = canFitTail
    ? partitionRetainedTail(partitionInputTurns, {
        retainTokens: policy.retainTokens,
        ...(upfrontHeadroomCap !== undefined ? { upfrontTokenCeiling: upfrontHeadroomCap } : {}),
        isManualCompact: isManual,
        hasSummarize: shouldAttemptSummarize,
      })
    : {
        evictedPrefix: activeTurns.map(cloneCanonicalTurn),
        retainedTail: [] as CanonicalTurn[],
        retainedTokens: 0,
      };
  // Keep raw unprojected `evictedPrefix` for Stage 2 summarization, while using the exact
  // partition boundary (count of retained tail turns) for `retainedTail`.
  const splitIdx = activeTurns.length - partitioned.retainedTail.length;
  const rawEvictedPrefix = activeTurns.slice(0, splitIdx).map(cloneCanonicalTurn);
  const rawRetainedTail = activeTurns.slice(splitIdx).map(cloneCanonicalTurn);

  // Run Stage 1 deterministic pruning protecting `max(protect_recent_tokens, tokens(retained_tail))`
  // and keeping `retainedTail` completely untouched.
  const prunedCombined = evaluateToolOutputPruning(
    [...rawEvictedPrefix, ...rawRetainedTail],
    policy.pruneToolOutputs,
    {
      workspaceDir: opts.workspaceDir,
      ...(tracePath !== undefined ? { tracePath } : {}),
      retainedTailTokens: partitioned.retainedTokens,
      protectedTailTurnCount: rawRetainedTail.length,
    },
  );
  const evictedPrefix = prunedCombined.turns.slice(0, rawEvictedPrefix.length);
  let retainedTail = prunedCombined.turns.slice(rawEvictedPrefix.length);

  // -------------------------------------------------------------------------
  // Stage 2: Summarization (`summarize_model` or in-band active model)
  // -------------------------------------------------------------------------
  let outcome: OpeningOutcomeKind = "fallback_error";
  let summaryBody: string | undefined;
  let summarizeAttempts = 0;
  let summarizeErrorCode: ErrorCode | undefined;
  let summarizeErrorMessage: string | undefined;
  let summarizeRanOnEvicted = false;
  let usedVerbatimHandoffOverride = false;
  let remainingCarryOver: AmspRecord[] | undefined;

  if (opts.skipUnreachableInBandSummarize) {
    // Outgoing model unreachable on switch: skip in-band summarize and hand off via Trace.
    if (opts.handoffOverride !== undefined) usedVerbatimHandoffOverride = true;
    outcome = "fallback_error";
    summarizeErrorCode = "network";
    summarizeErrorMessage = "Outgoing model unavailable; handed off via Trace.";
  } else if (circuitBroken) {
    outcome = "fallback_error";
    summarizeErrorCode = opts.compactionState.lastSummarizeErrorCode ?? "rejected";
    summarizeErrorMessage = `Automatic summarization paused after ${opts.compactionState.consecutiveSummarizeFailures} consecutive failures (circuit breaker).`;
  } else if (shouldAttemptSummarize) {
    const useAuxiliaryModel = !isModelSwitch && policy.summarizeModel !== undefined;
    let auxHandled = false;

    if (useAuxiliaryModel) {
      const auxRef = policy.summarizeModel!;
      let auxHandle: IsolatedCompactionClientHandle | null = null;
      if (callbacks.createIsolatedClient) {
        try {
          auxHandle = await callbacks.createIsolatedClient({
            model: { provider: auxRef.provider, modelId: auxRef.model_id },
            tools: [],
          });
        } catch (err) {
          callbacks.onWarning?.(
            `compaction.summarize_model (${auxRef.provider}/${auxRef.model_id}) unavailable: ${messageOf(err)}; falling back to active model.`,
          );
          auxHandle = null;
        }
      } else {
        callbacks.onWarning?.(
          `compaction.summarize_model (${auxRef.provider}/${auxRef.model_id}) unavailable: isolated client factory not provided; falling back to active model.`,
        );
      }

      if (auxHandle === null) {
        if (callbacks.createIsolatedClient) {
          callbacks.onWarning?.(
            `compaction.summarize_model (${auxRef.provider}/${auxRef.model_id}) not configured or missing credentials; falling back to active model.`,
          );
        }
      } else {
        const auxResult = yield* runIsolatedSingleShotSummarize({
          handle: auxHandle,
          priorOpening: opts.priorOpening,
          evictedPrefix,
          retainedTail,
          residualRecords: [
            ...opts.syntheticResiduals,
            ...(isManual && !opts.preservePendingHumanInputs ? opts.pendingHumanInputs : []),
          ],
          prompt: policy.prompt,
          focus: opts.focus,
          signal: opts.signal,
          callbacks,
        });
        summarizeAttempts += auxResult.attempts;
        if (auxResult.aborted) {
          opened?.onAbort?.();
          yield* callbacks.emitCompactionEnd(reason, effectiveMode, "aborted", {
            attempt: summarizeAttempts,
            ...(auxResult.errorCode !== undefined ? { errorCode: auxResult.errorCode } : {}),
            ...(auxResult.errorMessage !== undefined
              ? { errorMessage: auxResult.errorMessage }
              : {}),
          });
          return { status: "aborted", inBandCommittedTurns };
        }
        if (auxResult.summary !== null) {
          summaryBody = auxResult.summary;
          outcome = "summary";
          summarizeRanOnEvicted = true;
          auxHandled = true;
        } else {
          callbacks.onWarning?.(
            `compaction.summarize_model (${auxRef.provider}/${auxRef.model_id}) failed (${auxResult.errorMessage ?? auxResult.errorCode ?? "unknown error"}); falling back to active model.`,
          );
        }
      }
    }

    if (!auxHandled) {
      // In-band warm-prefix summarization on active client (default & model-switch & aux fallback).
      const inBandRes = yield* runInBandSummarize({
        policy,
        evictedPrefix,
        retainedTail,
        foldedToolOutputs: opts.foldedToolOutputs,
        // What an interrupted run left goes to the model with the Prompt, its `[turn_aborted]`
        // block included: the summary that comes back stands for it too.
        foldedExtraInputs:
          isManual && !opts.preservePendingHumanInputs
            ? [...opts.syntheticResiduals, ...opts.pendingHumanInputs]
            : [],
        focus: opts.focus,
        signal: opts.signal,
        approve: opts.approve,
        callbacks,
        inBandCommittedTurns,
      });
      summarizeAttempts += inBandRes.attempts;
      if (inBandRes.remainingCarryOver !== undefined) {
        remainingCarryOver = inBandRes.remainingCarryOver;
      }
      if (inBandRes.aborted || opts.signal?.aborted) {
        opened?.onAbort?.();
        yield* callbacks.emitCompactionEnd(reason, effectiveMode, "aborted", {
          ...(summarizeAttempts > 0 ? { attempt: summarizeAttempts } : {}),
          ...(inBandRes.errorCode !== undefined ? { errorCode: inBandRes.errorCode } : {}),
          ...(inBandRes.errorMessage !== undefined ? { errorMessage: inBandRes.errorMessage } : {}),
        });
        return {
          status: "aborted",
          inBandCommittedTurns,
          ...(remainingCarryOver !== undefined ? { remainingCarryOver } : {}),
        };
      }

      if (inBandRes.summary !== null) {
        summaryBody = inBandRes.summary;
        outcome = "summary";
        summarizeRanOnEvicted = true;
      } else if (
        inBandRes.overflowRejected &&
        callbacks.createIsolatedClient &&
        evictedPrefix.length > 0
      ) {
        // Bounded isolated head-trim retry (`isolated: true`) on prompt/context-length overflow.
        const retryRes = yield* runOverflowTrimRetry({
          priorOpening: opts.priorOpening,
          evictedPrefix,
          retainedTail,
          residualRecords: opts.syntheticResiduals,
          prompt: policy.prompt,
          focus: opts.focus,
          signal: opts.signal,
          callbacks,
        });
        summarizeAttempts += retryRes.attempts;
        if (retryRes.aborted || opts.signal?.aborted) {
          opened?.onAbort?.();
          yield* callbacks.emitCompactionEnd(reason, effectiveMode, "aborted", {
            attempt: summarizeAttempts,
            ...(retryRes.errorCode !== undefined ? { errorCode: retryRes.errorCode } : {}),
            ...(retryRes.errorMessage !== undefined ? { errorMessage: retryRes.errorMessage } : {}),
          });
          return {
            status: "aborted",
            inBandCommittedTurns,
            ...(remainingCarryOver !== undefined ? { remainingCarryOver } : {}),
          };
        }
        if (retryRes.summary !== null) {
          summaryBody = retryRes.summary;
          outcome = "summary";
          summarizeRanOnEvicted = true;
        } else {
          outcome = "fallback_error";
          summarizeErrorCode = retryRes.errorCode ?? inBandRes.errorCode ?? "rejected";
          summarizeErrorMessage = retryRes.errorMessage ?? inBandRes.errorMessage;
        }
      } else {
        outcome = "fallback_error";
        summarizeErrorCode = inBandRes.errorCode ?? "malformed";
        summarizeErrorMessage = inBandRes.errorMessage;
      }
    }

    // If summarization failed on an explicit model switch with a `[model_switch_from]` handoff,
    // fall back verbatim to that handoff record.
    if (outcome === "fallback_error" && opts.handoffOverride !== undefined) {
      usedVerbatimHandoffOverride = true;
    }
  }

  // Honor an abort that landed while Stage 2 was failing before opening the fallback context.
  if (opts.signal?.aborted) {
    opened?.onAbort?.();
    yield* callbacks.emitCompactionEnd(reason, effectiveMode, "aborted", {
      ...(summarizeAttempts > 0 ? { attempt: summarizeAttempts } : {}),
    });
    return {
      status: "aborted",
      inBandCommittedTurns,
      ...(remainingCarryOver !== undefined ? { remainingCarryOver } : {}),
    };
  }

  // -------------------------------------------------------------------------
  // Stage 3: Authorized, confined working-state restoration (`restore_state`)
  // -------------------------------------------------------------------------
  const restoredState = usedVerbatimHandoffOverride
    ? null
    : await collectStage3RestoreState({
        policy,
        evictedPrefix,
        allTurns: [...evictedPrefix, ...retainedTail],
        opts,
      });

  if (opts.signal?.aborted) {
    opened?.onAbort?.();
    yield* callbacks.emitCompactionEnd(reason, effectiveMode, "aborted", {
      ...(summarizeAttempts > 0 ? { attempt: summarizeAttempts } : {}),
    });
    return {
      status: "aborted",
      inBandCommittedTurns,
      ...(remainingCarryOver !== undefined ? { remainingCarryOver } : {}),
    };
  }

  // -------------------------------------------------------------------------
  // Stage 4: Open target context, headroom bounding & durable commit
  // -------------------------------------------------------------------------
  if (opened === undefined) {
    try {
      opened = await callbacks.openNextContext();
    } catch (err) {
      if (opts.signal?.aborted) {
        yield* callbacks.emitCompactionEnd(reason, effectiveMode, "aborted", {
          ...(summarizeAttempts > 0 ? { attempt: summarizeAttempts } : {}),
        });
        return {
          status: "aborted",
          inBandCommittedTurns,
          ...(remainingCarryOver !== undefined ? { remainingCarryOver } : {}),
        };
      }
      const errorMessage = messageOf(err);
      applyCircuitBreakerTransition(opts.compactionState, {
        kind: "compaction_end",
        reason,
        mode: effectiveMode,
        status: "fatal",
      });
      yield* callbacks.emitCompactionEnd(reason, effectiveMode, "fatal", {
        ...(summarizeAttempts > 0 ? { attempt: summarizeAttempts } : {}),
        errorMessage,
      });
      return {
        status: "fatal",
        errorMessage,
        inBandCommittedTurns,
        ...(remainingCarryOver !== undefined ? { remainingCarryOver } : {}),
      };
    }
  }

  if (opts.signal?.aborted) {
    opened.onAbort?.();
    yield* callbacks.emitCompactionEnd(reason, effectiveMode, "aborted", {
      ...(summarizeAttempts > 0 ? { attempt: summarizeAttempts } : {}),
    });
    return {
      status: "aborted",
      inBandCommittedTurns,
      ...(remainingCarryOver !== undefined ? { remainingCarryOver } : {}),
    };
  }

  // If destination client lacks `setHistory`, clear `retainedTail` cleanly.
  if (typeof opened.llm?.setHistory !== "function") {
    retainedTail = [];
  }

  return yield* finalizeOpenedContext({
    opened,
    reason,
    effectiveMode,
    outcome,
    ...(summaryBody !== undefined ? { summaryBody } : {}),
    ...(summarizeAttempts > 0 ? { summarizeAttempts } : {}),
    ...(summarizeErrorCode !== undefined ? { errorCode: summarizeErrorCode } : {}),
    ...(summarizeErrorMessage !== undefined ? { errorMessage: summarizeErrorMessage } : {}),
    evictedPrefix,
    retainedTail,
    restoredState,
    defaultZeroLlmTemplate,
    defaultErrorTemplate: policy.handoffNote,
    // Only wrap as `[model_switch_from]` when falling back without a summary (a successful
    // model-switch summary opens with the standard `[context_summary]`).
    ...(outcome !== "summary" && modelSwitchOrigin !== undefined ? { modelSwitchOrigin } : {}),
    ...(usedVerbatimHandoffOverride && opts.handoffOverride !== undefined
      ? { verbatimOpening: opts.handoffOverride }
      : {}),
    summarizeRanOnEvicted,
    skippedLlmByPruning: false,
    opts,
    inBandCommittedTurns,
    ...(remainingCarryOver !== undefined ? { remainingCarryOver } : {}),
  });
}

async function* runIsolatedSingleShotSummarize(args: {
  handle: IsolatedCompactionClientHandle;
  priorOpening: AmspRecord | null;
  evictedPrefix: readonly CanonicalTurn[];
  retainedTail: readonly CanonicalTurn[];
  residualRecords: readonly AmspRecord[];
  prompt: string;
  focus?: string;
  signal?: AbortSignal;
  callbacks: PipelineRunnerCallbacks;
}): AsyncGenerator<
  AmspRecord,
  {
    summary: string | null;
    attempts: number;
    aborted: boolean;
    errorCode?: ErrorCode;
    errorMessage?: string;
  }
> {
  const { handle, callbacks } = args;
  const { seededHistory, firstTurnPrefix } = buildIsolatedSummarizeSeed({
    priorOpeningSemanticBody: extractPriorOpeningSemanticBody(args.priorOpening),
    evictedTurns: args.evictedPrefix,
    residualRecords: args.residualRecords,
    targetModel: { provider: handle.provider, modelId: handle.modelId },
    ...(handle.vision !== undefined ? { targetVision: handle.vision } : {}),
  });

  if (typeof handle.llm.setHistory === "function" && seededHistory.length > 0) {
    handle.llm.setHistory(seededHistory);
  }

  const promptText = buildSummarizePromptText({
    prompt: args.prompt,
    evictedCount: args.evictedPrefix.length,
    retainedTail: args.retainedTail,
    ...(args.focus !== undefined ? { focus: args.focus } : {}),
    appendZeroRoundsInstruction: true,
  });
  const promptRecord = userText(promptText);
  const turnInput = [...firstTurnPrefix, promptRecord];

  // Note: `callbacks.runIsolatedTurn` writes `request_begin(isolated: true, provider, model_id)`
  // BEFORE persisting any isolated prompt record to Trace so a crash never leaves an untagged prompt.
  const turnRes = yield* callbacks.runIsolatedTurn(handle.llm, turnInput, {
    ...(args.signal !== undefined ? { signal: args.signal } : {}),
    attempt: 1,
    stream: true,
    provider: handle.provider,
    modelId: handle.modelId,
  });

  if (turnRes.status === "aborted") {
    return {
      summary: null,
      attempts: 1,
      aborted: true,
      ...(turnRes.errorCode !== undefined ? { errorCode: turnRes.errorCode } : {}),
      ...(turnRes.errorMessage !== undefined ? { errorMessage: turnRes.errorMessage } : {}),
    };
  }
  if (turnRes.status !== "completed") {
    return {
      summary: null,
      attempts: 1,
      aborted: false,
      ...(turnRes.errorCode !== undefined ? { errorCode: turnRes.errorCode } : {}),
      ...(turnRes.errorMessage !== undefined ? { errorMessage: turnRes.errorMessage } : {}),
    };
  }

  const extracted = extractSummarizeStepOutput(turnRes.text, turnRes.toolCalls.length > 0, true);
  if (extracted === null) {
    return {
      summary: null,
      attempts: 1,
      aborted: false,
      errorCode: "malformed",
      errorMessage: "Auxiliary summarization model returned an empty or malformed summary.",
    };
  }
  return { summary: extracted, attempts: 1, aborted: false };
}

async function* runInBandSummarize(args: {
  policy: ResolvedCompactionPolicy;
  evictedPrefix: readonly CanonicalTurn[];
  retainedTail: readonly CanonicalTurn[];
  foldedToolOutputs: readonly AmspRecord[];
  foldedExtraInputs?: readonly AmspRecord[];
  focus?: string;
  signal?: AbortSignal;
  approve: ApproveFn;
  callbacks: PipelineRunnerCallbacks;
  inBandCommittedTurns: {
    userInputs: AmspRecord[];
    assistant: AmspRecord[];
    toolOutputs: AmspRecord[];
  }[];
}): AsyncGenerator<
  AmspRecord,
  {
    summary: string | null;
    attempts: number;
    aborted: boolean;
    overflowRejected: boolean;
    errorCode?: ErrorCode;
    errorMessage?: string;
    remainingCarryOver?: AmspRecord[];
  }
> {
  const { policy, callbacks } = args;
  const promptText = buildSummarizePromptText({
    prompt: policy.prompt,
    evictedCount: args.evictedPrefix.length,
    retainedTail: args.retainedTail,
    ...(args.focus !== undefined ? { focus: args.focus } : {}),
    appendZeroRoundsInstruction: policy.maxRounds <= 0,
  });

  const promptRecord = userText(promptText);
  const initialFolded = [...args.foldedToolOutputs, ...(args.foldedExtraInputs ?? [])];
  let nextInput: AmspRecord[] = [...initialFolded, promptRecord];
  await callbacks.writeTrace(promptRecord);

  // Two counts, both over the whole span: `requests` (less the tool rounds, the `attempt` the
  // records carry) and `transport`, the rungs of the reconnect ladder used so far. The ladder
  // never rewinds, so a provider that cannot produce the summary is given up on in bounded time.
  let requests = 0;
  let transport = 0;
  let roundsUsed = 0;
  let hadCommittedReply = false;
  let unconsumedOutputs: AmspRecord[] = [];
  let imageStripped = false;
  let lastErrorCode: ErrorCode | undefined;
  let lastErrorMessage: string | undefined;

  const carryOverOnExit = (): AmspRecord[] | undefined =>
    hadCommittedReply ? unconsumedOutputs : undefined;

  while (true) {
    if (args.signal?.aborted) {
      const rem = carryOverOnExit();
      return {
        summary: null,
        attempts: requests - roundsUsed,
        aborted: true,
        overflowRejected: false,
        ...(rem !== undefined ? { remainingCarryOver: rem } : {}),
      };
    }
    requests += 1;
    const attempt = requests - roundsUsed;
    const turnRes = yield* callbacks.runInBandTurn(nextInput, {
      ...(args.signal !== undefined ? { signal: args.signal } : {}),
      attempt,
      rung: transport + 1,
    });

    if (turnRes.status === "aborted") {
      const rem = carryOverOnExit();
      return {
        summary: null,
        attempts: attempt,
        aborted: true,
        overflowRejected: false,
        ...(turnRes.errorCode !== undefined ? { errorCode: turnRes.errorCode } : {}),
        ...(turnRes.errorMessage !== undefined ? { errorMessage: turnRes.errorMessage } : {}),
        ...(rem !== undefined ? { remainingCarryOver: rem } : {}),
      };
    }

    if (turnRes.status === "retryable") {
      if (turnRes.errorCode === "image_rejected" && !imageStripped && hasInputImages(nextInput)) {
        imageStripped = true;
        nextInput = replaceInputImages(nextInput);
        continue;
      }
      if (turnRes.errorCode === "output_truncated") {
        const rem = carryOverOnExit();
        return {
          summary: null,
          attempts: attempt,
          aborted: false,
          overflowRejected: false,
          errorCode: "output_truncated",
          ...(turnRes.errorMessage !== undefined ? { errorMessage: turnRes.errorMessage } : {}),
          ...(rem !== undefined ? { remainingCarryOver: rem } : {}),
        };
      }
      lastErrorCode = turnRes.errorCode;
      lastErrorMessage = turnRes.errorMessage;
      const delay = callbacks.retryDelayMs(transport + 1);
      if (delay !== undefined) {
        transport += 1;
        const waited = await callbacks.backoff(transport, args.signal);
        if (!waited) {
          const rem = carryOverOnExit();
          return {
            summary: null,
            attempts: attempt,
            aborted: true,
            overflowRejected: false,
            errorCode: "compaction_interrupted",
            ...(rem !== undefined ? { remainingCarryOver: rem } : {}),
          };
        }
        continue;
      }
      const rem = carryOverOnExit();
      return {
        summary: null,
        attempts: attempt,
        aborted: false,
        overflowRejected: false,
        ...(lastErrorCode !== undefined ? { errorCode: lastErrorCode } : {}),
        ...(lastErrorMessage !== undefined ? { errorMessage: lastErrorMessage } : {}),
        ...(rem !== undefined ? { remainingCarryOver: rem } : {}),
      };
    }

    if (turnRes.status === "fatal") {
      const rem = carryOverOnExit();
      return {
        summary: null,
        attempts: attempt,
        aborted: false,
        overflowRejected: isContextOverflowRejection(turnRes),
        ...(turnRes.errorCode !== undefined ? { errorCode: turnRes.errorCode } : {}),
        ...(turnRes.errorMessage !== undefined ? { errorMessage: turnRes.errorMessage } : {}),
        ...(rem !== undefined ? { remainingCarryOver: rem } : {}),
      };
    }

    // Completed in-band compaction turn: previous `nextInput` (folded outputs / prior round outputs)
    // is now committed on the LLM client.
    hadCommittedReply = true;
    unconsumedOutputs = [];
    imageStripped = false;

    const calledTools = turnRes.toolCalls.length > 0;
    if (calledTools) {
      const allowRound = roundsUsed < policy.maxRounds;
      const toolOutputs = yield* callbacks.answerCompactionCalls(
        turnRes.toolCalls,
        allowRound,
        args.approve,
        args.signal,
      );
      unconsumedOutputs = toolOutputs;
      args.inBandCommittedTurns.push({
        userInputs: nextInput.filter(
          (m) => (m.payload as { type?: string }).type !== "tool_call_output",
        ),
        assistant: turnRes.assistantRecords,
        toolOutputs,
      });

      if (args.signal?.aborted) {
        // The reply counts as a tool round, not as an attempt.
        return {
          summary: null,
          attempts: attempt - 1,
          aborted: true,
          overflowRejected: false,
          errorCode: "compaction_interrupted",
          remainingCarryOver: unconsumedOutputs,
        };
      }

      const maybeSummary = extractSummarizeStepOutput(turnRes.text, true, true);
      if (maybeSummary !== null) {
        return {
          summary: maybeSummary,
          attempts: attempt,
          aborted: false,
          overflowRejected: false,
          remainingCarryOver: unconsumedOutputs,
        };
      }

      if (!allowRound) {
        return {
          summary: null,
          attempts: attempt,
          aborted: false,
          overflowRejected: false,
          errorCode: "malformed",
          errorMessage: "the response called tools instead of writing a summary",
          remainingCarryOver: unconsumedOutputs,
        };
      }

      roundsUsed += 1;
      const formattedReminder = formatReminder(
        policy.reminder,
        roundsUsed,
        Math.max(0, policy.maxRounds - roundsUsed),
      );
      const reminderRecord = formattedReminder !== "" ? userText(formattedReminder) : undefined;
      if (reminderRecord) await callbacks.writeTrace(reminderRecord);
      nextInput = reminderRecord ? [...toolOutputs, reminderRecord] : [...toolOutputs];
      continue;
    }

    args.inBandCommittedTurns.push({
      userInputs: nextInput.filter(
        (m) => (m.payload as { type?: string }).type !== "tool_call_output",
      ),
      assistant: turnRes.assistantRecords,
      toolOutputs: [],
    });

    const summary = extractSummarizeStepOutput(turnRes.text, false, true);
    if (summary !== null) {
      return {
        summary,
        attempts: attempt,
        aborted: false,
        overflowRejected: false,
        remainingCarryOver: [],
      };
    }

    if (roundsUsed < policy.maxRounds) {
      roundsUsed += 1;
      const formattedReminder = formatReminder(
        policy.reminder,
        roundsUsed,
        Math.max(0, policy.maxRounds - roundsUsed),
      );
      if (formattedReminder !== "") {
        const reminderRecord = userText(formattedReminder);
        await callbacks.writeTrace(reminderRecord);
        nextInput = [reminderRecord];
        continue;
      }
    }

    return {
      summary: null,
      attempts: attempt,
      aborted: false,
      overflowRejected: false,
      errorCode: "malformed",
      errorMessage: "the response contained no usable summary",
      remainingCarryOver: [],
    };
  }
}

function formatReminder(template: string, roundsUsed: number, roundsLeft: number): string {
  const trimmed = template.trim();
  if (trimmed === "") return "";
  return trimmed
    .replaceAll("{{ROUNDS_USED}}", String(roundsUsed))
    .replaceAll("{{ROUNDS_LEFT}}", String(roundsLeft));
}

async function* runOverflowTrimRetry(args: {
  priorOpening: AmspRecord | null;
  evictedPrefix: readonly CanonicalTurn[];
  retainedTail: readonly CanonicalTurn[];
  residualRecords: readonly AmspRecord[];
  prompt: string;
  focus?: string;
  signal?: AbortSignal;
  callbacks: PipelineRunnerCallbacks;
}): AsyncGenerator<
  AmspRecord,
  {
    summary: string | null;
    attempts: number;
    aborted: boolean;
    errorCode?: ErrorCode;
    errorMessage?: string;
  }
> {
  const { callbacks } = args;
  let remaining = args.evictedPrefix.map(cloneCanonicalTurn);
  let totalDropped = 0;
  let attempts = 0;
  let lastErrorCode: ErrorCode | undefined;
  let lastErrorMessage: string | undefined;

  for (let retry = 0; retry < MAX_OVERFLOW_TRIM_RETRIES; retry++) {
    if (remaining.length === 0) break;
    const trimmed = trimOldestTwentyPercentTurns(remaining);
    remaining = trimmed.remaining;
    totalDropped += trimmed.droppedCount;

    const handle = await callbacks.createIsolatedClient!({ tools: [] }).catch(() => null);
    if (!handle) break;

    const { seededHistory, firstTurnPrefix } = buildIsolatedSummarizeSeed({
      priorOpeningSemanticBody: extractPriorOpeningSemanticBody(args.priorOpening),
      evictedTurns: remaining,
      residualRecords: args.residualRecords,
      targetModel: { provider: handle.provider, modelId: handle.modelId },
      ...(handle.vision !== undefined ? { targetVision: handle.vision } : {}),
      trimmedTurnsCount: totalDropped,
    });
    if (typeof handle.llm.setHistory === "function" && seededHistory.length > 0) {
      handle.llm.setHistory(seededHistory);
    }

    const promptText = buildSummarizePromptText({
      prompt: args.prompt,
      evictedCount: remaining.length,
      retainedTail: args.retainedTail,
      ...(args.focus !== undefined ? { focus: args.focus } : {}),
      appendZeroRoundsInstruction: true,
    });
    const turnInput = [...firstTurnPrefix, userText(promptText)];
    attempts += 1;
    const turnRes = yield* callbacks.runIsolatedTurn(handle.llm, turnInput, {
      ...(args.signal !== undefined ? { signal: args.signal } : {}),
      attempt: attempts,
      stream: true,
      provider: handle.provider,
      modelId: handle.modelId,
    });

    if (turnRes.status === "aborted") {
      return {
        summary: null,
        attempts,
        aborted: true,
        ...(turnRes.errorCode !== undefined ? { errorCode: turnRes.errorCode } : {}),
        ...(turnRes.errorMessage !== undefined ? { errorMessage: turnRes.errorMessage } : {}),
      };
    }
    if (turnRes.status === "completed") {
      const extracted = extractSummarizeStepOutput(
        turnRes.text,
        turnRes.toolCalls.length > 0,
        true,
      );
      if (extracted !== null) {
        return { summary: extracted, attempts, aborted: false };
      }
      lastErrorCode = "malformed";
      lastErrorMessage = "Overflow-trim isolated compaction returned an empty summary.";
      break;
    }

    lastErrorCode = turnRes.errorCode;
    lastErrorMessage = turnRes.errorMessage;
    if (!isContextOverflowRejection(turnRes)) break;
  }

  return {
    summary: null,
    attempts,
    aborted: false,
    ...(lastErrorCode !== undefined ? { errorCode: lastErrorCode } : {}),
    ...(lastErrorMessage !== undefined ? { errorMessage: lastErrorMessage } : {}),
  };
}

/** The hand-off a `compaction_end` without a summary carries: the text the next context opens with. */
export function handoffOf(
  opening: AmspRecord | null,
  tracePath: string | undefined,
): CompactionEndDetail["handoff"] {
  const text = (opening?.payload as { text?: string } | undefined)?.text;
  if (typeof text !== "string" || text === "") return undefined;
  return { text, ...(tracePath !== undefined ? { tracePath } : {}) };
}

async function* commitClosingSpan(args: {
  reason: CompactionReason;
  mode: CompactionMode;
  /** The closing file, named with the hand-off text on an end that carries an error pair. */
  tracePath?: string;
  openingMessage: AmspRecord | null;
  carriedTurns: readonly CanonicalTurn[];
  attempt?: number;
  errorCode?: ErrorCode;
  errorMessage?: string;
  signal?: AbortSignal;
  callbacks: PipelineRunnerCallbacks;
  compactionState: CompactionRuntimeState;
  isManual: boolean;
}): AsyncGenerator<AmspRecord, { ok: boolean; aborted?: boolean; errorMessage?: string }> {
  const { callbacks } = args;
  const writeStrict =
    callbacks.writeTraceStrict ??
    (async (m: AmspRecord) => {
      await callbacks.writeTrace(m);
      return true;
    });

  const abortBeforeEnd = async function* (): AsyncGenerator<
    AmspRecord,
    { ok: false; aborted: true }
  > {
    yield* callbacks.emitCompactionEnd(args.reason, args.mode, "aborted", {
      ...(args.attempt !== undefined ? { attempt: args.attempt } : {}),
    });
    return { ok: false, aborted: true };
  };

  try {
    if (args.signal?.aborted) {
      return yield* abortBeforeEnd();
    }
    // Record assembled opening and exact selected carried turns inside `_001.jsonl`'s closing
    // compaction span BEFORE `compaction_end(status: "completed")` commits.
    if (args.openingMessage !== null) {
      const ok = await writeStrict(args.openingMessage);
      if (!ok) throw new Error("Failed to persist committed compaction opening to Trace.");
      if (args.signal?.aborted) {
        return yield* abortBeforeEnd();
      }
    }
    for (const rec of flattenCarriedTurnsToRecords(args.carriedTurns)) {
      const ok = await writeStrict(rec);
      if (!ok) throw new Error("Failed to persist carried turn record to Trace.");
      if (args.signal?.aborted) {
        return yield* abortBeforeEnd();
      }
    }

    if (args.signal?.aborted) {
      return yield* abortBeforeEnd();
    }

    const handoff =
      args.errorCode !== undefined || args.errorMessage !== undefined
        ? handoffOf(args.openingMessage, args.tracePath)
        : undefined;
    const detail: CompactionEndDetail = {
      ...(args.attempt !== undefined ? { attempt: args.attempt } : {}),
      ...(args.errorCode !== undefined ? { errorCode: args.errorCode } : {}),
      ...(args.errorMessage !== undefined ? { errorMessage: args.errorMessage } : {}),
      ...(handoff !== undefined ? { handoff } : {}),
    };

    if (callbacks.commitCompactionEndStrict) {
      const endMsg = await callbacks.commitCompactionEndStrict(args.reason, args.mode, detail);
      if (!endMsg) throw new Error("Failed to persist compaction_end to Trace.");
      applyCircuitBreakerTransition(args.compactionState, {
        kind: "compaction_end",
        reason: args.reason,
        mode: args.mode,
        status: "completed",
        ...(args.attempt !== undefined ? { attempt: args.attempt } : {}),
        ...(args.errorCode !== undefined ? { errorCode: args.errorCode } : {}),
      });
      yield endMsg;
    } else {
      applyCircuitBreakerTransition(args.compactionState, {
        kind: "compaction_end",
        reason: args.reason,
        mode: args.mode,
        status: "completed",
        ...(args.attempt !== undefined ? { attempt: args.attempt } : {}),
        ...(args.errorCode !== undefined ? { errorCode: args.errorCode } : {}),
      });
      yield* callbacks.emitCompactionEnd(args.reason, args.mode, "completed", detail);
    }
    return { ok: true };
  } catch (err) {
    const errorMessage = messageOf(err);
    applyCircuitBreakerTransition(args.compactionState, {
      kind: "compaction_end",
      reason: args.reason,
      mode: args.mode,
      status: "fatal",
    });
    yield* callbacks.emitCompactionEnd(args.reason, args.mode, "fatal", { errorMessage });
    return { ok: false, errorMessage };
  }
}

async function* finalizeOpenedContext(args: {
  opened: PipelineOpenedContext;
  reason: CompactionReason;
  effectiveMode: CompactionMode;
  outcome: OpeningOutcomeKind;
  summaryBody?: string;
  summarizeAttempts?: number;
  errorCode?: ErrorCode;
  errorMessage?: string;
  evictedPrefix: CanonicalTurn[];
  retainedTail: CanonicalTurn[];
  alreadyProjected?: boolean;
  restoredState: RestoredStateBundle | null;
  defaultZeroLlmTemplate: string;
  defaultErrorTemplate: string;
  modelSwitchOrigin?: ModelSwitchOrigin;
  verbatimOpening?: AmspRecord;
  summarizeRanOnEvicted: boolean;
  skippedLlmByPruning: boolean;
  opts: ExecutePipelineOptions;
  inBandCommittedTurns: {
    userInputs: AmspRecord[];
    assistant: AmspRecord[];
    toolOutputs: AmspRecord[];
  }[];
  remainingCarryOver?: AmspRecord[];
}): AsyncGenerator<AmspRecord, ExecutePipelineResult> {
  const { opened, reason, effectiveMode, opts, callbacks } = {
    ...args,
    callbacks: args.opts.callbacks,
  };
  const isManual = reason === "manual";
  const targetMeta = opened.sessionMeta ?? opts.activeContextMeta;
  const targetWindow = resolveContextWindow(targetMeta?.model_context_window);
  const targetThreshold = opened.maxContextLength ?? opts.policy.maxContextLength;
  const targetPostTurnRatio = opened.postTurnRatio ?? opts.policy.postTurnRatio;

  const targetLimits = computeHeadroomLimits({
    ...(targetWindow !== undefined ? { contextWindow: targetWindow } : {}),
    effectiveThreshold: targetThreshold,
    ...(targetPostTurnRatio !== undefined ? { postTurnRatio: targetPostTurnRatio } : {}),
  });
  const targetBaseTokens = resolveTargetBaseTokens(
    opened,
    opts.activeContextMeta,
    opts.activeTools,
    opts.activeBaseTokens,
  );
  const carriedItems = opts.preservePendingHumanInputs
    ? extractCarriedItems(opts.pendingHumanInputs)
    : [];

  // Project carried turns onto the destination model BEFORE headroom sizing so the ceiling check
  // sizes the exact wire-projected messages (including text-only image stripping or cross-model rules).
  const projectedTail =
    args.retainedTail.length > 0 && !args.alreadyProjected
      ? projectForDestination(args.retainedTail, opened, opts.activeContextMeta)
      : args.retainedTail;

  let finalOpening: AmspRecord | null;
  let finalCarriedTurns: CanonicalTurn[];
  let pendingTrimState: PendingTurnOneTrimState | null = null;
  let noReclaimFloor = 0;
  let exceededHardLimit = false;
  let exceededWindowCeiling = false;
  let minimalTotal = 0;

  const restoredSectionsCount = renderRestoredStateSections(
    args.restoredState,
    args.evictedPrefix,
    projectedTail,
    opts.workspaceDir,
  ).sections.length;

  if (args.verbatimOpening !== undefined) {
    finalOpening = ensureHarnessSender(args.verbatimOpening);
    finalCarriedTurns = [];
    minimalTotal = estimateFirstRequestTotalTokens({
      targetBaseTokens,
      openingMessage: finalOpening,
      retainedTail: [],
      extraPendingInputs: opts.syntheticResiduals,
    });
    exceededHardLimit =
      Number.isFinite(targetLimits.hardLimit) && minimalTotal > targetLimits.hardLimit;
    exceededWindowCeiling =
      Number.isFinite(targetLimits.windowCeiling) && minimalTotal > targetLimits.windowCeiling;
  } else if (
    args.outcome === "fallback_error" &&
    projectedTail.length === 0 &&
    restoredSectionsCount === 0 &&
    carriedItems.length === 0 &&
    !opts.focus &&
    args.modelSwitchOrigin === undefined
  ) {
    // Pure fallback hand-off with no retained turns or restored working state: delegate to
    // `callbacks.buildLegacyHandoff`, then size against the actual destination limits.
    const legacyOpening = ensureHarnessSender(
      await callbacks.buildLegacyHandoff(
        opts.rawHandoffTemplate,
        opts.closingTracePath,
        compactionEnd({
          reason,
          mode: effectiveMode,
          status: "completed",
          ...(args.summarizeAttempts !== undefined ? { attempt: args.summarizeAttempts } : {}),
          ...(args.errorCode !== undefined ? { errorCode: args.errorCode } : {}),
          ...(args.errorMessage !== undefined ? { errorMessage: args.errorMessage } : {}),
        }),
      ),
    );
    const legacyTotal = estimateFirstRequestTotalTokens({
      targetBaseTokens,
      openingMessage: legacyOpening,
      retainedTail: [],
      extraPendingInputs: opts.syntheticResiduals,
    });
    const legacyOverHard =
      Number.isFinite(targetLimits.hardLimit) && legacyTotal > targetLimits.hardLimit;
    const legacyOverWindow =
      Number.isFinite(targetLimits.windowCeiling) && legacyTotal > targetLimits.windowCeiling;

    if (!legacyOverHard && !legacyOverWindow) {
      finalOpening = legacyOpening;
      finalCarriedTurns = [];
      minimalTotal = legacyTotal;
    } else {
      const trimResult = runIterativeHeadroomTrim({
        limits: targetLimits,
        targetBaseTokens,
        assembly: {
          outcome: args.outcome,
          ...(opts.rawHandoffTemplate !== undefined
            ? { customHandoffTemplate: opts.rawHandoffTemplate }
            : {}),
          defaultZeroLlmTemplate: args.defaultZeroLlmTemplate,
          defaultErrorTemplate: args.defaultErrorTemplate,
          ...(args.errorCode !== undefined ? { errorCode: args.errorCode } : {}),
          ...(args.errorMessage !== undefined ? { errorMessage: args.errorMessage } : {}),
          evictedPrefix: args.evictedPrefix,
          retainedTail: [],
          restoredState: null,
          carriedItems: [],
          ...(opts.closingTracePath !== undefined ? { tracePath: opts.closingTracePath } : {}),
          workspaceDir: opts.workspaceDir,
        },
        summarizeRanOnEvicted: args.summarizeRanOnEvicted,
        extraPendingInputs: opts.syntheticResiduals,
        protectRetainedTail: true,
      });
      finalOpening = ensureHarnessSender(trimResult.openingMessage);
      finalCarriedTurns = [];
      minimalTotal = trimResult.minimalTotal;
      exceededHardLimit = trimResult.exceededHardLimit;
      exceededWindowCeiling = trimResult.exceededWindowCeiling;
    }
  } else {
    const trimResult = runIterativeHeadroomTrim({
      limits: targetLimits,
      targetBaseTokens,
      assembly: {
        outcome: args.outcome,
        ...(args.summaryBody !== undefined ? { summaryBody: args.summaryBody } : {}),
        ...(opts.rawHandoffTemplate !== undefined
          ? { customHandoffTemplate: opts.rawHandoffTemplate }
          : {}),
        defaultZeroLlmTemplate: args.defaultZeroLlmTemplate,
        defaultErrorTemplate: args.defaultErrorTemplate,
        ...(args.errorCode !== undefined ? { errorCode: args.errorCode } : {}),
        ...(args.errorMessage !== undefined ? { errorMessage: args.errorMessage } : {}),
        evictedPrefix: args.evictedPrefix,
        retainedTail: projectedTail,
        restoredState: args.restoredState,
        ...(opts.focus !== undefined ? { focus: opts.focus } : {}),
        carriedItems,
        ...(opts.closingTracePath !== undefined ? { tracePath: opts.closingTracePath } : {}),
        workspaceDir: opts.workspaceDir,
        ...(args.modelSwitchOrigin !== undefined
          ? { modelSwitchOrigin: args.modelSwitchOrigin }
          : {}),
      },
      summarizeRanOnEvicted: args.summarizeRanOnEvicted,
      extraPendingInputs: opts.syntheticResiduals,
      protectRetainedTail: true,
    });

    finalOpening = ensureHarnessSender(trimResult.openingMessage);
    finalCarriedTurns = trimResult.retainedTail;
    minimalTotal = trimResult.minimalTotal;
    exceededHardLimit = trimResult.exceededHardLimit;
    exceededWindowCeiling = trimResult.exceededWindowCeiling;

    pendingTrimState = {
      limits: targetLimits,
      targetBaseTokens,
      outcome: args.outcome,
      ...(args.summaryBody !== undefined ? { summaryBody: args.summaryBody } : {}),
      ...(opts.rawHandoffTemplate !== undefined
        ? { customHandoffTemplate: opts.rawHandoffTemplate }
        : {}),
      defaultZeroLlmTemplate: args.defaultZeroLlmTemplate,
      defaultErrorTemplate: args.defaultErrorTemplate,
      ...(args.errorCode !== undefined ? { errorCode: args.errorCode } : {}),
      ...(args.errorMessage !== undefined ? { errorMessage: args.errorMessage } : {}),
      evictedPrefix: trimResult.evictedPrefix,
      retainedTail: trimResult.retainedTail,
      restoredState: trimResult.restoredState,
      ...(opts.focus !== undefined ? { focus: opts.focus } : {}),
      carriedItems,
      ...(opts.closingTracePath !== undefined ? { tracePath: opts.closingTracePath } : {}),
      workspaceDir: opts.workspaceDir,
      ...(args.modelSwitchOrigin !== undefined
        ? { modelSwitchOrigin: args.modelSwitchOrigin }
        : {}),
      summarizeRanOnEvicted: args.summarizeRanOnEvicted,
    };
  }

  // Recheck cancellation right before durable closure so aborting during opening/assembly never commits.
  if (opts.signal?.aborted) {
    opened.onAbort?.();
    yield* callbacks.emitCompactionEnd(reason, effectiveMode, "aborted", {
      ...(args.summarizeAttempts !== undefined ? { attempt: args.summarizeAttempts } : {}),
    });
    return {
      status: "aborted",
      inBandCommittedTurns: args.inBandCommittedTurns,
      ...(args.remainingCarryOver !== undefined
        ? { remainingCarryOver: args.remainingCarryOver }
        : {}),
    };
  }

  // Never commit an unusable destination whose mandatory payload exceeds the model's window ceiling.
  // Retain the current context, report the capacity failure, and do NOT arm no-reclaim.
  if (exceededWindowCeiling) {
    opened.onAbort?.();
    const errorMessage = "Compacted opening exceeds destination model context window ceiling.";
    applyCircuitBreakerTransition(opts.compactionState, {
      kind: "compaction_end",
      reason,
      mode: effectiveMode,
      status: "fatal",
    });
    yield* callbacks.emitCompactionEnd(reason, effectiveMode, "fatal", {
      ...(args.summarizeAttempts !== undefined ? { attempt: args.summarizeAttempts } : {}),
      errorCode: "invalid_input",
      errorMessage,
    });
    return {
      status: "fatal",
      errorMessage,
      inBandCommittedTurns: args.inBandCommittedTurns,
      ...(args.remainingCarryOver !== undefined
        ? { remainingCarryOver: args.remainingCarryOver }
        : {}),
    };
  }

  if (exceededHardLimit) {
    opts.compactionState.noReclaimArmed = true;
    noReclaimFloor = minimalTotal;
    opts.compactionState.noReclaimFloor = noReclaimFloor;
  } else {
    opts.compactionState.noReclaimArmed = false;
    delete opts.compactionState.noReclaimFloor;
  }

  // Seed destination LLM client's history with opening + carried turns (when `setHistory` is supported)
  // and consume BOTH `(history, carryOver)` outputs so the opening is never duplicated on the first request.
  const wireOpening = extractWireOpening(finalOpening);
  let pendingOpening: AmspRecord | null = wireOpening;
  let postRotationCarryOver: AmspRecord[] = [];
  if (typeof opened.llm?.setHistory === "function" && finalCarriedTurns.length > 0) {
    const { history, carryOver } = assembleHistoryAndCarryOver({
      priorOpening: wireOpening,
      retainedTurns: finalCarriedTurns,
      localTurns: [],
      pendingUserInputs: [],
    });
    opened.llm.setHistory(history);
    pendingOpening = null;
    postRotationCarryOver = carryOver;
  }

  // Commit durably inside `_001.jsonl` before `compaction_end(status: "completed")`.
  const commitRes = yield* commitClosingSpan({
    reason,
    mode: effectiveMode,
    ...(opts.closingTracePath !== undefined ? { tracePath: opts.closingTracePath } : {}),
    openingMessage: finalOpening,
    carriedTurns: finalCarriedTurns,
    ...(args.summarizeAttempts !== undefined ? { attempt: args.summarizeAttempts } : {}),
    ...(args.outcome === "fallback_error" && args.errorCode !== undefined
      ? { errorCode: args.errorCode }
      : {}),
    ...(args.outcome === "fallback_error" && args.errorMessage !== undefined
      ? { errorMessage: args.errorMessage }
      : {}),
    ...(opts.signal !== undefined ? { signal: opts.signal } : {}),
    callbacks,
    compactionState: opts.compactionState,
    isManual,
  });
  if (!commitRes.ok) {
    opened.onAbort?.();
    if (commitRes.aborted) {
      return {
        status: "aborted",
        inBandCommittedTurns: args.inBandCommittedTurns,
        ...(args.remainingCarryOver !== undefined
          ? { remainingCarryOver: args.remainingCarryOver }
          : {}),
      };
    }
    return {
      status: "fatal",
      errorMessage: commitRes.errorMessage,
      inBandCommittedTurns: args.inBandCommittedTurns,
      ...(args.remainingCarryOver !== undefined
        ? { remainingCarryOver: args.remainingCarryOver }
        : {}),
    };
  }

  if (callbacks.beforeCommit) {
    try {
      await callbacks.beforeCommit();
    } catch (err) {
      opened.onAbort?.();
      throw err;
    }
  }
  opened.onCommit?.();
  return {
    status: "completed",
    opened,
    traceOpening: finalOpening,
    wirePendingOpening: wireOpening,
    pendingOpening,
    postRotationCarryOver,
    carriedTurns: finalCarriedTurns,
    pendingTrimState,
    noReclaimFloor,
    skippedLlmByPruning: args.skippedLlmByPruning,
    usedFallback: args.outcome === "fallback_error",
  };
}

function extractWireOpening(opening: AmspRecord | null): AmspRecord | null {
  if (!opening || !isCompleteModelMessage(opening)) return opening;
  const p = opening.payload as { type?: string; text?: string; sender?: string };
  if (p.type !== "text" || typeof p.text !== "string") return opening;
  const { openingWithoutCarried, carriedItems } = extractCarriedUserRequest(p.text);
  if (carriedItems.length === 0) return opening;
  return openingWithoutCarried !== "" ? userText(openingWithoutCarried, "harness") : null;
}

/**
 * Reconstructs `PendingTurnOneTrimState` from a `sender: "harness"` opening record after process
 * restart so pre-Turn-1 input growth can still trim safely if needed.
 */
export function reconstructTrimStateFromOpening(opts: {
  opening: AmspRecord | null;
  retainedTail: readonly CanonicalTurn[];
  limits: HeadroomLimits;
  targetBaseTokens: number;
  workspaceDir: string;
  sessionId: string;
  tracePath?: string;
}): PendingTurnOneTrimState | null {
  if (!opts.opening || !isCompleteModelMessage(opts.opening)) return null;
  const p = opts.opening.payload as { type?: string; text?: string; sender?: string };
  if (p.type !== "text" || typeof p.text !== "string" || p.sender !== "harness") return null;
  const { openingWithoutCarried, carriedItems } = extractCarriedUserRequest(p.text);
  const modelSwitchOrigin =
    parseInPlaceModelSwitch(openingWithoutCarried, opts.sessionId) ??
    parseModelSwitchMessage(openingWithoutCarried) ??
    undefined;
  const bodyText = openingWithoutCarried
    .replace(new RegExp(`^\\[${MARKER_TAGS.contextSummary}\\]\\n?`), "")
    .replace(new RegExp(`\\n?\\[/${MARKER_TAGS.contextSummary}\\]$`), "")
    .trim();
  const shardPath =
    opts.tracePath ??
    (opts.retainedTail[0]?.shardFilename
      ? path.join(opts.workspaceDir, opts.retainedTail[0].shardFilename)
      : undefined);

  return {
    limits: opts.limits,
    targetBaseTokens: opts.targetBaseTokens,
    outcome: bodyText !== "" ? "summary" : "discard",
    ...(bodyText !== "" ? { summaryBody: bodyText } : {}),
    evictedPrefix: [],
    retainedTail: opts.retainedTail.map(cloneCanonicalTurn),
    restoredState: null,
    carriedItems,
    ...(shardPath !== undefined ? { tracePath: shardPath } : {}),
    workspaceDir: opts.workspaceDir,
    ...(modelSwitchOrigin !== undefined ? { modelSwitchOrigin } : {}),
    summarizeRanOnEvicted: startsWithMarker(openingWithoutCarried, MARKER_TAGS.contextSummary),
  };
}
