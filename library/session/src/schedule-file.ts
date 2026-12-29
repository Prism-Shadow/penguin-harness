/**
 * Schedule file parsing, validation, and trigger-time computation.
 *
 * `agent_state/schedule/<name>.toml` is declarative intent; the system never rewrites its
 * content (a settled task's file is only moved, unchanged, into `schedule/expired/`). This
 * module does pure parsing and pure time math only: an invalid file returns
 * an error (the scheduler skips it and records the error); runtime state (fired /
 * missed / disabled) doesn't live here — it belongs to SQLite (db/repos/schedules.ts).
 * Docs: /docs/configuration § "Schedules".
 */
import { parse as parseToml } from "smol-toml";
import type { ScheduleDay } from "./contract.js";

export type { ScheduleDay };

/** `period` lower bound: below 5 minutes is treated as an invalid file (guards against runaway high-frequency tasks). */
export const MIN_PERIOD_MS = 5 * 60_000;

const DAY_MS = 86_400_000;

/** The days a daily task may be kept to, as `days` writes them, from Sunday (as Date counts them). */
export const SCHEDULE_DAYS = [
  "sun",
  "mon",
  "tue",
  "wed",
  "thu",
  "fri",
  "sat",
] as const satisfies readonly ScheduleDay[];

/** A parsed schedule definition (the filename minus `.toml` is its identity). */
export interface ScheduleDefinition {
  name: string;
  /** The Prompt to send (required). */
  prompt: string;
  /** Enabled switch; disabled by default. */
  enabled: boolean;
  /** Original text of the first trigger time (for API echo, preserving the written form). */
  startAt: string;
  /** First trigger time (epoch ms). */
  startAtMs: number;
  /** Original text of the end time. */
  endAt?: string;
  /** Original text of the trigger period (e.g. `30m`, for API echo); undefined means a one-shot task. */
  period?: string;
  /** Trigger period (ms); undefined means a one-shot task. */
  periodMs?: number;
  /** A daily task fires only on these days of the week, counted at the offset `start_at` is written with. */
  days?: ScheduleDay[];
  /** End time (epoch ms); no more triggers once past it. */
  endAtMs?: number;
  /** The target Session to bind to; defaults to creating a new Session each time. */
  sessionId?: string;
  /** Workspace for new-Session mode (same semantics as manually starting a session; a temporary workspace is auto-created if unspecified). */
  workspace?: string;
  /** Model for new-Session mode (upstream id, always paired with provider; omit both for the Project's default reference). */
  modelId?: string;
  /**
   * Vendor grouping for `model_id`; always present when `model_id` is (the pairing rule
   * is enforced here). Whether that pair names a configured model is validated by the
   * caller against config at reconciliation/save time — this module does pure parsing
   * and never touches config.
   */
  provider?: string;
}

export type ScheduleParseResult =
  { ok: true; def: ScheduleDefinition } | { ok: false; error: string };

/** Parse a fixed interval in `30m` / `12h` / `7d` form; returns null if invalid. */
export function parsePeriod(raw: string): number | null {
  const m = /^(\d+)([mhd])$/.exec(raw.trim());
  if (!m) return null;
  const n = Number(m[1]);
  if (!Number.isInteger(n) || n <= 0) return null;
  const unit = m[2] === "m" ? 60_000 : m[2] === "h" ? 3_600_000 : 86_400_000;
  return n * unit;
}

/** Parse an ISO 8601 instant into epoch ms plus the original text for echo; returns null if invalid (smol-toml's date values are also accepted). */
function parseInstant(value: unknown): { ms: number; raw: string } | null {
  if (value instanceof Date) {
    const ms = value.getTime();
    // A TOML date and time without an offset was read as UTC: its text says so from here on.
    const raw = value.toISOString().replace(/(T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)$/, "$1Z");
    return Number.isNaN(ms) ? null : { ms, raw };
  }
  if (typeof value !== "string") return null;
  const ms = Date.parse(value);
  return Number.isNaN(ms) ? null : { ms, raw: value };
}

/**
 * Parse and validate a schedule file. A field with the wrong type invalidates the whole
 * file (the baseline for hand-edit tolerance is to never let bad config reach the
 * scheduler); unknown keys are ignored (forward compatibility).
 */
