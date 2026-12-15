/**
 * Per-turn timing tracker for `Transcript`.
 *
 * Tracks two distinct server-backed timing facts in O(1) state:
 * - Active turn anchor (`anchorLocalMs`): local-clock epoch ms anchored to server-measured
 *   elapsed (`lastServerMs - startServerMs`), so client/server clock skew cancels out and
 *   mid-run reattach immediately resumes at the span proven by the turn's server records.
 * - Settled turn duration (`AssistantTextEntry.turnDurationMs`): pure server-timestamp span
 *   (`lastRequestEndServerMs ?? endAtMs ?? lastServerMs` minus `startServerMs`) stamped once
 *   onto the turn's completed final assistant answer — never session cumulative, never faked
 *   when timestamps are absent, and never duplicated across `task_end`, `endTask`, or replay.
 */
import type { StopReason } from "@prismshadow/penguin-core";

import type { TranscriptScope } from "./state.js";
import type { AssistantTextEntry } from "./types.js";

/** Mutable per-turn timing state owned by one `TranscriptScope`. */
export interface TurnTimingState {
  open: boolean;
  /** True when opened by an explicit `task_begin` record; false for implicit legacy turns. */
  explicit: boolean;
  /** True when opened solely by a manual compaction outside a Task boundary. */
  compactionOnly: boolean;
  /** True while a compaction span is open inside the active turn. */
  compactionOpen: boolean;
  /** True when the latest main non-compaction `request_end` did not complete successfully. */
  lastRequestIncomplete: boolean;
  /** Index in `scope.entries` where the open turn started (or after an incomplete request). */
  startEntryIndex: number;
  /** Earliest server timestamp (epoch ms) observed in the open turn. */
  startServerMs: number | null;
  /** Latest server timestamp (epoch ms) observed in the open turn (non-decreasing). */
  lastServerMs: number | null;
  /** Latest main non-compaction `request_end` server timestamp (epoch ms) in the open turn. */
  lastRequestEndServerMs: number | null;
  /** Local-clock anchor (epoch ms) for live `Date.now() - anchorLocalMs` elapsed display. */
  anchorLocalMs: number | null;
}

/** Creates an idle `TurnTimingState`. */
export function createTurnTimingState(): TurnTimingState {
  return {
    open: false,
    explicit: false,
    compactionOnly: false,
    compactionOpen: false,
    lastRequestIncomplete: false,
    startEntryIndex: 0,
    startServerMs: null,
    lastServerMs: null,
    lastRequestEndServerMs: null,
    anchorLocalMs: null,
  };
}

/** Resets `turn` back to idle without stamping any entry. */
export function resetTurnTimingState(turn: TurnTimingState): void {
  turn.open = false;
  turn.explicit = false;
  turn.compactionOnly = false;
  turn.compactionOpen = false;
  turn.lastRequestIncomplete = false;
  turn.startEntryIndex = 0;
  turn.startServerMs = null;
  turn.lastServerMs = null;
  turn.lastRequestEndServerMs = null;
  turn.anchorLocalMs = null;
}

function openTurn(
  scope: TranscriptScope,
  opts: {
    readonly explicit: boolean;
    readonly compactionOnly: boolean;
    readonly atMs: number | undefined;
    readonly nowMs: number;
  },
): void {
  const { turn } = scope;
  turn.open = true;
  turn.explicit = opts.explicit;
  turn.compactionOnly = opts.compactionOnly;
  turn.compactionOpen = false;
  turn.lastRequestIncomplete = false;
  turn.startEntryIndex = scope.entries.length;
  turn.startServerMs = opts.atMs ?? null;
  turn.lastServerMs = opts.atMs ?? null;
  turn.lastRequestEndServerMs = null;
  turn.anchorLocalMs = opts.atMs !== undefined ? opts.nowMs : null;
}

