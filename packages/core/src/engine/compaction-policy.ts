/**
 * Compaction policy: the settings a context compacts under, and the two rules read off them —
 * whether a threshold has been reached, and whether a compaction is possible at all. Pure: the
 * engine supplies the counters, a Session without an engine the ones its Trace replay recovered.
 */
import type {
  AmspRecord,
  CompactionMode,
  CompactionReason,
  ToolCallPayload,
} from "@prismshadow/amsp/records";

/** Resolved context compaction settings (defaults filled in by the composition layer). */
export interface CompactionSettings {
  /** Context token threshold (uses the most recent token_usage's request.total); <=0 disables it. */
  maxContextLength: number;
  /** Session cumulative turn threshold (counted per LLM Request, across Tasks); <=0 means no limit. */
  maxSessionTurns: number;
  mode: CompactionMode;
  /** Prompt used for summarize compaction. */
  prompt: string;
  /** Replies short of the summary a summarize compaction answers; absent or <= 0: none. */
  maxRounds?: number;
  /**
   * The line sent behind a non-summary reply's tool outputs; `{{ROUNDS_USED}}` and
   * `{{ROUNDS_LEFT}}` are filled when it is sent. Blank: no line.
   */
  reminder?: string;
  /** The hand-off note's template (see ContextEngineDeps.buildHandoff). Blank: the quoted data alone. */
  handoffNote?: string;
}

/** What the gate answers for one call (see ContextEngineDeps.compactionToolGate). */
export type CompactionToolVerdict = { allow: true } | { allow: false; reason: string };

/** Decides which tool calls a compaction tool round may run (see ContextEngineDeps.compactionToolGate). */
export type CompactionToolGate = (toolCall: AmspRecord<ToolCallPayload>) => CompactionToolVerdict;

/**
 * The threshold the context has reached, or null: context usage (the most recent token_usage's
 * request.total) or the Session's cumulative turn count **reaching** its limit (>=) — a turn
 * limit of 1 compacts as soon as turn 1 completes. With both configured, usage is asked first.
 * A non-positive limit is switched off.
 */
export function compactionTrigger(
  settings: CompactionSettings,
  usage: { contextTokens: number; sessionTurns: number },
): CompactionReason | null {
  if (settings.maxContextLength > 0 && usage.contextTokens >= settings.maxContextLength) {
    return "context";
  }
  if (settings.maxSessionTurns > 0 && usage.sessionTurns >= settings.maxSessionTurns) {
    return "turns";
  }
  return null;
}

/** Whether compaction is possible; when not `ok`, `compact()` is a no-op and yields no messages (see ContextEngine.compactability). */
export type CompactAvailability = "ok" | "unsupported" | "empty" | "just_compacted";

/** The context facts the availability rule reads (see `compactAvailability`). */
export interface CompactabilityState {
  /** Whether the compaction capability is configured at all (settings + the new-context LLM factory). */
  configured: boolean;
  /** Completed turns in the **current** context (reset by compaction, restored from Trace on resume). */
  sessionTurns: number;
  /** Whether the current context was opened by a completed compaction rather than by the user. */
  fromCompaction: boolean;
}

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
