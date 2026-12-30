/**
 * What the board reads and does, under the conversation it belongs to, so a conversation on a
 * machine is answered by that machine:
 *
 *   GET  /api/sessions/:sessionId/workers                    how its workers stand
 *   GET  /api/sessions/:sessionId/workers?ids=a,b            the same for Sessions named by id
 *   POST /api/sessions/:sessionId/workers/:workerId/stop     ends what one does now
 *   POST /api/sessions/:sessionId/workers/:workerId/checked  the user has seen how one ended
 */
import { Hono } from "hono";
import type { Context } from "hono";
import { HttpError } from "@prismshadow/penguin-server/plugin";
import type { Access, AppEnv, SessionIndex } from "@prismshadow/penguin-server/plugin";
import type { WorkersResponse } from "../types.js";
import type { Workers } from "./workers.js";

/** As many as a reply may name. */
const IDS_MAX = 100;

export interface WorkerRouteDeps {
  workers: Workers;
  index: Pick<SessionIndex, "findById">;
  access: Pick<Access, "canAccess">;
}

export function workerRoutes({ workers, index, access }: WorkerRouteDeps): Hono<AppEnv> {
  const routes = new Hono<AppEnv>();

  const mayOpen = (c: Context<AppEnv>, id: string): boolean => {
    const row = index.findById(id);
    return row !== null && access.canAccess(c.var.user.userId, row.projectId);
  };
  const conversation = (c: Context<AppEnv>): string => {
    const id = c.req.param("sessionId") ?? "";
    if (!mayOpen(c, id)) {
      throw new HttpError(404, "session_not_found", "Session does not exist.");
    }
    return id;
  };
  const named = (c: Context<AppEnv>): string => c.req.param("workerId") ?? "";

  routes.get("/", async (c) => {
    const id = conversation(c);
    const ids = c.req.query("ids")?.split(",").slice(0, IDS_MAX);
    if (ids === undefined) {
      return c.json({ workers: await workers.list(id) } satisfies WorkersResponse);
    }
    // One the reader may not open reads as one that is not there.
    const views = await workers.views(ids.filter((each) => mayOpen(c, each)));
    const known = new Map(views.map((view) => [view.id, view]));
    return c.json({
      workers: ids.map((each) => known.get(each) ?? { id: each, state: "gone" }),
    } satisfies WorkersResponse);
  });
  routes.post("/:workerId/stop", async (c) => {
    await workers.stop(conversation(c), named(c));
    return c.body(null, 204);
  });
  routes.post("/:workerId/checked", async (c) => {
    await workers.check(conversation(c), named(c));
    return c.body(null, 204);
  });
  return routes;
}
