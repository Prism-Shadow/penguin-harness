/**
 * Cohesive reducer for AMSP `event_msg` records and server-side `GoalServerEvent`s.
 */
import type { EventMessage, HookPayload } from "@prismshadow/penguin-core";
import type { GoalServerEvent } from "@prismshadow/penguin-server/api";

import { applyApprovalDecision, closeOpenStreams } from "./model-reducer.js";
import {
  callKey,
  classifyRequestEnd,
  compactionDegradedInfo,
  goalHookProgressOf,
  isGoalOutcomeStatus,
  mcpConnectFailures,
  parseTimestampMs,
  updateDescribedTools,
} from "./shared.js";
import { nextScopeEntryId, type TranscriptScope } from "./state.js";
import {
  advanceTurnServerTime,
  beginCompactionTiming,
  beginExplicitTurn,
  endCompactionTiming,
  endExplicitTurn,
  noteTurnActivity,
  noteTurnRequestEnd,
} from "./turn-timing.js";
import type { CompactionEntry, McpConnectEntry, ReconnectEntry } from "./types.js";

/** Reduces one `event_msg` record into `scope`. */
export function reduceEventMessage(
  scope: TranscriptScope,
  msg: EventMessage,
  opts: { history: boolean; visible: boolean; replay?: boolean },
  onMainAbort: () => void,
): void {
  const p = msg.payload;
  const atMs = parseTimestampMs(msg.timestamp);
  const nowMs = Date.now();

  switch (p.type) {
    case "task_begin":
      if (!scope.isNested) scope.speed.discardActive();
      scope.compactionSpans.clearActive();
      scope.openCompaction = null;
      beginExplicitTurn(scope, atMs, nowMs);
      closeOpenStreams(scope);
      return;

    case "compaction_begin": {
      if (!scope.isNested) scope.speed.discardActive();
      scope.compactionSpans.onCompactionBegin();
      scope.usage.beginCompaction();
      beginCompactionTiming(scope, atMs, nowMs);
      if (opts.visible) {
        const entry: CompactionEntry = {
          kind: "compaction",
          id: nextScopeEntryId(scope),
          mode: p.mode,
          reason: p.reason,
          running: true,
          context: p.context,
          turns: p.turns,
          ...(scope.originPrefix !== undefined ? { origin: scope.originPrefix } : {}),
          ...(atMs !== undefined ? { startedAtMs: atMs } : {}),
        };
        scope.entries.push(entry);
        scope.openCompaction = entry;
      }
      return;
    }

    case "compaction_end": {
      scope.compactionSpans.onCompactionEnd(p.mode, p.status);
      const tokenSummary = scope.usage.endCompaction(p.status);
      if (p.status === "fatal") scope.pendingReconnect = null;
      if (opts.visible) {
        const degraded = compactionDegradedInfo(p);
        let entry = scope.openCompaction;
        if (!entry) {
          entry = {
            kind: "compaction",
            id: nextScopeEntryId(scope),
            mode: p.mode,
            reason: p.reason,
            running: false,
            ...(scope.originPrefix !== undefined ? { origin: scope.originPrefix } : {}),
          };
          scope.entries.push(entry);
        }
        entry.running = false;
        entry.status = p.status;
        if (p.error_code !== undefined) entry.errorCode = p.error_code;
        if (p.error_message !== undefined) entry.errorMessage = p.error_message;
        if (degraded !== undefined) entry.degraded = degraded;
        if (p.handoff !== undefined) entry.handoff = p.handoff;
        if (degraded !== undefined || p.status !== "completed") delete entry.summaryText;
        if (tokenSummary !== undefined) {
          entry.tokensUsed = tokenSummary.compactionTokens;
          entry.totalTokensAfter = tokenSummary.totalTokens;
        }
        if (atMs !== undefined) {
          entry.completedAtMs = atMs;
          if (entry.startedAtMs !== undefined) {
            entry.durationMs = Math.max(0, atMs - entry.startedAtMs);
          }
        }
        scope.openCompaction = null;
      }
      endCompactionTiming(scope, atMs, nowMs, p.status);
      return;
    }

    case "token_usage":
      advanceTurnServerTime(scope.turn, atMs, nowMs);
      scope.usage.trackMainUsage(p);
      if (!scope.isNested && !scope.compactionSpans.isActive() && !scope.usage.isCompacting) {
        scope.speed.onTokenUsage(p);
      }
      return;

    case "tool_list_ready":
      advanceTurnServerTime(scope.turn, atMs, nowMs);
      updateDescribedTools(p.tools, scope.describedTools);
      return;

    case "request_begin":
      scope.compactionSpans.onRequestBegin();
      if (p.thinking_level !== undefined) {
        scope.sessionMeta = { ...scope.sessionMeta, thinkingLevel: p.thinking_level };
      }
      if (scope.compactionSpans.isActive()) {
        advanceTurnServerTime(scope.turn, atMs, nowMs);
        if (scope.openCompaction) delete scope.openCompaction.summaryText;
        return;
      }
      if (!scope.isNested) scope.speed.onRequestBegin(atMs);
      noteTurnActivity(scope, atMs, nowMs);
      if (scope.pendingReconnect && !scope.pendingReconnect.gaveUp) {
        scope.pendingReconnect.retrying = true;
        scope.pendingReconnect = null;
      }
      return;

    case "request_end": {
      if (scope.compactionSpans.isActive()) {
        advanceTurnServerTime(scope.turn, atMs, nowMs);
        return;
      }
      if (!scope.isNested) scope.speed.onRequestEnd(p.status, atMs);
      noteTurnRequestEnd(scope, atMs, nowMs, p.status);
      scope.usage.noteRequestEnd(msg.timestamp);
      if (!opts.visible) return;
      const classified = classifyRequestEnd(p);
      if (classified.kind === "fatal") {
        scope.pendingReconnect = null;
        scope.entries.push({
          kind: "llm_error",
          id: nextScopeEntryId(scope),
          ...(classified.errorCode !== undefined ? { errorCode: classified.errorCode } : {}),
          ...(classified.errorMessage !== undefined
            ? { errorMessage: classified.errorMessage }
            : {}),
          ...(classified.attempt !== undefined ? { attempt: classified.attempt } : {}),
          ...(scope.originPrefix !== undefined ? { origin: scope.originPrefix } : {}),
          ...(atMs !== undefined ? { atMs } : {}),
        });
      } else if (classified.kind === "exhausted") {
        scope.pendingReconnect = null;
        scope.entries.push({
          kind: "reconnect",
          id: nextScopeEntryId(scope),
          status: "retryable",
          attempt: classified.attempt,
          retrying: false,
          gaveUp: true,
          ...(classified.errorCode !== undefined ? { errorCode: classified.errorCode } : {}),
          ...(classified.errorMessage !== undefined
            ? { errorMessage: classified.errorMessage }
            : {}),
          ...(scope.originPrefix !== undefined ? { origin: scope.originPrefix } : {}),
          ...(atMs !== undefined ? { atMs } : {}),
        });
      } else if (classified.kind === "retryable") {
        const entry: ReconnectEntry = {
          kind: "reconnect",
          id: nextScopeEntryId(scope),
          status: classified.status,
          attempt: classified.attempt ?? 1,
          retrying: false,
          gaveUp: false,
          ...(classified.errorCode !== undefined ? { errorCode: classified.errorCode } : {}),
          ...(classified.errorMessage !== undefined
            ? { errorMessage: classified.errorMessage }
            : {}),
          ...(classified.retryInMs !== undefined ? { retryInMs: classified.retryInMs } : {}),
          ...(scope.originPrefix !== undefined ? { origin: scope.originPrefix } : {}),
          ...(atMs !== undefined ? { atMs } : {}),
        };
        scope.entries.push(entry);
        scope.pendingReconnect = entry;
      } else {
        scope.pendingReconnect = null;
      }
      return;
    }

    case "approval_decision":
      advanceTurnServerTime(scope.turn, atMs, nowMs);
      if (scope.compactionSpans.isActive()) return;
      if (!scope.isNested && !scope.usage.isCompacting) {
        scope.speed.onApprovalDecision(p.tool_call_id, atMs);
      }
      scope.pendingApprovals.delete(callKey(p.tool_call_id, scope.originPrefix));
      if (opts.visible) {
        applyApprovalDecision(
          scope,
          p.tool_call_id,
          p.decision,
          atMs,
          opts.history || opts.replay === true,
        );
      }
      return;

    case "task_end":
      if (!scope.isNested) scope.speed.discardActive();
      if (opts.history && !scope.isNested) {
        const summary = scope.usage.endTask(0);
        if (summary !== null) {
          scope.lastTaskUsage = summary;
          if (opts.visible) {
            scope.entries.push({
              kind: "task_stats",
              id: nextScopeEntryId(scope),
              usage: summary,
            });
          }
        }
      }
      endExplicitTurn(scope, atMs);
      closeOpenStreams(scope);
      scope.compactionSpans.clearActive();
      scope.openCompaction = null;
      return;

    case "abort":
      advanceTurnServerTime(scope.turn, atMs, nowMs);
      if (!scope.isNested) scope.speed.discardActive();
      if (!opts.visible) return;
      if (scope.pendingReconnect && !scope.pendingReconnect.retrying) {
        scope.pendingReconnect.gaveUp = true;
      }
      scope.pendingReconnect = null;
      closeOpenStreams(scope);
      if (!scope.isNested) onMainAbort();
      scope.entries.push({
        kind: "abort",
        id: nextScopeEntryId(scope),
        ...(p.error_code !== undefined ? { errorCode: p.error_code } : {}),
        ...(p.error_message !== undefined ? { errorMessage: p.error_message } : {}),
        ...(p.reason !== undefined ? { reason: p.reason } : {}),
        ...(scope.originPrefix !== undefined ? { origin: scope.originPrefix } : {}),
        ...(atMs !== undefined ? { atMs } : {}),
      });
      return;

    case "mcp_connect_begin": {
      noteTurnActivity(scope, atMs, nowMs);
      if (!opts.visible) return;
      const entry: McpConnectEntry = {
        kind: "mcp_connect",
        id: nextScopeEntryId(scope),
        servers: [...p.servers],
        running: true,
        ...(scope.originPrefix !== undefined ? { origin: scope.originPrefix } : {}),
        ...(atMs !== undefined ? { startedAtMs: atMs } : {}),
      };
      scope.entries.push(entry);
      scope.openMcpConnect = entry;
      return;
    }

    case "mcp_connect_end": {
      advanceTurnServerTime(scope.turn, atMs, nowMs);
      if (!opts.visible) return;
      let entry = scope.openMcpConnect;
      if (!entry) {
        entry = {
          kind: "mcp_connect",
          id: nextScopeEntryId(scope),
          servers: p.results.map((r) => r.server),
          running: false,
          ...(scope.originPrefix !== undefined ? { origin: scope.originPrefix } : {}),
        };
        scope.entries.push(entry);
      }
      entry.running = false;
      entry.status = p.status;
      entry.results = [...p.results];
      entry.failures = mcpConnectFailures(p);
      if (atMs !== undefined) {
        entry.completedAtMs = atMs;
        if (entry.startedAtMs !== undefined) {
          entry.durationMs = Math.max(0, atMs - entry.startedAtMs);
        }
      }
      scope.openMcpConnect = null;
      return;
    }

    case "hook":
      advanceTurnServerTime(scope.turn, atMs, nowMs);
      if (!opts.visible) return;
      if (p.name === "goal") {
        reduceGoalHook(scope, p, opts.history);
        return;
      }
      scope.entries.push({
        kind: "hook",
        id: nextScopeEntryId(scope),
        hook: p.hook,
        name: p.name,
        ...(p.decision !== undefined ? { decision: p.decision } : {}),
        ...(p.reason !== undefined ? { reason: p.reason } : {}),
        ...(p.output !== undefined ? { output: { ...p.output } } : {}),
        ...(scope.originPrefix !== undefined ? { origin: scope.originPrefix } : {}),
        ...(atMs !== undefined ? { atMs } : {}),
      });
      return;

    default:
      // task_begin / subagent / session_update handled at top level or ignored.
      return;
  }
}