export function parseScheduleFile(name: string, raw: string): ScheduleParseResult {
  let parsed: unknown;
  try {
    parsed = parseToml(raw);
  } catch (err) {
    return {
      ok: false,
      error: `Failed to parse TOML: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
  if (parsed === null || typeof parsed !== "object")
    return { ok: false, error: "Content is not a TOML table" };
  const t = parsed as Record<string, unknown>;

  const prompt = t["prompt"];
  if (typeof prompt !== "string" || prompt.trim() === "") {
    return { ok: false, error: "Missing required field prompt" };
  }
  const enabled = t["enabled"] === undefined ? false : t["enabled"];
  if (typeof enabled !== "boolean") return { ok: false, error: "enabled must be a boolean" };

  const startAt = parseInstant(t["start_at"]);
  if (startAt === null)
    return { ok: false, error: "start_at is missing or not a valid ISO 8601 instant" };

  let period: string | undefined;
  let periodMs: number | undefined;
  if (t["period"] !== undefined) {
    if (typeof t["period"] !== "string") return { ok: false, error: "period must be a string" };
    const ms = parsePeriod(t["period"]);
    if (ms === null) return { ok: false, error: "period must look like 30m / 12h / 7d" };
    if (ms < MIN_PERIOD_MS) return { ok: false, error: "period is below the 5m minimum" };
    period = t["period"].trim();
    periodMs = ms;
  }

  let days: ScheduleDay[] | undefined;
  if (t["days"] !== undefined) {
    const written: unknown = t["days"];
    if (!Array.isArray(written) || written.length === 0)
      return { ok: false, error: `days must be a list such as ["mon", "fri"]` };
    if (!written.every((day) => SCHEDULE_DAYS.some((known) => known === day)))
      return { ok: false, error: `days may only hold ${SCHEDULE_DAYS.join(", ")}` };
    if (periodMs !== DAY_MS) return { ok: false, error: `days needs period = "1d"` };
    days = SCHEDULE_DAYS.filter((day) => written.includes(day));
  }

  let endAt: { ms: number; raw: string } | undefined;
  if (t["end_at"] !== undefined) {
    const parsedEnd = parseInstant(t["end_at"]);
    if (parsedEnd === null) return { ok: false, error: "end_at is not a valid ISO 8601 instant" };
    if (parsedEnd.ms <= startAt.ms)
      return { ok: false, error: "end_at must be later than start_at" };
    endAt = parsedEnd;
  }

  let sessionId: string | undefined;
  if (t["session_id"] !== undefined) {
    if (typeof t["session_id"] !== "string" || t["session_id"] === "") {
      return { ok: false, error: "session_id must be a non-empty string" };
    }
    sessionId = t["session_id"];
  }
  let workspace: string | undefined;
  if (t["workspace"] !== undefined) {
    if (typeof t["workspace"] !== "string" || t["workspace"] === "") {
      return { ok: false, error: "workspace must be a non-empty string" };
    }
    workspace = t["workspace"];
  }
  let modelId: string | undefined;
  if (t["model_id"] !== undefined) {
    if (typeof t["model_id"] !== "string" || t["model_id"] === "") {
      return { ok: false, error: "model_id must be a non-empty string" };
    }
    modelId = t["model_id"];
  }
  let provider: string | undefined;
  if (t["provider"] !== undefined) {
    if (typeof t["provider"] !== "string" || t["provider"] === "") {
      return { ok: false, error: "provider must be a non-empty string" };
    }
    provider = t["provider"];
  }
  // Target conflicts are reported first: when session_id is set the whole model reference
  // is out of place, so complaining about its shape would point at the wrong fix.
  if (
    sessionId !== undefined &&
    (workspace !== undefined || modelId !== undefined || provider !== undefined)
  ) {
    return {
      ok: false,
      error: "Pick one target: workspace and provider / model_id are only for new-Session mode",
    };
  }
  // A model reference is always a complete (provider, model_id) pair: neither half is
  // ever inferred from the other, so a file carrying only one of them is invalid rather
  // than something to resolve later. Omit both to run on the Project's default model.
  // A file written before this rule existed (model_id alone) therefore parses as
  // invalid: it is listed in invalidFiles and skipped, never scheduled.
  if ((modelId === undefined) !== (provider === undefined)) {
    return {
      ok: false,
      error:
        "provider and model_id must be given together (a model reference is always a pair); omit both to use the Project's default model",
    };
  }

  return {
    ok: true,
    def: {
      name,
      prompt,
      enabled,
      startAt: startAt.raw,
      startAtMs: startAt.ms,
      ...(period !== undefined ? { period } : {}),
      ...(periodMs !== undefined ? { periodMs } : {}),
      ...(days !== undefined ? { days } : {}),
      ...(endAt !== undefined ? { endAt: endAt.raw, endAtMs: endAt.ms } : {}),
      ...(sessionId !== undefined ? { sessionId } : {}),
      ...(workspace !== undefined ? { workspace } : {}),
      ...(modelId !== undefined ? { modelId } : {}),
      ...(provider !== undefined ? { provider } : {}),
    },
  };
}

/**
 * What the clock `start_at` is written with is ahead of UTC, in ms: its own offset (`+08:00`, `Z`),
 * or this machine's where it names none, which is how its time was read.
 */
function offsetMs(def: ScheduleDefinition): number {
  // A bare date is midnight in UTC.
  if (/^\d{4}-\d{2}-\d{2}$/.test(def.startAt)) return 0;
  const m = /T.*?(?:Z|([+-])(\d{2}):?(\d{2}))$/i.exec(def.startAt.replace(" ", "T"));
  if (m === null) return -new Date(def.startAtMs).getTimezoneOffset() * 60_000;
  if (m[1] === undefined) return 0;
  return (m[1] === "-" ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3])) * 60_000;
}

/** An instant as text on a clock that many minutes ahead of UTC, by default this machine's: `…T07:00:00+08:00`. */
export function writtenAt(ms: number, ahead = -new Date(ms).getTimezoneOffset()): string {
  const two = (n: number) => String(Math.floor(n)).padStart(2, "0");
  const wall = new Date(ms + ahead * 60_000).toISOString().replace(/(\.000)?Z$/, "");
  const size = Math.abs(ahead);
  return `${wall}${ahead < 0 ? "-" : "+"}${two(size / 60)}:${two(size % 60)}`;
}

/**
 * What a save writes for `days`. An empty list takes them away. A save that leaves them out comes
 * from a page or a tool that doesn't know them: a task that is still daily keeps the stored ones,
 * and its start keeps the offset they are counted at.
 */
export function savedDays<T extends { startAt: string; period?: string; days?: ScheduleDay[] }>(
  sent: T,
  stored: ScheduleDefinition | undefined,
): T {
  const { days, ...rest } = sent;
  if (days !== undefined) return days.length > 0 ? sent : (rest as T);
  const startAtMs = Date.parse(sent.startAt);
  if (
    stored?.days === undefined ||
    Number.isNaN(startAtMs) ||
    parsePeriod(sent.period ?? "") !== DAY_MS
  )
    return sent;
  return { ...sent, startAt: writtenAt(startAtMs, offsetMs(stored) / 60_000), days: stored.days };
}

/** The nearest slot on one of the task's days, from `slotMs` on in steps of `stepMs` (a day either way). */
function onItsDay(def: ScheduleDefinition, slotMs: number, stepMs: number): number {
  if (def.days === undefined) return slotMs;
  const offset = offsetMs(def);
  let slot = slotMs;
  // A week holds every day, and `days` is never empty.
  while (!def.days.includes(SCHEDULE_DAYS[new Date(slot + offset).getUTCDay()]!)) slot += stepMs;
  return slot;
}

/**
 * Step from `start_at` by `period` and return the most recent scheduled time not later
 * than `nowMs`; null if `start_at` hasn't been reached yet, or no day of `days` has come since.
 * A one-shot task's only slot is `start_at` itself.
 */
export function latestSlotAt(def: ScheduleDefinition, nowMs: number): number | null {
  if (nowMs < def.startAtMs) return null;
  if (def.periodMs === undefined) return def.startAtMs;
  const k = Math.floor((nowMs - def.startAtMs) / def.periodMs);
  const slot = onItsDay(def, def.startAtMs + k * def.periodMs, -DAY_MS);
  return slot < def.startAtMs ? null : slot;
}

/** Whether a scheduled slot still falls within the `[start_at, end_at]` window (always true if there's no end_at). */
export function slotInWindow(def: ScheduleDefinition, slotMs: number): boolean {
  return def.endAtMs === undefined || slotMs <= def.endAtMs;
}

/**
 * The next scheduled time strictly after `nowMs` (used to display "next trigger");
 * for a one-shot task this only has a value while start_at hasn't been reached, and
 * returns null once past end_at.
 */
export function nextSlotAfter(def: ScheduleDefinition, nowMs: number): number | null {
  let next: number;
  if (nowMs < def.startAtMs) {
    next = def.startAtMs;
  } else if (def.periodMs === undefined) {
    return null;
  } else {
    const k = Math.floor((nowMs - def.startAtMs) / def.periodMs) + 1;
    next = def.startAtMs + k * def.periodMs;
  }
  next = onItsDay(def, next, DAY_MS);
  return slotInWindow(def, next) ? next : null;
}
