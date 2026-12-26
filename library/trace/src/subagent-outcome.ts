/**
 * How a subagent's latest round ended, read from the child's own Trace: the facts its
 * completion report would have carried had it reached the parent. Used when the report was
 * held only in server memory and that memory is gone (a restart, a replaced runtime) — the
 * Trace is the record, so the report can be rebuilt from it.
 *
 * The round is the last main-layer Task (`task_begin` … `task_end`). An `abort` inside it, or
 * a `task_begin` that never closed (a process exit reads the same), means the round was
 * interrupted; a terminal `request_end` with status `fatal` means it failed; anything else
 * completed. Traces from before the Task pair carry no `task_begin`: the whole file is read
 * as the round.
 */
import type { AmspRecord } from "@prismshadow/penguin-core";

export interface SubagentRoundOutcome {
  /** The report status: an interrupted round reports as `failed`, with the cause in `detail`. */
  status: "completed" | "failed";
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

/** The outcome of the latest round in `records` (the child's main-layer records in file order). */
export function lastRoundOutcome(records: readonly AmspRecord[]): SubagentRoundOutcome {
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
      else if (p.type === "abort") abortCode = p.error_code ?? "aborted";
      else if (p.type === "request_end")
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
