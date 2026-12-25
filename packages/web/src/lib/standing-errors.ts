/**
 * The errors that stand in a toast until somebody closes them (the kit's rule), and when they go
 * without that: once their cause is over. An error of a request goes when the same request is
 * answered well, a retry or the page's own next try; one that found no connection goes with the
 * first answer to any request, since the connection is back. An error no request made (a check of
 * the page's own) has no such moment: it stays until it is closed.
 */
import { toast } from "@prismshadow/penguin-kit";
import { ApiError, onRequestDone } from "../api/client";

/** The toast of an error is named by its words, so the same error is the same toast. */
export const errorToastId = (text: string): string => `app-error-${text}`;

/** What each standing error waits for: a request, or null for any answer at all. */
const standing = new Map<string, string | null>();
let stop: (() => void) | null = null;

function done(request: string): void {
  for (const [id, cause] of standing) {
    if (cause !== null && cause !== request) continue;
    standing.delete(id);
    toast.close(id);
  }
  if (standing.size > 0) return;
  stop?.();
  stop = null;
}

/** Has the toast that says `text` for `err` go once what caused it is over. Call it as it is shown. */
export function closeWhenOver(text: string, err: unknown): void {
  if (!(err instanceof ApiError) || err.request === undefined) return;
  const unreached = err.status === 0 && err.code === "network_error";
  standing.set(errorToastId(text), unreached ? null : err.request);
  stop ??= onRequestDone(done);
}
