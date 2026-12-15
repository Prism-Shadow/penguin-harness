/**
 * Start holds: background parts the server does not start when it boots, stored in web.db's
 * `server_settings` under {@link START_HOLDS_KEY}.
 *
 * A part is held when something that knows the data root must not run them yet — for instance a
 * copy of the same install that may still be running elsewhere, which would run each scheduled
 * task twice and fight over one bot account — writes the key, possibly while no server runs (the
 * value is plain JSON in the database, so it can be written offline). While a part is held:
 *
 * - `schedules`: neither the schedule scheduler nor company mode's scheduler starts at boot, and
 *   an Agent-side schedule sync (`Scheduler.reconcileAgent`) does nothing;
 * - `messaging`: no messaging binding connects at boot.
 *
 * What a person starts directly — a Session, a ticket, turning one bot on — is not held. The
 * server's `StartHolds` (packages/server mechanisms/start-holds.ts) releases parts and starts them
 * at once; a released key keeps its `since` with no parts.
 *
 * This module is the codec, usable without a server.
 */

/** A background part the server can hold at boot. */
export type StartHoldPart = "schedules" | "messaging";

/** Every part, in the order a value lists them. */
export const START_HOLD_PARTS: readonly StartHoldPart[] = ["schedules", "messaging"];

/** The `server_settings` key that holds parts. */
export const START_HOLDS_KEY = "start-holds";

/** What is held, and since when. */
export interface StartHoldsValue {
  /** When the hold was written (ISO); empty when the stored value did not say. */
  since: string;
  parts: StartHoldPart[];
}

/**
 * What is held now; null when nothing is. A value that cannot be read holds every part: it exists
 * only because something wrote it, and starting what it guards is the one thing it must not cause.
 */
export function readStartHolds(settings: {
  get(key: string): string | null;
}): StartHoldsValue | null {
  const raw = settings.get(START_HOLDS_KEY);
  if (raw === null) return null;
  let doc: unknown;
  try {
    doc = JSON.parse(raw);
  } catch {
    doc = null;
  }
  const value = (doc !== null && typeof doc === "object" ? doc : {}) as Record<string, unknown>;
  const since = typeof value.since === "string" ? value.since : "";
  // A part this build does not know is left out; a value with no list of parts holds them all.
  const listed = value.parts;
  const parts = Array.isArray(listed)
    ? START_HOLD_PARTS.filter((p) => listed.includes(p))
    : [...START_HOLD_PARTS];
  return parts.length > 0 ? { since, parts } : null;
}

/** Whether `part` is held now. */
export function isStartHeld(
  settings: { get(key: string): string | null },
  part: StartHoldPart,
): boolean {
  return readStartHolds(settings)?.parts.includes(part) === true;
}

/** The stored form of a value. */
export function startHoldsValue(value: StartHoldsValue): string {
  return JSON.stringify({
    since: value.since,
    parts: START_HOLD_PARTS.filter((p) => value.parts.includes(p)),
  });
}