/** Reduces a `GoalServerEvent` into `scope.goal` and deduplicated goal transcript entries. */
export function applyGoalServerEvent(scope: TranscriptScope, event: GoalServerEvent): void {
  if (event.type === "goal_started") {
    scope.goal = {
      status: "active",
      objective: event.objective,
      round: 0,
      used: 0,
      budget: event.budget,
    };
    scope.emittedGoalRounds.clear();
    scope.lastGoalFinishedKey = null;
    return;
  }

  if (event.type === "goal_round") {
    scope.goal = {
      status: "active",
      objective: scope.goal?.objective ?? "",
      round: event.round,
      used: event.used,
      budget: event.budget,
    };
    if (!scope.emittedGoalRounds.has(event.round)) {
      scope.emittedGoalRounds.add(event.round);
      scope.entries.push({
        kind: "goal_round",
        id: nextScopeEntryId(scope),
        round: event.round,
        used: event.used,
        budget: event.budget,
      });
    }
    return;
  }

  const budget = scope.goal?.budget;
  scope.goal = {
    status: event.outcome,
    objective: scope.goal?.objective ?? "",
    round: event.rounds,
    used: event.used,
    budget: budget ?? -1,
  };
  const finishKey = `${event.outcome}:${event.rounds}:${event.used}`;
  if (scope.lastGoalFinishedKey !== finishKey) {
    scope.lastGoalFinishedKey = finishKey;
    scope.entries.push({
      kind: "goal_finished",
      id: nextScopeEntryId(scope),
      outcome: event.outcome,
      rounds: event.rounds,
      used: event.used,
      ...(budget !== undefined && budget >= 0 ? { budget } : {}),
    });
  }
}

