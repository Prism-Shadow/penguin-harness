/**
 * Compaction trigger hooks — functions or sandboxed subprocess scripts consulted at turn and
 * Task checkpoints (when built-in thresholds did not already fire) to decide whether to trigger
 * session compaction and with what optional `focus` (PRFC-0046).
 *
 * Contract:
 * - Never consulted when `hooks.enabled === false`, `sessionTurns === 0` (zero-turn loop guard),
 *   or inside a child subagent (`subagentDepth > 0 || session_meta.source === "subagent"`).
 * - Empty answer, `{}`, or `{ decision: "skip" }` writes NO Trace event.
 * - First `{ decision: "compact", focus?, reason?, output? }` writes one `hook` event
 *   (`hook: "compaction"`, `decision: "compact"`) and triggers compaction with `reason: "hook"`
 *   and normalized `focus` (`<= 4,000` UTF-16 code units; ignored in `discard` mode).
 * - Any error / timeout / invalid JSON / sandbox refusal records one failed `hook` event and
 *   leaves the Session running.
 */
import { hookEvent } from "@prismshadow/amsp/records";
import type { AmspRecord } from "@prismshadow/amsp/records";
import { MAX_COMPACTION_FOCUS_LENGTH } from "../engine/compaction/focus.js";
import { failedAnswer } from "./answer.js";

export type CompactionHookPhase = "turn_end" | "task_end";

/** Metrics passed to a compaction trigger hook at a turn or Task checkpoint. */
export interface CompactionHookInput {
  sessionId: string;
  /** Absolute path of the current Trace shard; absent for Trace-less Sessions. */
  tracePath?: string;
  /** Absolute path of the Session's scratchpad directory, when present. */
  scratchpadDir?: string;
  /** Checkpoint boundary: `"turn_end"` (after tool rounds) or `"task_end"` (natural Task end). */
  phase: CompactionHookPhase;
  /** Last reported main-session request token total (0 if none yet). */
  contextTokens: number;
  /** Effective hard compaction threshold in tokens (`-1` when disabled). */
  compactionThreshold: number;
  /** Effective context window in tokens. */
  contextWindow: number;
  /** Completed live ordinary turns on the open shard (`>= 1` during live triggers). */
  sessionTurns: number;
  /** True only when invoked from `penguin session compact --dry-run` under read-only confinement. */
  dryRun?: boolean;
  /** Abort signal for the active run. */
  signal?: AbortSignal;
}

/** A compaction hook's verdict. */
export interface CompactionHookResult {
  decision?: "compact" | "skip";
  focus?: string;
  reason?: string;
  output?: Record<string, string | number | boolean>;
}

/** A named compaction trigger hook. */
export interface CompactionHook {
  name: string;
  run(input: CompactionHookInput): Promise<CompactionHookResult | void>;
}

export interface CompactionHooksOutcome {
  /** `hook` events to stream & write to Trace (only winning `compact` or failed hooks). */
  events: AmspRecord[];
  /** True when a hook decided `"compact"`. */
  compact: boolean;
  /** Normalized `focus` (`<= 4,000` UTF-16 code units), when supplied by the winning hook. */
  focus?: string;
  /** Name of the hook that decided `"compact"`, if any. */
  winnerName?: string;
  /** Reason string from the winning hook, if any. */
  reason?: string;
}

/** Normalizes a hook-supplied focus string: trims and caps at `MAX_COMPACTION_FOCUS_LENGTH` UTF-16 code units. */
export function normalizeHookCompactFocus(raw: string | undefined): string | undefined {
  if (typeof raw !== "string") return undefined;
  const trimmed = raw.trim();
  if (trimmed === "") return undefined;
  if (trimmed.length <= MAX_COMPACTION_FOCUS_LENGTH) return trimmed;
  const cut = MAX_COMPACTION_FOCUS_LENGTH;
  const code = trimmed.charCodeAt(cut - 1);
  return trimmed.slice(0, code >= 0xd800 && code <= 0xdbff ? cut - 1 : cut);
}

/**
 * Runs compaction trigger hooks in registration order.
 * Stops at the first `{ decision: "compact" }` winner; records no event for `skip` / empty answers;
 * records one failed `hook` event for any hook that throws and keeps evaluating remaining hooks.
 */
export async function runCompactionHooks(
  hooks: readonly CompactionHook[],
  input: CompactionHookInput,
): Promise<CompactionHooksOutcome> {
  const events: AmspRecord[] = [];
  for (const hook of hooks) {
    let result: CompactionHookResult | void;
    try {
      result = await hook.run(input);
    } catch (err) {
      const failed = failedAnswer(err);
      events.push(
        hookEvent({
          hook: "compaction",
          name: hook.name,
          reason: failed.reason,
        }),
      );
      continue;
    }
    if (!result || result.decision !== "compact") {
      // Empty stdout, `{}`, or `{ decision: "skip" }` writes no Trace event.
      continue;
    }
    const focus = normalizeHookCompactFocus(result.focus);
    events.push(
      hookEvent({
        hook: "compaction",
        name: hook.name,
        decision: "compact",
        ...(result.reason !== undefined ? { reason: result.reason } : {}),
        ...(result.output !== undefined ? { output: result.output } : {}),
      }),
    );
    return {
      events,
      compact: true,
      ...(focus !== undefined ? { focus } : {}),
      winnerName: hook.name,
      ...(result.reason !== undefined ? { reason: result.reason } : {}),
    };
  }
  return { events, compact: false };
}
