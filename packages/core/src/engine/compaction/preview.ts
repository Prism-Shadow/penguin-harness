/**
 * Side-effect-free compaction dry-run preview engine (`penguin session compact --dry-run` /
 * `POST /api/sessions/:sessionId/compact/preview`, PRFC-0046).
 *
 * Evaluates BOTH the automatic checkpoint verdict and the manual `/compact` plan against a
 * Session's Trace, active policy, and installed hooks with ZERO LLM calls and ZERO disk writes.
 * Installed `compaction` hook scripts execute ONLY when the host provides a strict `read-only`,
 * `closed-temp`, no-network `SpawnConfiner`; `stop` hooks are listed statically and never executed.
 */
import path from "node:path";
import { extractCarriedUserRequest, MARKER_TAGS } from "@prismshadow/amsp/markers";
import { isCompleteModelMessage } from "@prismshadow/amsp/records";
import type { AmspRecord, CompactionMode } from "@prismshadow/amsp/records";
import { scriptCompactionHook } from "../../hooks/script-hook.js";
import type { EnvironmentInterface, SpawnConfiner } from "../../interfaces/index.js";
import { approximateTokens, resolveContextWindow } from "../../llm/context-limits.js";
import {
  DEFAULT_POST_PRUNE_BUDGET_RATIO,
  DEFAULT_ZERO_LLM_HANDOFF_NOTE,
} from "../../state/compaction-config.js";
import type { ResolvedCompactionPolicy } from "../../state/compaction-config.js";
import { COMPACTION_SCRATCHPAD_PLACEHOLDER } from "../../state/default-config.js";
import type { HookManifest } from "../../plugin/library-reader.js";
import type { ModelRef } from "../../state/project-config.js";
import { resumeTrace } from "../../trace/resume.js";
import { foldCircuitBreakerEvents } from "./canonical-turns.js";
import { computeHeadroomLimits, estimateFirstRequestTotalTokens } from "./headroom.js";
import { partitionRetainedTail } from "./keep-tail.js";
import { approximateCanonicalTurnTokens, evaluateToolOutputPruning } from "./mask-observations.js";
import { assembleOpeningMessage } from "./opening-assembly.js";
import { collectRestoreState, isUnattendedReadAuthorized } from "./restore-state.js";
import type { CanonicalTurn, RestorationPolicy } from "./types.js";

export interface PreviewHookEntryResult {
  name: string;
  command: string;
  decision?: "compact" | "skip";
  focus?: string;
  reason?: string;
  durationMs?: number;
  error?: string;
}

export interface CompactionPreviewResult {
  session: {
    sessionId: string;
    status: string;
    shardFilename: string;
    completedTurns: number;
    approvalMode: string;
    isSubagent: boolean;
  };
  occupancy: {
    contextTokens: number;
    compactionThreshold: number;
    thresholdMode: "automatic" | "manual" | "disabled";
    percentage?: number;
    postTurnThreshold?: number;
    contextWindow: number;
    surchargeTier?: number;
  };
  automatic_checkpoint: {
    context: {
      status: "triggered" | "not_triggered" | "disabled";
      remainingTokens?: number;
    };
    post_turn: {
      status: "would_fire" | "not_triggered" | "disabled";
      threshold?: number;
    };
    turns: {
      status: "triggered" | "not_triggered" | "disabled";
      currentTurns: number;
      maxSessionTurns: number;
    };
    circuit_breaker: {
      status: "ok" | "summarize_tripped" | "fatal_tripped";
      consecutiveSummarizeFailures: number;
      consecutiveFatalRotations: number;
      maxConsecutiveFailures: number;
    };
    compaction_hooks: {
      status:
        | "none"
        | "skipped_subagent"
        | "hooks_disabled"
        | "not_executed"
        | "evaluated"
        | "skipped_by_priority";
      reason?: string;
      results: PreviewHookEntryResult[];
    };
    stop_hooks: { name: string; command: string }[];
    auto_outcome: {
      willFire: boolean;
      triggerReason?: "manual" | "context" | "post_turn" | "turns" | "hook";
      skipsLlmByPruning: boolean;
      prunedSavedTokens: number;
      projectedAfterPruneTokens: number;
      postPruneBudget?: number;
      summary: string;
    };
  };
  manual_compact_plan: {
    mode: CompactionMode;
    available: boolean;
    refusalReason?: string;
    focus?: string;
    retain_tokens: {
      budget: number;
      startTurn?: number;
      endTurn?: number;
      keptTurns: number;
      estimatedTokens: number;
    };
    summarize?: {
      startTurn?: number;
      endTurn?: number;
      evictedTurns: number;
      rawTokens: number;
      prunedTokens: number;
      savedTokens: number;
      model: ModelRef;
      isAuxiliaryModel: boolean;
      estimate: true;
    };
    restore_state: {
      diskReadsAuthorized: boolean;
      recentFiles: string[];
      scratchpadPlanTokens?: number;
      scratchpadFilesCount: number;
      backgroundTasks: string[];
    };
  };
  warnings: string[];
}