/** Advances the open turn's server-time span and back-dates its local anchor when server span leads. */
export function advanceTurnServerTime(
  turn: TurnTimingState,
  atMs: number | undefined,
  nowMs: number,
): void {
  if (!turn.open || atMs === undefined) return;
  if (turn.startServerMs === null) {
    turn.startServerMs = atMs;
    turn.lastServerMs = atMs;
    turn.anchorLocalMs = nowMs;
    return;
  }
  if (turn.lastServerMs === null || atMs > turn.lastServerMs) {
    turn.lastServerMs = atMs;
  }
  const tracedSpan = Math.max(0, turn.lastServerMs - turn.startServerMs);
  const candidateAnchor = nowMs - tracedSpan;
  if (turn.anchorLocalMs === null || candidateAnchor < turn.anchorLocalMs) {
    turn.anchorLocalMs = candidateAnchor;
  }
}

/** Starts an explicit `task_begin`-bounded turn (discarding any unclosed prior explicit turn). */
export function beginExplicitTurn(
  scope: TranscriptScope,
  atMs: number | undefined,
  nowMs: number,
): void {
  if (scope.isNested) return;
  if (scope.turn.open) {
    finishIdleTurnTiming(scope);
  }
  openTurn(scope, { explicit: true, compactionOnly: false, atMs, nowMs });
}

/** Closes a `task_end`-bounded turn and stamps its settled duration on the final answer. */
export function endExplicitTurn(scope: TranscriptScope, atMs: number | undefined): void {
  if (scope.isNested) return;
  settleOpenTurn(scope, atMs);
}

/** Tracks `compaction_begin`: continues an open turn or opens a manual-compaction timer. */
export function beginCompactionTiming(
  scope: TranscriptScope,
  atMs: number | undefined,
  nowMs: number,
): void {
  if (scope.isNested) return;
  if (scope.turn.open) {
    scope.turn.compactionOpen = true;
    advanceTurnServerTime(scope.turn, atMs, nowMs);
    return;
  }
  openTurn(scope, { explicit: false, compactionOnly: true, atMs, nowMs });
  scope.turn.compactionOpen = true;
}

/**
 * Tracks `compaction_end`: clears a manual compaction timer, or closes an in-turn compaction
 * and invalidates any preceding answer when the compaction did not complete successfully.
 */
export function endCompactionTiming(
  scope: TranscriptScope,
  atMs: number | undefined,
  nowMs: number,
  status: StopReason,
): void {
  if (scope.isNested) return;
  if (!scope.turn.open) return;
  if (scope.turn.compactionOnly) {
    resetTurnTimingState(scope.turn);
    return;
  }
  scope.turn.compactionOpen = false;
  advanceTurnServerTime(scope.turn, atMs, nowMs);
  if (status !== "completed") {
    scope.turn.startEntryIndex = scope.entries.length;
    scope.turn.lastRequestEndServerMs = null;
  }
}

/** Records a main non-compaction `request_end` outcome and timestamp for the open turn. */
export function noteTurnRequestEnd(
  scope: TranscriptScope,
  atMs: number | undefined,
  nowMs: number,
  status: StopReason,
): void {
  if (scope.isNested) return;
  advanceTurnServerTime(scope.turn, atMs, nowMs);
  if (!scope.turn.open || scope.turn.compactionOnly) return;
  if (status !== "completed") {
    scope.turn.lastRequestIncomplete = true;
    scope.turn.startEntryIndex = scope.entries.length;
    return;
  }
  scope.turn.lastRequestIncomplete = false;
  if (
    atMs !== undefined &&
    (scope.turn.lastRequestEndServerMs === null || atMs >= scope.turn.lastRequestEndServerMs)
  ) {
    scope.turn.lastRequestEndServerMs = atMs;
  }
}

/** Records a real user prompt/image turn input (handles legacy traces without `task_begin`). */
export function noteUserTurnInput(
  scope: TranscriptScope,
  atMs: number | undefined,
  nowMs: number,
  isHarness: boolean,
): void {
  if (scope.isNested) return;
  if (scope.turn.open && scope.turn.explicit) {
    advanceTurnServerTime(scope.turn, atMs, nowMs);
    return;
  }
  if (isHarness) {
    if (scope.turn.open && !scope.turn.compactionOnly) {
      advanceTurnServerTime(scope.turn, atMs, nowMs);
    } else {
      openTurn(scope, { explicit: false, compactionOnly: false, atMs, nowMs });
    }
    return;
  }
  if (scope.turn.open && !scope.turn.compactionOnly) {
    settleOpenTurn(scope, undefined);
  }
  openTurn(scope, { explicit: false, compactionOnly: false, atMs, nowMs });
}

