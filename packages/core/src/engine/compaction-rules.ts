/**
 * The rules a compaction is decided by: when one is due, whether one is possible, which calls of
 * its replies may run, and which of its records ride the stream. Pure. What the engine does with
 * the answers is `context-engine.ts`; what a compaction's replies come to is `compaction/`.
 * Docs: /docs/agent-loop § "Compaction".
 */
import { isCompleteModelMessage } from "@prismshadow/amsp/records";
import type { AmspRecord, CompactionReason, ToolCallPayload } from "@prismshadow/amsp/records";
import { DEFAULT_COMPACTION_MAX_CONSECUTIVE_FAILURES } from "../state/compaction-config.js";
import type { CompactionRuntimeState } from "./compaction/types.js";
import { messageOf } from "./payloads.js";
import type {
  CompactAvailability,
  CompactabilityState,
  CompactionSettings,
  CompactionToolGate,
} from "./types.js";

/**
 * The compaction-availability rule, stated once.
 *
 * Two callers answer the same question from different vantage points and must not drift apart:
 * a live `ContextEngine` reads its own counters, while a `Session` resumed after a process
 * restart has no engine yet (it is built by the first run's bootstrap) and answers from the
 * state its Trace replay recovered. Duplicating the rule is how "restart the client and it
 * claims there is nothing to compact" happens.
 */
export function compactAvailability(state: CompactabilityState): CompactAvailability {
  if (!state.configured) return "unsupported";
  if (state.sessionTurns > 0) return "ok";
  // Both remaining cases have zero turns and mean completely different things to the user.
  return state.fromCompaction ? "just_compacted" : "empty";
}

/** Whether automatic compaction is paused: too many compactions in a row could not open a next context. */
export function compactionPaused(
  settings: CompactionSettings,
  state: Pick<CompactionRuntimeState, "consecutiveFatalRotations">,
): boolean {
  const max = settings.maxConsecutiveFailures ?? DEFAULT_COMPACTION_MAX_CONSECUTIVE_FAILURES;
  return state.consecutiveFatalRotations >= max;
}

/**
 * Why a compaction is due by the settings' own thresholds, or null, in this order: the context's
 * usage (the latest turn's `request.total`) **reached** the threshold (>=); at the Task's end,
 * it reached the soft one (`postTurnRatio` of it); the turn count was reached —
 * `maxSessionTurns: 1` compacts as soon as turn 1 completes. A threshold of zero or less is off.
 * The usage thresholds are off too while the last compaction could not get below them
 * (`noReclaimArmed`): what stands above them then is what every context must open with.
 */
export function compactionTrigger(
  settings: CompactionSettings,
  usage: { contextTokens: number; turns: number; taskEnds: boolean; noReclaimArmed: boolean },
): { reason: CompactionReason; isPostTurnTrigger?: boolean } | null {
  const { maxContextLength, postTurnRatio } = settings;
  if (maxContextLength > 0 && !usage.noReclaimArmed) {
    if (usage.contextTokens >= maxContextLength) return { reason: "context" };
    if (usage.taskEnds && postTurnRatio !== undefined) {
      const soft = Math.max(1, Math.floor(postTurnRatio * maxContextLength));
      if (usage.contextTokens >= soft) return { reason: "context", isPostTurnTrigger: true };
    }
  }
  if (settings.maxSessionTurns > 0 && usage.turns >= settings.maxSessionTurns) {
    return { reason: "turns" };
  }
  return null;
}

/**
 * Why a compaction's call may not run (its `[tool error]` text), or null when it may: no round
 * is left (no gate), or the gate refuses — a gate that throws refuses with its message.
 */
export function gateRefusal(
  toolCall: AmspRecord<ToolCallPayload>,
  gate: CompactionToolGate | undefined,
): string | null {
  if (gate === undefined) return "the compaction request expects a summary, not tool calls";
  try {
    const verdict = gate(toolCall);
    return verdict.allow ? null : verdict.reason;
  } catch (err) {
    return messageOf(err);
  }
}

/** Which partial kinds of one compaction request carried content so far (see `ridesCompactionStream`). */
export interface SpanPartials {
  text: boolean;
  thinking: boolean;
}

/**
 * Whether a compaction request's record rides the output stream (issue #290; every record is
 * written, and its token_usage always rides — the caller's rule): the partial thinking, text
 * and tool-call fragments verbatim (all three phases, so the server's live tail opens and
 * closes its fragment and a join mid-compaction is seeded with the accumulated prefix) and the
 * complete tool calls, as a turn streams them; a complete thinking or text only when no partial
 * of its kind carried content, and never a blank one — so consumers see each character once.
 * Notes in `seen` which partial kinds carried content.
 */
export function ridesCompactionStream(record: AmspRecord, seen: SpanPartials): boolean {
  const p = record.payload as { type?: string; text?: string; thinking?: string };
  switch (p.type) {
    case "partial_tool_call":
      return true;
    case "partial_text":
      if (p.text) seen.text = true;
      return true;
    case "partial_thinking":
      if (p.thinking) seen.thinking = true;
      return true;
    case "text":
      return isCompleteModelMessage(record) && !seen.text && p.text !== "";
    case "thinking":
      return isCompleteModelMessage(record) && !seen.thinking && p.thinking !== "";
    case "tool_call":
      return isCompleteModelMessage(record);
    default:
      return false;
  }
}
