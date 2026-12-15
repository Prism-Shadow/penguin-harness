/**
 * Settings › Server › Backup & move's routes (`/api/admin/backup`), an admin's alone (403
 * `admin_required` for anyone else). The backup plugin's server module (./module.ts) mounts them.
 *
 *   GET    /           the page's state: the backup under way or the last one, the proposed folder,
 *                      and whether the desktop app's first-run notice is offered (the install holds
 *                      no conversation, and no admin dismissed it)
 *   GET    /measure    what a backup would hold, measured now: sizes by part, counts, the
 *                      Workspaces outside the data root with their sizes, the secrets by kind
 *   POST   /           start a backup (one at a time: 409 `backup_running`)
 *   DELETE /current    cancel the backup under way
 *   POST   /reveal     show the last backup's file, or a data root a restore moved aside, in the
 *                      file manager (the desktop app's own window only)
 *   GET    /download   the last backup's file, for a browser on another computer
 *   POST   /first-run/dismiss   no admin is offered the first-run notice again
 *   …      /schedule   automatic backups (./schedule-routes.ts)
 *
 * A backup is the whole data root — every Project's conversations and files — so every write, and
 * the download, needs a person's sign-in: the local API token every Agent's shell holds is refused
 * (`human_required`). Otherwise a sandboxed Agent could have the server pack the data root into a
 * folder it can read, and read other Projects' data past its sandbox.
 */
import { createReadStream } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { Hono } from "hono";
import type { Context } from "hono";
import { HttpError, badRequest, readJson, requireHuman } from "@prismshadow/penguin-server/plugin";
import type { AppEnv, FileReveal } from "@prismshadow/penguin-server/plugin";
import type {
  BackupMeasureResponse,
  BackupRevealRequest,
  BackupStartRequest,
  BackupStatus,
} from "../types.js";
import { isAsideName } from "./aside-folders.js";
import { dismissFirstRun, firstRunDismissed, type FirstRunSettings } from "./first-run.js";
import { BackupBusyError, type BackupJobs } from "./jobs.js";
import type { BackupMeasurer } from "./measure.js";
import { scheduleRoutes } from "./schedule-routes.js";
import type { BackupScheduler } from "./scheduler.js";

/** What the route group reaches. */
export interface BackupRouteDeps {
  jobs: BackupJobs;
  measurer: BackupMeasurer;
  scheduler: BackupScheduler;
  /** The folder the dialog proposes. */
  folder: () => Promise<string>;
  /** The data root (a restore moves the one it replaces beside it). */
  root: () => string;
  /** Whether the data root holds no conversation yet. */
  fresh: () => Promise<boolean>;
  /** The server's settings, which keep the first-run notice's dismissal. */
  settings: FirstRunSettings;
  now: () => Date;
  fileReveal: FileReveal;
}

/** The longest passphrase accepted; scrypt reads it whole. */
const PASSPHRASE_MAX = 1024;
const WORKSPACES_MAX = 1000;

function parseStart(body: Record<string, unknown>): BackupStartRequest {
  const folder = body.folder;
  if (typeof folder !== "string" || folder.trim() === "" || !path.isAbsolute(folder.trim())) {
    throw new HttpError(400, "folder_not_absolute", "folder must be an absolute path.");
  }
  const passphrase = body.passphrase;
  if (passphrase !== undefined && passphrase !== null) {
    if (typeof passphrase !== "string" || passphrase === "" || passphrase.length > PASSPHRASE_MAX) {
      throw badRequest(`passphrase must be 1–${PASSPHRASE_MAX} characters, or left out.`);
    }
  }
  const includeWorkspaces = body.includeWorkspaces ?? [];
  if (
    !Array.isArray(includeWorkspaces) ||
    includeWorkspaces.length > WORKSPACES_MAX ||
    !includeWorkspaces.every((p) => typeof p === "string" && path.isAbsolute(p))
  ) {
    throw badRequest("includeWorkspaces must be a list of absolute paths.");
  }
  const includeLogs = body.includeLogs ?? false;
  if (typeof includeLogs !== "boolean") throw badRequest("includeLogs must be true or false.");
  return {
    folder: path.resolve(folder.trim()),
    ...(typeof passphrase === "string" ? { passphrase } : {}),
    includeWorkspaces: includeWorkspaces as string[],
    includeLogs,
  };
}

