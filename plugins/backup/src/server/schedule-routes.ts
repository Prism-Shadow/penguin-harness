/**
 * Automatic backups' routes, under the backup routes' admin gate (`/api/admin/backup/schedule`):
 *
 *   GET    /                    the settings (never the key), the last run and success, the
 *                               failures in a row, the next run, whether one runs now, and whether
 *                               the page suggests turning them on
 *   PUT    /                    save the settings (`BackupScheduleRequest`)
 *   POST   /suggestion/dismiss  stop suggesting them
 *
 * The writes need a person's sign-in (`human_required` for the local API token an Agent's shell
 * holds): automatic backups write the whole data root into a folder they name.
 */
import path from "node:path";
import { Hono } from "hono";
import { HttpError, badRequest, readJson, requireHuman } from "@prismshadow/penguin-server/plugin";
import type { AppEnv } from "@prismshadow/penguin-server/plugin";
import type { BackupScheduleRequest } from "../types.js";
import { TIME_OF_DAY } from "./schedule-slots.js";
import { KEEP_MAX, KEEP_MIN, isKeep } from "./schedule-store.js";
import { ScheduleError, type BackupScheduler } from "./scheduler.js";

/** The longest passphrase accepted; scrypt reads it whole. */
const PASSPHRASE_MAX = 1024;

/** The request's shape; whether the folder is there is the scheduler's to say. */
export function parseScheduleRequest(body: Record<string, unknown>): BackupScheduleRequest {
  const { enabled, folder, every, at, keep, secrets, passphrase } = body;
  if (typeof enabled !== "boolean") throw badRequest("enabled must be true or false.");
  if (typeof folder !== "string" || folder.trim() === "" || !path.isAbsolute(folder.trim())) {
    throw new HttpError(400, "folder_not_absolute", "folder must be an absolute path.");
  }
  if (every !== "daily" && every !== "weekly") {
    throw badRequest('every must be "daily" or "weekly".');
  }
  if (typeof at !== "string" || !TIME_OF_DAY.test(at)) {
    throw badRequest("at must be a time of day, HH:MM.");
  }
  if (!isKeep(keep)) throw badRequest(`keep must be a whole number, ${KEEP_MIN}–${KEEP_MAX}.`);
  if (typeof secrets !== "boolean") throw badRequest("secrets must be true or false.");
  if (passphrase !== undefined && passphrase !== null) {
    if (typeof passphrase !== "string" || passphrase === "" || passphrase.length > PASSPHRASE_MAX) {
      throw badRequest(`passphrase must be 1–${PASSPHRASE_MAX} characters, or left out.`);
    }
  }
  return {
    enabled,
    folder: path.resolve(folder.trim()),
    every,
    at,
    keep,
    secrets,
    ...(typeof passphrase === "string" && secrets ? { passphrase } : {}),
  };
}

export function scheduleRoutes(scheduler: BackupScheduler): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  app.get("/", async (c) => c.json(await scheduler.status()));

  app.put("/", async (c) => {
    requireHuman(c);
    const req = parseScheduleRequest(await readJson(c));
    try {
      return c.json(await scheduler.save(req));
    } catch (err) {
      if (err instanceof ScheduleError) throw new HttpError(400, err.code, err.message);
      throw err;
    }
  });

  app.post("/suggestion/dismiss", async (c) => {
    requireHuman(c);
    return c.json(await scheduler.dismissSuggestion());
  });

  return app;
}
