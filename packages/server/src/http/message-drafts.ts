/**
 * A message leaves the draft it was written in as soon as it is accepted, whether or not the page
 * that sent it is still there: before the answer goes out, this takes its words out of the account's
 * draft (account-drafts.ts `sent`).
 *
 * It stands in front of every route a message goes through, so that none of them has to know: a
 * Task, steering, a goal, a message to a subagent, one to a company channel, and all of these for
 * a Session that another machine holds, whose requests this server passes on. The page saves the
 * draft first, and the message names that save in its query: `?draft=<key>&browser=&try=`.
 *
 * A message that is refused changes nothing, and neither does one whose draft can't be read here:
 * then the words stay, and never the other way round.
 */
import type { MiddlewareHandler } from "hono";
import type { AppEnv } from "@prismshadow/penguin-library-http/app-env";
import { CLOSING_GIVES_UP_HEADER } from "@prismshadow/penguin-library-http/given-up";
import type { DraftSend } from "@prismshadow/penguin-library-workspace/drafts";
import { parseDraftSend } from "@prismshadow/penguin-library-workspace/user-drafts";

export function messageDrafts(
  sent: (userId: string, send: DraftSend) => void,
  report: (err: unknown) => void,
): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    // Passed on by the server that keeps the account: the draft is there, and not here.
    const isPassedOn = c.req.header(CLOSING_GIVES_UP_HEADER) !== undefined;
    const send = c.req.method === "POST" && !isPassedOn ? parseDraftSend(c.req.query()) : null;
    await next();
    if (send === null || !c.res.ok) return;
    try {
      // The route's own gate has said who asks.
      sent(c.var.user.userId, send);
    } catch (err) {
      report(err);
    }
  };
}
