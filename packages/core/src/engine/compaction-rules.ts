/**
 * The rules a compaction is decided by: when one is due, whether one is possible, whether a
 * reply is the summary, which of its calls may run, and which of its records ride the stream.
 * Pure. What the engine does with the answers is `context-engine.ts`.
 * Docs: /docs/agent-loop § "Compaction".
 */
import { extractSummary, summaryInTags } from "@prismshadow/amsp/markers";
import { isCompleteModelMessage } from "@prismshadow/amsp/records";
import type { AmspRecord, CompactionReason, ToolCallPayload } from "@prismshadow/amsp/records";
import { isText, messageOf, textOf } from "./payloads.js";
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

/**
 * Why a compaction is due, or null: the context's usage (the latest `token_usage`'s
 * `request.total`) or its turn count **reached** a threshold (>=) — `maxSessionTurns: 1`
 * compacts as soon as turn 1 completes. A threshold of zero or less is off.
 */
export function compactionTrigger(
  settings: CompactionSettings,
  usage: { contextTokens: number; turns: number },
): CompactionReason | null {
  if (settings.maxContextLength > 0 && usage.contextTokens >= settings.maxContextLength) {
    return "context";
  }
  if (settings.maxSessionTurns > 0 && usage.turns >= settings.maxSessionTurns) return "turns";
  return null;
}

/** The text of a reply: its complete text segments, joined. */
export function replyText(segments: readonly AmspRecord[]): string {
  return segments.filter(isText).map(textOf).join("");
}

/**
 * The summary a committed compaction reply holds, or null. Text only: whatever extracts
 * non-empty — the lenient rule, which takes a tagless reply. Beside tool calls only a closed,
 * non-empty `[summary]` block is one; the text is then a preamble.
 */
export function compactionSummary(text: string, calledTools: boolean): string | null {
  if (calledTools) {
    const tagged = summaryInTags(text);
    if (!tagged?.closed || tagged.text === "") return null;
  }
  return extractSummary(text) || null;
}

/** The reminder line sent behind a reply that is not the summary, its placeholders filled; "" when the settings give none. */
export function reminderLine(template: string | undefined, used: number, max: number): string {
  if (!template?.trim()) return "";
  return template
    .replaceAll("{{ROUNDS_USED}}", String(used))
    .replaceAll("{{ROUNDS_LEFT}}", String(max - used));
}

/**
 * Why a compaction's call may not run (its `[tool error]` text), or null when it may: no round
 * is left (no gate), or the gate refuses — a gate that throws refuses with its message.
 */
export function gateRefusal(
  toolCall: AmspRecord<ToolCallPayload>,
  gate: CompactionToolGate | undefined,
): string | null {
  if (toolCall.payload.name === "codemode") {
    return "compaction_in_progress: CodeMode is unavailable while compacting.";
  }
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
