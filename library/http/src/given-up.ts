/**
 * A call its caller gave up on: no answer came in time, and the page has told the person that it
 * was not sent. A write that has not begun by then must not begin (a message would be answered
 * while it still stands in the message box, and sent twice on the next press). A caller that only
 * went away — a closed tab, a dropped link — said no such thing, and its call goes on.
 *
 * Told by its name, not by `instanceof`: the socket and the routes may be two bundles.
 */
import type { Context } from "hono";
import { HttpError } from "./errors.js";

/** What the socket aborts such a call's Request with (server/src/socket/serve.ts). */
export class CallGivenUp extends Error {
  override readonly name = "CallGivenUp";
}

/** Refuses the call when its caller has given it up; nobody reads the answer. */
export function assertStillWanted(c: Context): void {
  const { reason } = c.req.raw.signal as { reason?: { name?: unknown } };
  if (reason?.name === "CallGivenUp")
    throw new HttpError(409, "given_up", "The caller gave this request up.");
}