/** Advances an open turn or lazily opens an implicit turn when mid-run records arrive first. */
export function noteTurnActivity(
  scope: TranscriptScope,
  atMs: number | undefined,
  nowMs: number,
): void {
  if (scope.isNested) return;
  if (scope.turn.open) {
    advanceTurnServerTime(scope.turn, atMs, nowMs);
    return;
  }
  openTurn(scope, { explicit: false, compactionOnly: false, atMs, nowMs });
}

/**
 * Settles the open turn once, computing its server-fact duration and stamping `turnDurationMs`
 * onto the turn's completed final `AssistantTextEntry` (if any). Idempotent when already closed.
 */
export function settleOpenTurn(scope: TranscriptScope, endAtMs: number | undefined): void {
  if (scope.isNested || !scope.turn.open) return;

  const {
    compactionOnly,
    compactionOpen,
    lastRequestIncomplete,
    startEntryIndex,
    startServerMs,
    lastServerMs,
    lastRequestEndServerMs,
  } = scope.turn;
  resetTurnTimingState(scope.turn);

  if (
    compactionOnly ||
    compactionOpen ||
    lastRequestIncomplete ||
    startServerMs === null ||
    scope.openText !== null ||
    scope.openThinking !== null ||
    scope.pendingText !== null
  ) {
    return;
  }

  const finalAssistant = findCompletedFinalAssistant(scope, startEntryIndex);
  if (finalAssistant === null) return;

  const assistantAtMs =
    finalAssistant.atMs !== undefined && finalAssistant.atMs >= startServerMs
      ? finalAssistant.atMs
      : null;
  const resolvedEndMs =
    lastRequestEndServerMs !== null
      ? Math.max(lastRequestEndServerMs, assistantAtMs ?? lastRequestEndServerMs)
      : ((endAtMs !== undefined && endAtMs >= startServerMs ? endAtMs : null) ??
        assistantAtMs ??
        lastServerMs);
  if (resolvedEndMs === null || resolvedEndMs < startServerMs) return;

  finalAssistant.turnDurationMs = resolvedEndMs - startServerMs;
}

/**
 * Finalizes an open turn when the session reaches idle without an explicit `task_end`
 * (live `task_state: idle`, `endTask`, or idle `loadHistory` replay).
 */
export function finishIdleTurnTiming(
  scope: TranscriptScope,
  opts: { readonly hadIncompleteStream?: boolean } = {},
): void {
  if (scope.isNested || !scope.turn.open) return;
  const incompleteStream =
    opts.hadIncompleteStream === true ||
    scope.openText !== null ||
    scope.openThinking !== null ||
    scope.pendingText !== null;
  if (
    incompleteStream ||
    scope.turn.explicit ||
    scope.turn.compactionOnly ||
    scope.turn.compactionOpen
  ) {
    // Unclosed explicit `task_begin`, cut-off stream, or unfinished compaction did not complete.
    resetTurnTimingState(scope.turn);
  } else {
    settleOpenTurn(scope, undefined);
  }
}

/** Finalizes turn timing at the end of `Transcript.loadHistory`. */
export function finishHistoryTurnTiming(scope: TranscriptScope, activeRun: boolean): void {
  if (activeRun) return;
  finishIdleTurnTiming(scope);
}

function findCompletedFinalAssistant(
  scope: TranscriptScope,
  startEntryIndex: number,
): AssistantTextEntry | null {
  const floor = Math.max(0, Math.min(startEntryIndex, scope.entries.length));
  for (let i = scope.entries.length - 1; i >= floor; i -= 1) {
    const entry = scope.entries[i]!;
    if (entry.kind === "assistant_text") {
      if (!entry.streaming && entry.displayText.trim().length > 0) {
        return entry;
      }
      return null;
    }
    if (
      entry.kind === "tool_call" ||
      entry.kind === "subagent" ||
      entry.kind === "abort" ||
      entry.kind === "llm_error" ||
      (entry.kind === "reconnect" && entry.gaveUp) ||
      (entry.kind === "compaction" && (entry.running || entry.status !== "completed"))
    ) {
      return null;
    }
  }
  return null;
}
