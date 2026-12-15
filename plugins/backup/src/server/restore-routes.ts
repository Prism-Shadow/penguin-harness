/**
 * The restore's routes on Settings › Server › Backup & move (PRFC-0049), under
 * `/api/admin/backup/restore`, which the plugin's server module (./module.ts) mounts: an admin's
 * alone (403 `admin_required`), and every write takes a person's sign-in — the local API token
 * every Agent's shell holds is refused with 403 `human_required`, as the Storage cleanup is: an
 * Agent must not switch on what the person held off, nor remove a data root kept aside.
 *
 * - `GET /` — the last restore's report (`restore-report.json`), what the server still holds at
 *   boot (the host's start holds) and the data roots moved aside (aside-folders.ts).
 * - `POST /enable` `{schedules?, messaging?}` (both when the body names neither) — releases those
 *   holds, which starts what they held at once, without a restart.
 * - `POST /report/dismiss` — the page stops showing the report; the file stays, marked.
 * - `DELETE /aside/:name` — removes one data root a restore moved aside.
 *
 * Every route answers the GET's shape. A restore itself is never run from here: it replaces the
 * data root this server holds, so it runs while no server does (`penguin backup restore`, which
 * the desktop app runs for the page).
 */
import { Hono } from "hono";
import { HttpError, badRequest, requireHuman } from "@prismshadow/penguin-server/plugin";
import type { AppEnv, StartHoldPart, StartHolds } from "@prismshadow/penguin-server/plugin";
import { readRestoreReport, type RestoreReport } from "../restore/report.js";
import type { AdminRestoreResponse, RestoreHeldDto, RestoreReportDto } from "../types.js";
import {
  AsideFolderError,
  type AsideSizes,
  listAsideFolders,
  removeAsideFolder,
} from "./aside-folders.js";
import { updateRestoreReport } from "./report-updates.js";

export interface RestoreRouteDeps {
  root: string;
  /** What the server holds at boot, and releasing it (which starts what it held). */
  holds: Pick<StartHolds, "held" | "release">;
  sizes: AsideSizes;
  now: () => Date;
}

/** The report as the wire states it: an assignment that fails to compile if they drift. */
function reportDto(report: RestoreReport | null): RestoreReportDto | null {
  return report;
}

/** The held parts as the wire states them: the same assignment check. */
function heldDto(held: ReturnType<StartHolds["held"]>): RestoreHeldDto | null {
  return held;
}

/** The enable request's body: empty, or a JSON object. */
async function readEnableBody(c: {
  req: { text(): Promise<string> };
}): Promise<Record<string, unknown>> {
  const text = (await c.req.text()).trim();
  if (text === "") return {};
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    throw badRequest("Request body must be valid JSON.");
  }
  if (body === null || typeof body !== "object" || Array.isArray(body)) {
    throw badRequest("Request body must be a JSON object.");
  }
  return body as Record<string, unknown>;
}

/** The parts the enable body names; both when it names neither. */
function partsToEnable(body: Record<string, unknown>): StartHoldPart[] {
  const named = (key: StartHoldPart): boolean | undefined => {
    const value = body[key];
    if (value === undefined) return undefined;
    if (typeof value !== "boolean") throw badRequest(`${key} must be true or false.`);
    return value;
  };
  const schedules = named("schedules");
  const messaging = named("messaging");
  if (schedules === undefined && messaging === undefined) return ["schedules", "messaging"];
  return [
    ...(schedules === true ? (["schedules"] as const) : []),
    ...(messaging === true ? (["messaging"] as const) : []),
  ];
}

export function restoreRoutes(deps: RestoreRouteDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  app.use("*", async (c, next) => {
    if (!c.var.user.isAdmin) {
      throw new HttpError(403, "admin_required", "Only an admin can perform this operation.");
    }
    await next();
  });

  const answer = async (): Promise<AdminRestoreResponse> => ({
    report: reportDto(await readRestoreReport(deps.root)),
    held: heldDto(deps.holds.held()),
    aside: await listAsideFolders(deps.root, deps.sizes),
  });

  app.get("/", async (c) => c.json(await answer()));

  app.post("/enable", async (c) => {
    requireHuman(c);
    const parts = partsToEnable(await readEnableBody(c));
    if (parts.length > 0) await deps.holds.release(parts);
    return c.json(await answer());
  });

  app.post("/report/dismiss", async (c) => {
    requireHuman(c);
    const at = deps.now().toISOString();
    const written = await updateRestoreReport(deps.root, (report) => {
      report.dismissedAt ??= at;
    });
    if (written === null) {
      throw new HttpError(404, "restore_report_not_found", "This data root has no restore report.");
    }
    return c.json(await answer());
  });

  app.delete("/aside/:name", async (c) => {
    requireHuman(c);
    try {
      await removeAsideFolder(deps.root, c.req.param("name"), deps.sizes);
    } catch (err) {
      if (err instanceof AsideFolderError) {
        throw err.reason === "bad_name"
          ? new HttpError(400, "invalid_aside_name", err.message)
          : new HttpError(404, "aside_not_found", err.message);
      }
      throw err;
    }
    return c.json(await answer());
  });

  return app;
}