export interface PreviewInstalledHookPackage {
  manifest: HookManifest;
  dir: string;
}

export interface EvaluateCompactionPreviewOptions {
  sessionId: string;
  sessionStatus: string;
  approvalMode: string;
  isSubagent?: boolean;
  tracePath?: string;
  traceRecords: readonly AmspRecord[];
  /** All available shard record lists (oldest -> latest) for multi-shard circuit-breaker folding. */
  allShardMessages?: readonly (readonly AmspRecord[])[];
  workspaceDir: string;
  scratchpadDir?: string;
  activeModel: ModelRef;
  policy: ResolvedCompactionPolicy;
  focus?: string;
  /** Live consecutive failure counters when the Session is currently resident in memory. */
  liveCircuitBreaker?: {
    consecutiveSummarizeFailures: number;
    consecutiveFatalRotations: number;
  };
  /** Live `Session.compactability()` result when the Session is resident in memory. */
  liveCompactability?: "ok" | "unsupported" | "empty" | "just_compacted";
  /** Live Task/queue/steering/notice state when the Session is resident in memory. */
  liveCheckpoint?: {
    taskRunning: boolean;
    hasQueuedCompact: boolean;
    queuedCompactReason?: "manual" | "hook";
    queuedCompactFocus?: string;
    hasSteering: boolean;
    hasPendingNotices: boolean;
  };
  /** Live base token estimate (system prompt + tools) when available. */
  baseTokensEstimate?: number;
  /** Caller's explicit Agent `handoff_note` template when configured (`undefined` = built-in default). */
  rawHandoffTemplate?: string;
  /** Installed hook packages on the Agent. */
  installedHooks?: readonly PreviewInstalledHookPackage[];
  /** Whether `hooks.enabled` is true on the Agent (defaults to true). */
  hooksEnabled?: boolean;
  /**
   * Strict `read-only` + `closed-temp` + no-network `SpawnConfiner`.
   * When null/undefined, installed `compaction` hook scripts are NOT executed (`not_executed`).
   */
  readOnlyConfiner?: SpawnConfiner | null;
  /** Optional `EnvironmentInterface` (for live background task inspection). */
  env?: EnvironmentInterface;
  /** Confined restoration policy snapshot (`denyAll`, `interactiveApproval`, `maskPaths`, `protectedPaths`). */
  restorationPolicy?: RestorationPolicy;
  /**
   * Optional lazy restoration policy resolver evaluated freshly at Stage 3 (after hooks finish) so
   * approval changes during hook execution take effect immediately.
   */
  resolveRestorationPolicy?: () =>
    RestorationPolicy | undefined | Promise<RestorationPolicy | undefined>;
  /** Additional warnings (e.g. `summarize_model` not configured or missing credentials). */
  extraWarnings?: readonly string[];
}

function extractPriorOpeningInnerBody(priorOpening: AmspRecord | null): string | undefined {
  if (!priorOpening || !isCompleteModelMessage(priorOpening)) return undefined;
  const p = priorOpening.payload as { type?: string; text?: string };
  if (p.type !== "text" || typeof p.text !== "string") return undefined;
  const { openingWithoutCarried } = extractCarriedUserRequest(p.text);
  const semantic = openingWithoutCarried.trim();
  if (semantic === "") return undefined;
  const stripped = semantic
    .replace(new RegExp(`^\\[${MARKER_TAGS.contextSummary}\\]\\n?`), "")
    .replace(new RegExp(`\\n?\\[/${MARKER_TAGS.contextSummary}\\]$`), "")
    .trim();
  return stripped !== "" ? stripped : undefined;
}

