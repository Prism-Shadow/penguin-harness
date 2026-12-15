/**
 * Why the embedded server did not start, in the terms the start window shows them (start-window.ts):
 * how it failed, the step it was on, the reason it gave and the last lines it printed.
 *
 * The reason is the server's own words — the last `Error:` lines it printed. A server that refuses
 * to start prints its reason as such a line — the data root's layout migration does (a Project
 * called `projects`, a folder that cannot be moved) — and exits before it announces its port, so
 * the start window would otherwise say only that it exited. Read the way the server reads a
 * machine's start log (machines/server-control.ts).
 */
import type { StartStep } from "@prismshadow/penguin-server/start-progress";

/** The reason lines of `output`, the server's stderr; null when it printed none. */
export function startFailureReason(output: string): string | null {
  const errors = output
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => /^(?:\w*Error|error)\b.*:/.test(line));
  return errors.length > 0 ? errors.slice(-2).join("\n") : null;
}

/**
 * How a start failed:
 * - `exited` — the process ended before it announced its port;
 * - `stalled` — it stayed alive but said nothing, not even its start heartbeat, for the stall
 *   limit (start-watch.ts);
 * - `unanswered` — it announced its port and then did not answer HTTP there.
 */
export type StartFailureKind = "exited" | "stalled" | "unanswered";

export interface StartFailureDetail {
  /** The start step the server last reported; null when it reported none. */
  step: StartStep | null;
  /** The server's own reason (startFailureReason); null when it gave none. */
  reason: string | null;
  /** The last lines of its output, stdout and stderr as they arrived, progress lines left out. */
  tail: string[];
  /** How long it had been silent, for `stalled`. */
  silentMs?: number;
}

/**
 * A start that failed. The message is a sentence for the log; the start window words the failure
 * from `kind` and `detail` in the user's language.
 */
export class ServerStartFailure extends Error {
  constructor(
    readonly kind: StartFailureKind,
    readonly detail: StartFailureDetail,
  ) {
    super(startFailureLogLine(kind, detail));
    this.name = "ServerStartFailure";
  }
}

function startFailureLogLine(kind: StartFailureKind, detail: StartFailureDetail): string {
  const at = detail.step !== null ? ` (last step: ${detail.step})` : "";
  switch (kind) {
    case "exited":
      return detail.reason !== null
        ? `The embedded server stopped while starting${at}: ${detail.reason.replace(/\n/g, " / ")}`
        : `The embedded server exited before announcing its port${at}.`;
    case "stalled":
      return `The embedded server made no progress for ${Math.round((detail.silentMs ?? 0) / 1000)} s${at}.`;
    case "unanswered":
      return `The embedded server announced its port but did not answer there${at}.`;
  }
}