/** The folder a restore moved aside by its name, beside the data root; null for any other name. */
function asideFolder(root: string, name: string): string | null {
  return isAsideName(root, name) ? path.join(path.dirname(path.resolve(root)), name) : null;
}

export function backupRoutes(deps: BackupRouteDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  app.use("*", async (c, next) => {
    if (!c.var.user.isAdmin) {
      throw new HttpError(403, "admin_required", "Only an admin can back up the server.");
    }
    await next();
  });

  /**
   * Whether this window may show a file: the desktop app's own window, whoever started the server.
   * Only the reveal itself asks: the Web App sends a `/reveal` call over HTTP, where the session's
   * kind is known, and the page reads the kind from `/api/me` (the API socket cannot tell it).
   */
  const reveals = (c: Context<AppEnv>) => c.var.sessionVia === "desktop";

  const status = async (): Promise<BackupStatus> => ({
    job: deps.jobs.current(),
    folder: await deps.folder(),
    fresh: await deps.fresh(),
    firstRunDismissed: firstRunDismissed(deps.settings),
  });

  app.get("/", async (c) => c.json(await status()));

  app.get("/measure", async (c) => {
    const base = await status();
    const measured = await deps.measurer.measure(base.folder);
    return c.json({ ...base, ...measured } satisfies BackupMeasureResponse);
  });

  app.post("/", async (c) => {
    requireHuman(c);
    const req = parseStart(await readJson(c));
    try {
      return c.json({ job: deps.jobs.start(req) }, 202);
    } catch (err) {
      if (err instanceof BackupBusyError) {
        throw new HttpError(409, "backup_running", "A backup is already running.");
      }
      throw err;
    }
  });

  app.delete("/current", (c) => {
    requireHuman(c);
    if (!deps.jobs.cancel()) {
      throw new HttpError(404, "no_backup_running", "No backup is running.");
    }
    return c.json({ job: deps.jobs.current() });
  });

  app.post("/reveal", async (c) => {
    if (!reveals(c)) {
      throw new HttpError(
        403,
        "desktop_shell_only",
        "Showing a file is available from the desktop app's own window.",
      );
    }
    const body = (await readJson(c)) as Partial<BackupRevealRequest> & Record<string, unknown>;
    let target: string | null = null;
    if (body.target === "backup") {
      const job = deps.jobs.current();
      target = job?.state === "done" && job.file !== undefined ? job.file : null;
    } else if (body.target === "aside") {
      if (typeof body.name !== "string") throw badRequest("name must name a folder.");
      target = asideFolder(deps.root(), body.name);
      if (target === null) throw badRequest("name is not a folder a restore moved aside.");
    } else {
      throw badRequest('target must be "backup" or "aside".');
    }
    if (target === null || (await fs.stat(target).catch(() => null)) === null) {
      throw new HttpError(404, "not_found", "There is nothing there to show.");
    }
    try {
      await deps.fileReveal.reveal(target);
    } catch (err) {
      throw new HttpError(
        502,
        "reveal_failed",
        err instanceof Error ? err.message : "The file manager could not be opened.",
      );
    }
    return c.body(null, 204);
  });

  app.post("/first-run/dismiss", async (c) => {
    requireHuman(c);
    dismissFirstRun(deps.settings, deps.now());
    return c.json(await status());
  });

  app.get("/download", async (c) => {
    requireHuman(c);
    const job = deps.jobs.current();
    const file = job?.state === "done" ? job.file : undefined;
    const st = file === undefined ? null : await fs.stat(file).catch(() => null);
    if (file === undefined || st === null || !st.isFile()) {
      throw new HttpError(404, "not_found", "There is no finished backup to download.");
    }
    const stream = Readable.toWeb(createReadStream(file)) as ReadableStream<Uint8Array>;
    return c.body(stream, 200, {
      "Content-Type": "application/gzip",
      "Content-Length": String(st.size),
      "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(path.basename(file))}`,
      "Cache-Control": "no-store",
    });
  });

  app.route("/schedule", scheduleRoutes(deps.scheduler));

  return app;
}