function reduceGoalHook(scope: TranscriptScope, hp: HookPayload, fromHistory: boolean): void {
  if (scope.isNested) return;
  const progress = goalHookProgressOf(hp);
  if (!progress) return;
  const budget = progress.budget ?? scope.goal?.budget ?? -1;
  if (progress.decision === "stop" && isGoalOutcomeStatus(progress.status)) {
    scope.goal = {
      status: progress.status,
      objective: scope.goal?.objective ?? "",
      round: progress.round,
      used: progress.tokensUsed,
      budget,
    };
    const finishKey = `${progress.status}:${progress.round}:${progress.tokensUsed}`;
    if (scope.lastGoalFinishedKey !== finishKey) {
      scope.lastGoalFinishedKey = finishKey;
      scope.entries.push({
        kind: "goal_finished",
        id: nextScopeEntryId(scope),
        outcome: progress.status,
        rounds: progress.round,
        used: progress.tokensUsed,
        ...(budget >= 0 ? { budget } : {}),
      });
    }
    return;
  }
  scope.goal = {
    status: "active",
    objective: scope.goal?.objective ?? "",
    round: Math.max(scope.goal?.round ?? 0, progress.round),
    used: progress.tokensUsed,
    budget,
  };
  if (fromHistory && progress.round > 0 && !scope.emittedGoalRounds.has(progress.round)) {
    scope.emittedGoalRounds.add(progress.round);
    scope.entries.push({
      kind: "goal_round",
      id: nextScopeEntryId(scope),
      round: progress.round,
      used: progress.tokensUsed,
      budget,
    });
  }
}
