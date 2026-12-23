/**
 * How a subagent's latest round ended, read from the child's own Trace: the facts its
 * completion report would have carried had it reached the parent. Used when the report was
 * held only in server memory and that memory is gone (a restart, a replaced runtime) — the
 * Trace is the record, so the report can be rebuilt from it.
 *
 * The round is the last main-layer Task (`task_begin` … `task_end`). An `abort` inside it, or
 * a `task_begin` that never closed (a process exit reads the same), means the round was
 * interrupted, by the user where that is certain (see lastRoundOutcome); a terminal
 * `request_end` with status `fatal` means it failed; anything else completed. Traces from
 * before the Task pair carry no `task_begin`: the whole file is read as the round.
 */
import type { AmspRecord } from "@prismshadow/penguin-core";

export interface SubagentRoundOutcome {
  /** The report status: a round the user stopped reports as `stopped`, any other interrupted one as `failed`, with the cause in `detail`. */
  status: "completed" | "failed" | "stopped";
  /** The round's first user text (what it was asked to do); empty when none is recorded. */
  prompt: string;
  /** The child's latest complete assistant text within the round; empty when it said nothing. */
  lastText: string;
  /** One-line terminal detail for the report; empty for a plain completion. */
  detail: string;
}

/** How a recovered report ends: input still queued for the child was never delivered, and the child can be continued. */
const CONTINUE_HINT =
  "input it had not yet taken up was not delivered. Its Session is kept: send it a prompt " +
  "with input_subagent to continue";

/** What a recovered report adds to an interruption whose cause the Trace does not name: a stop and a restart read alike there. */
const INTERRUPTED_HINT = `it was stopped, or the server restarted, before it finished; ${CONTINUE_HINT}`;

/** The abort codes of a user's interruption. A server shutdown was recorded as one too until it got a code of its own (2026-12-19). */
const USER_ABORTS: ReadonlySet<string> = new Set([
  "user_abort",
  "backoff_interrupted",
  "compaction_interrupted",
]);

/** What tells a user's stop of a round from a server shutdown recorded as one. */
export interface StopContext {
  /** The parent's own Task records (`task_begin`, `task_end`, `abort`) in file order. */
  parentTasks: readonly AmspRecord[];
  /** When this process began to write Traces (epoch ms). */
  startedAtMs: number;
}

/**
 * Whether an interruption recorded as the user's at `atMs` surely was: a process that names its
 * shutdown wrote it. That is this one, or the one that ended the parent's Task which was open at
 * the time with such a name. (With no Task open, the live report had been delivered.)
 */
function surelyTheUsers(atMs: number, { parentTasks, startedAtMs }: StopContext): boolean {
  if (atMs >= startedAtMs) return true;
  let beganAt = Number.NaN;
  for (const record of parentTasks) {
    const { type, error_code } = record.payload as { type?: string; error_code?: string };
    if (type === "task_begin") beganAt = Date.parse(record.timestamp);
    else if (type === "task_end") beganAt = Number.NaN;
    else if (error_code === "server_shutdown" && beganAt <= atMs) {
      if (atMs <= Date.parse(record.timestamp)) return true;
    }
  }
  return false;
}

/**
 * The outcome of the latest round in `records` (the child's main-layer records in file order).
 * Without a `context`, a user's stop reads as an interruption that may have been a restart.
 */
export function lastRoundOutcome(
  records: readonly AmspRecord[],
  context?: StopContext,
): SubagentRoundOutcome {
  const main = records.filter((r) => !r.origin?.length);
  let begin = -1;
  for (let i = main.length - 1; i >= 0; i--) {
    if (main[i]!.type === "event_msg" && payloadType(main[i]!) === "task_begin") {
      begin = i;
      break;
    }
  }
  const round = main.slice(begin + 1);
  let closed = false;
  let abortCode: string | null = null;
  let abortedAt = Number.NaN;
  let fatal: { code?: string; message?: string } | null = null;
  let prompt = "";
  let lastText = "";
  for (const record of round) {
    const p = record.payload as {
      type?: string;
      role?: string;
      text?: unknown;
      status?: string;
      error_code?: string;
      error_message?: string;
    };
    if (record.type === "event_msg") {
      if (p.type === "task_end") closed = true;
      else if (p.type === "abort") {
        abortCode = p.error_code ?? "aborted";
        abortedAt = Date.parse(record.timestamp);
      } else if (p.type === "request_end")
        fatal =
          p.status === "fatal"
            ? {
                ...(p.error_code !== undefined ? { code: p.error_code } : {}),
                ...(p.error_message !== undefined ? { message: p.error_message } : {}),
              }
            : null;
    } else if (record.type === "model_msg" && p.type === "text" && typeof p.text === "string") {
      if (p.role === "user" && prompt === "") prompt = p.text;
      else if (p.role === "assistant" && p.text) lastText = p.text;
    }
  }
  if (main.length === 0) {
    return {
      status: "failed",
      prompt,
      lastText,
      detail: `[subagent interrupted: no record of its run survives; ${INTERRUPTED_HINT}]`,
    };
  }
  if (abortCode === "server_shutdown") {
    return {
      status: "failed",
      prompt,
      lastText,
      detail: `[subagent interrupted: the server restarted before it finished; ${CONTINUE_HINT}]`,
    };
  }
  if (
    abortCode !== null &&
    USER_ABORTS.has(abortCode) &&
    context &&
    surelyTheUsers(abortedAt, context)
  ) {
    // What a live report of the stop says.
    return { status: "stopped", prompt, lastText, detail: "stopped by the user" };
  }
  if (abortCode !== null) {
    return {
      status: "failed",
      prompt,
      lastText,
      detail: `[subagent interrupted (${abortCode}): ${INTERRUPTED_HINT}]`,
    };
  }
  if (begin >= 0 && !closed) {
    return {
      status: "failed",
      prompt,
      lastText,
      detail: `[subagent interrupted: its run did not finish; ${INTERRUPTED_HINT}]`,
    };
  }
  if (fatal !== null) {
    const cause = fatal.code ?? "fatal";
    return {
      status: "failed",
      prompt,
      lastText,
      detail: `[subagent failed: ${cause}${fatal.message ? ` — ${fatal.message}` : ""}]`,
    };
  }
  return {
    status: "completed",
    prompt,
    lastText,
    detail: lastText ? "" : "[subagent finished without a text answer]",
  };
}

function payloadType(record: AmspRecord): string | undefined {
  return (record.payload as { type?: string }).type;
}