function estimateTraceBaseTokens(
  meta: { system_prompt?: string } | undefined,
  records: readonly AmspRecord[],
): number {
  const sysTokens = meta?.system_prompt ? approximateTokens(meta.system_prompt) : 0;
  let toolsTokens = 0;
  for (const r of records) {
    if (r.type === "event_msg") {
      const p = r.payload as { type?: string; tools?: unknown };
      if (p.type === "tool_list_ready" && Array.isArray(p.tools) && p.tools.length > 0) {
        toolsTokens = approximateTokens(JSON.stringify(p.tools));
        break;
      }
    }
  }
  return sysTokens + toolsTokens;
}

/**
 * Pure read-only dry-run compaction preview evaluator.
 * Executes zero LLM calls and makes zero disk writes.
 */
export async function evaluateCompactionPreview(
  opts: EvaluateCompactionPreviewOptions,
): Promise<CompactionPreviewResult> {
  const shardFilename = opts.tracePath
    ? path.basename(opts.tracePath)
    : `${opts.sessionId}_001.jsonl`;
  const predecessorMessages =
    opts.allShardMessages && opts.allShardMessages.length > 1
      ? opts.allShardMessages[opts.allShardMessages.length - 2]
      : undefined;
  // Derive cold preview closure, turns, occupancy, and pending opening directly from `resumeTrace`
  // so cold preview and replay agree 1:1 (including model-switch handoff closures).
  const resumed = resumeTrace([...opts.traceRecords], {
    ...(opts.tracePath !== undefined ? { tracePath: opts.tracePath } : {}),
    ...(predecessorMessages !== undefined ? { predecessorMessages: [...predecessorMessages] } : {}),
  });

  const shardClosed = resumed.contextClosed === true;
  const isSubagent = opts.isSubagent === true || resumed.meta?.payload.source === "subagent";
  const allTurns: CanonicalTurn[] = [
    ...(resumed.retainedTurns ?? []),
    ...(resumed.localTurns ?? []),
  ];
  const completedTurns = resumed.sessionTurns;
  const contextTokens = resumed.lastRequestTotal;
  const priorOpening =
    resumed.priorOpening ?? resumed.openingSummary ?? resumed.pendingSummary ?? null;
  const { policy } = opts;
  const threshold = policy.maxContextLength;
  const contextWindow =
    resolveContextWindow(resumed.meta?.payload.model_context_window) ?? policy.threshold.window;

  const foldedBreakers =
    opts.allShardMessages && opts.allShardMessages.length > 0
      ? foldCircuitBreakerEvents(opts.allShardMessages)
      : {
          consecutiveSummarizeFailures: resumed.compactionState?.consecutiveSummarizeFailures ?? 0,
          consecutiveFatalRotations: resumed.compactionState?.consecutiveFatalRotations ?? 0,
        };
  const consecutiveSummarizeFailures =
    opts.liveCircuitBreaker?.consecutiveSummarizeFailures ??
    foldedBreakers.consecutiveSummarizeFailures;
  const consecutiveFatalRotations =
    opts.liveCircuitBreaker?.consecutiveFatalRotations ?? foldedBreakers.consecutiveFatalRotations;

  // Live checkpoint phase: when a Task is running or steering/notices are pending, we are
  // NOT at a natural Task boundary (`turn_end`), so `post_turn_ratio` does not fire yet and
  // `compaction` hooks see `phase: "turn_end"`.
  const liveCkpt = opts.liveCheckpoint;
  const atTaskBoundary = liveCkpt
    ? !liveCkpt.taskRunning && !liveCkpt.hasSteering && !liveCkpt.hasPendingNotices
    : opts.sessionStatus !== "running";
  const checkpointPhase: "turn_end" | "task_end" = atTaskBoundary ? "task_end" : "turn_end";

  // Built-in triggers
  const contextStatus: CompactionPreviewResult["automatic_checkpoint"]["context"] =
    threshold <= 0
      ? { status: "disabled" }
      : contextTokens >= threshold
        ? { status: "triggered", remainingTokens: 0 }
        : { status: "not_triggered", remainingTokens: Math.max(0, threshold - contextTokens) };

  const postTurnThreshold = policy.postTurnThreshold;
  const postTurnStatus: CompactionPreviewResult["automatic_checkpoint"]["post_turn"] =
    postTurnThreshold === undefined || threshold <= 0
      ? { status: "disabled" }
      : atTaskBoundary && contextTokens >= postTurnThreshold
        ? { status: "would_fire", threshold: postTurnThreshold }
        : { status: "not_triggered", threshold: postTurnThreshold };

  const turnsStatus: CompactionPreviewResult["automatic_checkpoint"]["turns"] =
    policy.maxSessionTurns <= 0
      ? {
          status: "disabled",
          currentTurns: completedTurns,
          maxSessionTurns: policy.maxSessionTurns,
        }
      : completedTurns >= policy.maxSessionTurns
        ? {
            status: "triggered",
            currentTurns: completedTurns,
            maxSessionTurns: policy.maxSessionTurns,
          }
        : {
            status: "not_triggered",
            currentTurns: completedTurns,
            maxSessionTurns: policy.maxSessionTurns,
          };

  const circuitStatus: "ok" | "summarize_tripped" | "fatal_tripped" =
    consecutiveFatalRotations >= policy.maxConsecutiveFailures
      ? "fatal_tripped"
      : consecutiveSummarizeFailures >= policy.maxConsecutiveFailures
        ? "summarize_tripped"
        : "ok";

  // Installed hooks inventory
  const installedPackages = opts.installedHooks ?? [];
  const compactionHookEntries: {
    pkg: PreviewInstalledHookPackage;
    command: string;
    timeout?: number;
  }[] = [];
  const stopHooks: { name: string; command: string }[] = [];
  for (const pkg of installedPackages) {
    for (const cmd of pkg.manifest.compaction ?? []) {
      compactionHookEntries.push({
        pkg,
        command: cmd.command,
        ...(cmd.timeout !== undefined ? { timeout: cmd.timeout } : {}),
      });
    }
    for (const cmd of pkg.manifest.stop ?? []) {
      stopHooks.push({ name: pkg.manifest.name, command: cmd.command });
    }
  }

  // Live checkpoint priority:
  // 1. Queued manual compaction (`manual` — resets breaker, so not blocked by `fatal_tripped`)
  // 2. Hard context threshold (`context`)
  // 3. Post-turn soft threshold (`post_turn`, natural Task boundary only)
  // 4. Turn-count threshold (`turns`)
  // 5. Deferred or newly triggered `compaction` hooks (`hook`, only when 1-4 did not fire,
  //    `completedTurns >= 1`, and `circuitStatus !== "fatal_tripped"`)
  const queuedManualCandidate =
    liveCkpt?.hasQueuedCompact === true &&
    liveCkpt.queuedCompactReason !== "hook" &&
    completedTurns > 0
      ? ("manual" as const)
      : undefined;
  const queuedHookCandidate =
    liveCkpt?.hasQueuedCompact === true &&
    liveCkpt.queuedCompactReason === "hook" &&
    completedTurns > 0 &&
    circuitStatus !== "fatal_tripped"
      ? ("hook" as const)
      : undefined;
  const builtinTrigger: "context" | "post_turn" | "turns" | undefined =
    completedTurns > 0 && circuitStatus !== "fatal_tripped"
      ? contextStatus.status === "triggered"
        ? "context"
        : postTurnStatus.status === "would_fire"
          ? "post_turn"
          : turnsStatus.status === "triggered"
            ? "turns"
            : undefined
      : undefined;
  const higherPriorityTrigger: "manual" | "context" | "post_turn" | "turns" | undefined =
    queuedManualCandidate ?? builtinTrigger;

  let hookSection: CompactionPreviewResult["automatic_checkpoint"]["compaction_hooks"];
  let hookWouldFire = false;
  let hookFocus: string | undefined;

  if (compactionHookEntries.length === 0) {
    hookSection = { status: "none", results: [] };
  } else if (isSubagent) {
    hookSection = {
      status: "skipped_subagent",
      reason: "child subagent sessions run zero hooks",
      results: [],
    };
  } else if (opts.hooksEnabled === false) {
    hookSection = {
      status: "hooks_disabled",
      reason: "hooks.enabled is false",
      results: [],
    };
  } else if (completedTurns === 0) {
    hookSection = {
      status: "not_executed",
      reason: "no completed turns",
      results: [],
    };
  } else if (higherPriorityTrigger !== undefined) {
    hookSection = {
      status: "skipped_by_priority",
      reason: `${higherPriorityTrigger} already fires`,
      results: [],
    };
  } else if (circuitStatus === "fatal_tripped") {
    hookSection = {
      status: "not_executed",
      reason: "fatal-rotation circuit breaker tripped",
      results: [],
    };
  } else if (!opts.readOnlyConfiner) {
    hookSection = {
      status: "not_executed",
      reason: "read-only closed-temp sandbox unavailable",
      results: compactionHookEntries.map((e) => ({
        name: e.pkg.manifest.name,
        command: e.command,
      })),
    };
  } else {
    // Execute compaction hook scripts strictly under the provided read-only closed-temp confiner with `dry_run: true`.
    const results: PreviewHookEntryResult[] = [];
    for (const entry of compactionHookEntries) {
      const hook = scriptCompactionHook(entry.pkg.manifest.name, entry.pkg.dir, entry.command, {
        ...(entry.timeout !== undefined ? { timeoutS: entry.timeout } : {}),
        confineSpawn: () => opts.readOnlyConfiner!,
        sanitizedEnv: true,
        scope: {
          workspaceDir: opts.workspaceDir,
          ...(opts.scratchpadDir !== undefined ? { scratchpadDir: opts.scratchpadDir } : {}),
        },
      });
      const started = Date.now();
      try {
        const res = await hook.run({
          sessionId: opts.sessionId,
          ...(opts.tracePath !== undefined ? { tracePath: opts.tracePath } : {}),
          ...(opts.scratchpadDir !== undefined ? { scratchpadDir: opts.scratchpadDir } : {}),
          phase: checkpointPhase,
          contextTokens,
          compactionThreshold: threshold,
          contextWindow,
          sessionTurns: completedTurns,
          dryRun: true,
        });
        const durationMs = Date.now() - started;
        const decision = res?.decision ?? "skip";
        results.push({
          name: entry.pkg.manifest.name,
          command: entry.command,
          decision,
          ...(res?.focus !== undefined ? { focus: res.focus } : {}),
          ...(res?.reason !== undefined ? { reason: res.reason } : {}),
          durationMs,
        });
        if (decision === "compact" && !hookWouldFire) {
          hookWouldFire = true;
          hookFocus = res?.focus;
        }
      } catch (err) {
        results.push({
          name: entry.pkg.manifest.name,
          command: entry.command,
          durationMs: Date.now() - started,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }
    hookSection = {
      status: "evaluated",
      results,
    };
  }

  // Evaluate pruning projection for automatic checkpoint using the same opening assembly and
  // `estimateFirstRequestTotalTokens` + `limits.softLimit` checks as live Stage 1.
  const pruneAll = evaluateToolOutputPruning(allTurns, policy.pruneToolOutputs, {
    workspaceDir: opts.workspaceDir,
    ...(opts.tracePath !== undefined ? { tracePath: opts.tracePath } : {}),
  });
  const baseTokens =
    opts.baseTokensEstimate ?? estimateTraceBaseTokens(resumed.meta?.payload, opts.traceRecords);
  const priorOpeningBody = extractPriorOpeningInnerBody(priorOpening);
  const defaultZeroLlmTemplate = opts.scratchpadDir
    ? DEFAULT_ZERO_LLM_HANDOFF_NOTE.split(COMPACTION_SCRATCHPAD_PLACEHOLDER).join(
        opts.scratchpadDir,
      )
    : DEFAULT_ZERO_LLM_HANDOFF_NOTE;
  const zeroLlmOpening = assembleOpeningMessage({
    outcome: "zero_llm",
    ...(priorOpeningBody !== undefined ? { summaryBody: priorOpeningBody } : {}),
    ...(opts.rawHandoffTemplate !== undefined
      ? { customHandoffTemplate: opts.rawHandoffTemplate }
      : {}),
    defaultZeroLlmTemplate,
    evictedPrefix: [],
    retainedTail: pruneAll.turns,
    restoredState: null,
    ...(opts.tracePath !== undefined ? { tracePath: opts.tracePath } : {}),
    workspaceDir: opts.workspaceDir,
  });
  const pendingExtraInputs = (resumed.carryOver ?? []).filter((m) => m !== priorOpening);
  const projectedAfterPruneTokens = estimateFirstRequestTotalTokens({
    targetBaseTokens: baseTokens,
    openingMessage: zeroLlmOpening,
    retainedTail: pruneAll.turns,
    extraPendingInputs: pendingExtraInputs,
  });

  const rawWinner: "manual" | "context" | "post_turn" | "turns" | "hook" | undefined =
    higherPriorityTrigger ?? queuedHookCandidate ?? (hookWouldFire ? "hook" : undefined);
  const effectiveHookFocus =
    rawWinner === "hook" ? (liveCkpt?.queuedCompactFocus ?? hookFocus) : undefined;
  const deferredByDiscard = rawWinner !== undefined && policy.mode === "discard" && !atTaskBoundary;
  const willFire = rawWinner !== undefined && !deferredByDiscard;
  const winningTrigger = willFire ? rawWinner : undefined;

  const activeTriggerBudget =
    winningTrigger === "post_turn" && postTurnThreshold !== undefined
      ? postTurnThreshold
      : threshold;
  const postPruneBudget =
    activeTriggerBudget > 0
      ? Math.floor(DEFAULT_POST_PRUNE_BUDGET_RATIO * activeTriggerBudget)
      : undefined;

  const limits = computeHeadroomLimits({
    contextWindow,
    effectiveThreshold: threshold,
    ...(policy.postTurnRatio !== undefined ? { postTurnRatio: policy.postTurnRatio } : {}),
  });

  const skipsLlmByPruning =
    willFire &&
    winningTrigger !== undefined &&
    policy.mode === "summarize" &&
    policy.pruneToolOutputs.enabled &&
    (winningTrigger === "context" ||
      winningTrigger === "post_turn" ||
      (winningTrigger === "hook" && !effectiveHookFocus)) &&
    postPruneBudget !== undefined &&
    (pruneAll.prunedToolCount > 0 || pruneAll.strippedImageCount > 0) &&
    projectedAfterPruneTokens <= postPruneBudget &&
    projectedAfterPruneTokens <= limits.softLimit &&
    projectedAfterPruneTokens < limits.windowCeiling;

  let autoSummary: string;
  if (deferredByDiscard) {
    autoSummary =
      rawWinner === "manual"
        ? "queued manual compaction deferred until natural task_end boundary (mode=discard)"
        : `${rawWinner} deferred until natural task_end boundary (mode=discard)`;
  } else if (winningTrigger === "manual") {
    autoSummary =
      policy.mode === "discard"
        ? "queued manual compaction will discard history at task_end"
        : "queued manual compaction will execute at the next turn checkpoint";
  } else if (circuitStatus === "fatal_tripped") {
    autoSummary = `automatic triggers paused by fatal-rotation circuit breaker (${consecutiveFatalRotations}/${policy.maxConsecutiveFailures})`;
  } else if (winningTrigger === undefined) {
    autoSummary =
      liveCkpt?.hasQueuedCompact && completedTurns === 0
        ? "queued manual compaction has no completed turns to compact"
        : "no automatic trigger would fire";
  } else if (policy.mode === "discard") {
    autoSummary = `${winningTrigger} would discard history at task_end`;
  } else if (skipsLlmByPruning && postPruneBudget !== undefined) {
    autoSummary = `prune_tool_outputs saves ~${pruneAll.savedTokens.toLocaleString()} tokens -> ${projectedAfterPruneTokens.toLocaleString()} <= ${postPruneBudget.toLocaleString()} (75% of ${activeTriggerBudget.toLocaleString()}) -> skips LLM summary`;
  } else if (circuitStatus === "summarize_tripped") {
    autoSummary = `${winningTrigger} would rotate via deterministic hand-off (summarize circuit breaker tripped ${consecutiveSummarizeFailures}/${policy.maxConsecutiveFailures})`;
  } else {
    autoSummary = `${winningTrigger} would run Stage 1 pruning (saves ~${pruneAll.savedTokens.toLocaleString()} tokens) + Stage 2 summarization`;
  }

  // Manual `/compact` plan (shares exact closure-aware, focus-discard, and resident `compactability()` rules)
  const focusRejectedInDiscard =
    policy.mode === "discard" && opts.focus !== undefined && opts.focus.trim().length > 0;
  const baseManualAvailable =
    opts.liveCompactability !== undefined ? opts.liveCompactability === "ok" : completedTurns > 0;
  const manualAvailable = !focusRejectedInDiscard && baseManualAvailable;
  const manualRefusal = focusRejectedInDiscard
    ? "focus_unsupported_in_discard"
    : opts.liveCompactability !== undefined
      ? opts.liveCompactability === "ok"
        ? undefined
        : opts.liveCompactability === "just_compacted"
          ? "already_compacted"
          : opts.liveCompactability === "empty"
            ? "nothing_to_compact"
            : opts.liveCompactability
      : manualAvailable
        ? undefined
        : shardClosed || priorOpening !== null
          ? "already_compacted"
          : "nothing_to_compact";

  const upfrontCap = Number.isFinite(limits.softLimit)
    ? Math.max(0, limits.softLimit - baseTokens - 1024)
    : undefined;
  const partitioned = partitionRetainedTail(allTurns, {
    retainTokens: policy.mode === "summarize" ? policy.retainTokens : 0,
    ...(upfrontCap !== undefined ? { upfrontTokenCeiling: upfrontCap } : {}),
    isManualCompact: true,
    hasSummarize: policy.mode === "summarize",
  });

  const manualPruned = evaluateToolOutputPruning(
    [...partitioned.evictedPrefix, ...partitioned.retainedTail],
    policy.pruneToolOutputs,
    {
      workspaceDir: opts.workspaceDir,
      ...(opts.tracePath !== undefined ? { tracePath: opts.tracePath } : {}),
      retainedTailTokens: partitioned.retainedTokens,
      protectedTailTurnCount: partitioned.retainedTail.length,
    },
  );
  const manualEvictedRawTokens = partitioned.evictedPrefix.reduce(
    (sum, t) => sum + approximateCanonicalTurnTokens(t),
    0,
  );
  const manualEvictedPrunedTurns = manualPruned.turns.slice(0, partitioned.evictedPrefix.length);
  const manualEvictedPrunedTokens = manualEvictedPrunedTurns.reduce(
    (sum, t) => sum + approximateCanonicalTurnTokens(t),
    0,
  );

  // Stage 3 restore_state preview (pure read-only, side-effect-free — never calls env.fileSystem()).
  // Re-evaluate restoration authorization freshly AFTER hooks finish so approval revocations
  // during hook execution take effect immediately.
  const effectiveRestPolicy = opts.resolveRestorationPolicy
    ? await opts.resolveRestorationPolicy()
    : opts.restorationPolicy;
  const diskReadsAuthorized = isUnattendedReadAuthorized({
    ...(opts.env !== undefined ? { env: opts.env } : {}),
    ...(effectiveRestPolicy !== undefined ? { restorationPolicy: effectiveRestPolicy } : {}),
  });
  const restoredBundle =
    policy.mode === "summarize"
      ? await collectRestoreState({
          config: policy.restoreState,
          evictedPrefix: partitioned.evictedPrefix,
          allTurns,
          workspaceDir: opts.workspaceDir,
          ...(opts.scratchpadDir !== undefined ? { sessionScratchpadDir: opts.scratchpadDir } : {}),
          sessionId: opts.sessionId,
          ...(opts.env !== undefined ? { env: opts.env } : {}),
          ...(effectiveRestPolicy !== undefined ? { restorationPolicy: effectiveRestPolicy } : {}),
          sideEffectFreeRead: true,
        })
      : null;

  const backgroundTasks: string[] = [];
  if (policy.mode === "summarize" && policy.restoreState.backgroundTasks && opts.env) {
    for (const cmd of opts.env.listBackgroundCommands?.() ?? []) {
      if (cmd.running) backgroundTasks.push(`exec_command ${cmd.processId}`);
    }
    for (const sub of opts.env.listBackgroundSubagents?.() ?? []) {
      if (sub.running && sub.subagentId) backgroundTasks.push(`run_subagent ${sub.subagentId}`);
    }
  }

  const summarizeTargetModel: ModelRef = policy.summarizeModel ?? opts.activeModel;

  return {
    session: {
      sessionId: opts.sessionId,
      status: opts.sessionStatus,
      shardFilename,
      completedTurns,
      approvalMode: opts.approvalMode,
      isSubagent,
    },
    occupancy: {
      contextTokens,
      compactionThreshold: threshold,
      thresholdMode: policy.threshold.mode,
      ...(threshold > 0 ? { percentage: Math.round((contextTokens / threshold) * 1000) / 10 } : {}),
      ...(postTurnThreshold !== undefined ? { postTurnThreshold } : {}),
      contextWindow,
      ...(policy.threshold.surchargeTier !== undefined
        ? { surchargeTier: policy.threshold.surchargeTier }
        : {}),
    },
    automatic_checkpoint: {
      context: contextStatus,
      post_turn: postTurnStatus,
      turns: turnsStatus,
      circuit_breaker: {
        status: circuitStatus,
        consecutiveSummarizeFailures,
        consecutiveFatalRotations,
        maxConsecutiveFailures: policy.maxConsecutiveFailures,
      },
      compaction_hooks: hookSection,
      stop_hooks: stopHooks,
      auto_outcome: {
        willFire: winningTrigger !== undefined,
        ...(winningTrigger !== undefined ? { triggerReason: winningTrigger } : {}),
        skipsLlmByPruning,
        prunedSavedTokens: pruneAll.savedTokens,
        projectedAfterPruneTokens,
        ...(postPruneBudget !== undefined ? { postPruneBudget } : {}),
        summary: autoSummary,
      },
    },
    manual_compact_plan: {
      mode: policy.mode,
      available: manualAvailable,
      ...(manualRefusal !== undefined ? { refusalReason: manualRefusal } : {}),
      ...(opts.focus !== undefined ? { focus: opts.focus } : {}),
      retain_tokens: {
        budget: policy.retainTokens,
        ...(partitioned.retainedTail.length > 0
          ? {
              startTurn: partitioned.evictedPrefix.length,
              endTurn: allTurns.length - 1,
            }
          : {}),
        keptTurns: partitioned.retainedTail.length,
        estimatedTokens: partitioned.retainedTokens,
      },
      ...(policy.mode === "summarize"
        ? {
            summarize: {
              ...(partitioned.evictedPrefix.length > 0
                ? {
                    startTurn: 0,
                    endTurn: partitioned.evictedPrefix.length - 1,
                  }
                : {}),
              evictedTurns: partitioned.evictedPrefix.length,
              rawTokens: manualEvictedRawTokens,
              prunedTokens: manualEvictedPrunedTokens,
              savedTokens: Math.max(0, manualEvictedRawTokens - manualEvictedPrunedTokens),
              model: summarizeTargetModel,
              isAuxiliaryModel: policy.summarizeModel !== undefined,
              estimate: true as const,
            },
          }
        : {}),
      restore_state: {
        diskReadsAuthorized,
        recentFiles: restoredBundle?.fileCandidates.map((f) => f.displayPath) ?? [],
        ...(restoredBundle?.scratchpad?.planContent !== undefined
          ? { scratchpadPlanTokens: approximateTokens(restoredBundle.scratchpad.planContent) }
          : {}),
        scratchpadFilesCount: restoredBundle?.scratchpad?.fileListing.length ?? 0,
        backgroundTasks,
      },
    },
    warnings: [...policy.warnings, ...(opts.extraWarnings ?? [])],
  };
}
