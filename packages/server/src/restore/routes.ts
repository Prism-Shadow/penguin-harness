/**
 * The restore's admin routes (PRFC-0049), under `/api/admin/restore`, for the Settings page
 * «Backup & move»: admin only (403 `admin_required`); every write takes a person's sign-in —
 * the local API token every Agent's shell holds is refused with 403 `human_required`, as the
 * Storage cleanup is: an Agent must not switch on what the person held off, nor remove a data
 * root kept aside.
 *
 * - `GET /` — the last restore's report (`restore-report.json`), what is still held off
 *   (waiting.ts) and the data roots moved aside (aside-folders.ts).
 * - `POST /enable` `{schedules?, messaging?}` (both when the body names neither) — clears those
 *   flags and starts what they held off, at once, without a restart.
 * - `POST /report/dismiss` — the page stops showing the report; the file stays, marked.
 * - `DELETE /aside/:name` — removes one data root a restore moved aside.
 *
 * Every route answers the GET's shape. A restore itself is never run from here: it replaces the
 * data root this server holds, so it runs from the desktop app or `penguin restore` (D10).
 */
import { Hono } from "hono";
import { Bind, Component, Use } from "@prismshadow/penguin-core/kernel";
import { readRestoreReport, type RestoreReport } from "@prismshadow/penguin-core";
import type { AppEnv } from "@prismshadow/penguin-library-auth/middleware";
import { requireHuman } from "@prismshadow/penguin-library-auth/middleware";
import { HttpError } from "@prismshadow/penguin-library-http/errors";
import { badRequest, optionalBoolean } from "@prismshadow/penguin-library-http/validate";
import type { Settings } from "@prismshadow/penguin-library-setting";
import type { Scheduling } from "@prismshadow/penguin-library-session";
import type { OrgScheduler } from "@prismshadow/penguin-library-organization/runtime/service";
import type { Messaging } from "@prismshadow/penguin-library-messaging/bridge";
import type { Errors } from "@prismshadow/penguin-library-observability";
import type { Clock, Paths } from "../hmr/capabilities.js";
import type { AdminRestoreResponse, RestoreReportDto } from "./api-types.js";
import {
  AsideFolderError,
  AsideSizes,
  listAsideFolders,
  removeAsideFolder,
} from "./aside-folders.js";
import { updateRestoreReport } from "./report-updates.js";
import { startMessaging, startSchedulers } from "./start-parts.js";
import { clearRestoreWaiting, readRestoreWaiting } from "./waiting.js";

export interface RestoreRouteDeps {
  root: string;
  settings: Pick<Settings, "get" | "set" | "delete">;
  /** Starts the schedule scheduler and company mode's scheduler. */
  startSchedules: () => void;
  /** Connects every enabled messaging binding. */
  startMessaging: () => Promise<void>;
  sizes: AsideSizes;
  now: () => Date;
}

/** core's report as the wire states it: an assignment that fails to compile if they drift. */
function reportDto(report: RestoreReport | null): RestoreReportDto | null {
  return report;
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
    waiting: readRestoreWaiting(deps.settings),
    aside: await listAsideFolders(deps.root, deps.sizes),
  });

  app.get("/", async (c) => c.json(await answer()));

  app.post("/enable", async (c) => {
    requireHuman(c);
    const body = await readEnableBody(c);
    const schedules = optionalBoolean(body, "schedules");
    const messaging = optionalBoolean(body, "messaging");
    const both = schedules === undefined && messaging === undefined;
    const { released } = clearRestoreWaiting(deps.settings, {
      schedules: both || schedules === true,
      messaging: both || messaging === true,
    });
    if (released.schedules) deps.startSchedules();
    if (released.messaging) await deps.startMessaging();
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

/** Sizes measured once per process: a re-assembled App keeps what the last one measured. */
const asideSizes = new AsideSizes();

@Component({
  contributes: {
    "HttpModule.routes": [
      {
        id: "admin-api.restore",
        prefix: "/api/admin/restore",
        auth: "user",
        order: 48,
      },
    ],
  },
})
export class RestoreRoutes {
  @Use() private readonly paths!: Paths;
  @Use() private readonly clock!: Clock;
  @Use() private readonly settings!: Settings;
  @Use() private readonly scheduler!: Scheduling;
  @Use() private readonly orgScheduler!: OrgScheduler;
  @Use() private readonly messaging!: Messaging;
  @Use() private readonly errors!: Errors;
  @Bind("admin-api.restore") routes!: Hono<AppEnv>;
  setup() {
    this.routes = restoreRoutes({
      root: this.paths.root,
      settings: this.settings,
      startSchedules: () => startSchedulers(this.scheduler, this.orgScheduler, this.errors),
      startMessaging: () => startMessaging(this.messaging, this.errors),
      sizes: asideSizes,
      now: () => this.clock.now(),
    });
  }
}
