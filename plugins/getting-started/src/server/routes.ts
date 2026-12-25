/**
 * The guide's routes, for the signed-in account only (`/api/getting-started`):
 *
 *   GET   /   how the guide is shown and its steps. `projectId=` is the Project on screen, which
 *             the buttons' targets are chosen in; `steps=1` lists the steps of a guide put away too
 *   PATCH /   show, fold or close it, or skip a step. No request marks a step done.
 */
import { Hono } from "hono";
import type { Context } from "hono";
import { badRequest, readJson } from "@prismshadow/penguin-server/plugin";
import type { AppEnv } from "@prismshadow/penguin-server/plugin";
import type { GuidePatch, GuideStepId, GuideView } from "../types.js";
import type { GuideCaller, GuideService } from "./guide.js";
import { STEP_IDS, VIEWS } from "./state.js";

function callerOf(c: Context<AppEnv>): GuideCaller {
  return { userId: c.var.user.userId, isAdmin: c.var.user.isAdmin };
}

function parsePatch(body: unknown): GuidePatch {
  const { view, skip } = (body ?? {}) as Record<string, unknown>;
  if (VIEWS.includes(view as GuideView)) return { view: view as GuideView };
  if (STEP_IDS.includes(skip as GuideStepId)) return { skip: skip as GuideStepId };
  throw badRequest("Send a known view, or a step to skip.");
}

export function guideRoutes(guide: GuideService): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  const projectOf = (c: Context<AppEnv>) => c.req.query("projectId") || null;
  app.get("/", async (c) =>
    c.json(await guide.read(callerOf(c), projectOf(c), { steps: c.req.query("steps") === "1" })),
  );
  app.patch("/", async (c) =>
    c.json(await guide.patch(callerOf(c), projectOf(c), parsePatch(await readJson(c)))),
  );
  return app;
}
