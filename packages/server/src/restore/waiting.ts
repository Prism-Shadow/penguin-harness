/**
 * The pause after a restore (PRFC-0049 D5): what is still held off, read from and cleared in
 * web.db's `server_settings` key `restore:waiting` — written by the restore itself
 * (web-db-store.ts), into the database it restored, before any server opened it.
 *
 * The old computer may still be running: two copies of the same install would run each scheduled
 * task twice and fight over one bot account. So while `schedules` is set, neither the schedule
 * scheduler nor company mode's scheduler starts (platform.ts Startup); while `messaging` is set,
 * no messaging binding connects at start (runtime/messaging/module.ts). Schedule files are never
 * rewritten: what the Agents asked for stays as it was. The person enables a part from the
 * restore report (routes.ts), which clears its flag and starts it at once; the key goes when
 * both are clear.
 */
import type { Settings } from "@prismshadow/penguin-library-setting";

/** The `server_settings` key that holds schedules and bots off after a restore. */
export const RESTORE_WAITING_KEY = "restore:waiting";

/** The parts still held off since a restore; `null` when nothing is. */
export interface RestoreWaiting {
  /** When the restore ran (ISO). */
  since: string;
  /** The schedule scheduler and company mode's scheduler. */
  schedules: boolean;
  /** Every messaging binding's connection. */
  messaging: boolean;
}

/** Which parts to enable; an absent part is left as it is. */
export interface RestoreEnable {
  schedules?: boolean;
  messaging?: boolean;
}

/**
 * What is held off now. A key that cannot be read holds both parts off: the mark exists only
 * because a restore wrote it, and starting what it guards is the one thing it must not cause.
 */
export function readRestoreWaiting(settings: Pick<Settings, "get">): RestoreWaiting | null {
  const raw = settings.get(RESTORE_WAITING_KEY);
  if (raw === null) return null;
  let doc: unknown;
  try {
    doc = JSON.parse(raw);
  } catch {
    doc = null;
  }
  const value = (doc !== null && typeof doc === "object" ? doc : {}) as Record<string, unknown>;
  const waiting: RestoreWaiting = {
    since: typeof value.since === "string" ? value.since : "",
    schedules: value.schedules !== false,
    messaging: value.messaging !== false,
  };
  return waiting.schedules || waiting.messaging ? waiting : null;
}

/**
 * Clears the named parts' flags — the key is removed once neither is held — and answers which
 * parts this call released (were held, are not now), for the caller to start.
 */
export function clearRestoreWaiting(
  settings: Pick<Settings, "get" | "set" | "delete">,
  enable: RestoreEnable,
): { released: { schedules: boolean; messaging: boolean }; waiting: RestoreWaiting | null } {
  const before = readRestoreWaiting(settings);
  if (before === null) {
    if (settings.get(RESTORE_WAITING_KEY) !== null) settings.delete(RESTORE_WAITING_KEY);
    return { released: { schedules: false, messaging: false }, waiting: null };
  }
  const after: RestoreWaiting = {
    since: before.since,
    schedules: before.schedules && enable.schedules !== true,
    messaging: before.messaging && enable.messaging !== true,
  };
  if (after.schedules || after.messaging) {
    settings.set(RESTORE_WAITING_KEY, JSON.stringify(after));
  } else {
    settings.delete(RESTORE_WAITING_KEY);
  }
  return {
    released: {
      schedules: before.schedules && !after.schedules,
      messaging: before.messaging && !after.messaging,
    },
    waiting: after.schedules || after.messaging ? after : null,
  };
}
