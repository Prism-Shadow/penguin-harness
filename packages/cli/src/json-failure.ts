/**
 * What `penguin run --json` and `penguin session input --json` print when the command itself
 * fails: one object, so a script that reads stdout learns there what went wrong, as it does for a
 * run that failed. The words for a person still go to stderr, and the exit code is 1. An option or
 * a value refused before the command starts prints to stderr only.
 *
 * `status` is `failed`, or `unknown` when the connection was lost after the message was sent: the
 * run may be going on, and `penguin session input <id>` tells once PenguinHarness answers again.
 */
import { ApiError } from "@prismshadow/penguin-server/cli";

/** The server stopped answering, and connecting again did not help. */
export class ConnectionLostError extends Error {}

/** What a command knows so far; it fills this in as it goes. */
export interface JsonProgress {
  sessionId?: string;
  /** The message is on its way, so a lost connection says nothing about its run. */
  sent?: boolean;
  /** The reply so far. */
  texts?: readonly string[];
}

/** The running command's, when it prints JSON. One command runs at a time (see `cli`). */
let progress: JsonProgress | null = null;

/** Called by a command under `--json`: from here on, an error it throws is printed as an object. */
export function printsJson(): JsonProgress {
  progress = {};
  return progress;
}

/** Forgets the command before: called as an invocation starts. */
export function resetJsonFailure(): void {
  progress = null;
}

/** `fetch` rejects with a TypeError when nothing answers at the address. */
const isLost = (err: unknown): boolean =>
  err instanceof ConnectionLostError ||
  (err instanceof TypeError && err.message === "fetch failed");

/** The line for stdout, or null when the command prints no JSON. */
export function jsonFailure(err: unknown): string | null {
  if (progress === null) return null;
  const { sessionId, sent, texts } = progress;
  const lost = isLost(err);
  return `${JSON.stringify({
    ...(sessionId !== undefined ? { sessionId } : {}),
    status: lost && sent === true ? "unknown" : "failed",
    text: texts?.join("\n") ?? "",
    error: {
      code: err instanceof ApiError ? err.code : lost ? "connection_lost" : "command_failed",
      message: err instanceof Error ? err.message : String(err),
    },
  })}\n`;
}
