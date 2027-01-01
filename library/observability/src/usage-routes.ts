/**
 * Usage statistics routes:
 * GET /api/projects/:p/usage?from&to&fromTs&toTs&groupBy&granularity&agentId&provider&modelId
 * (model filter is paired: provider and modelId are given together; granularity
 * sets the time-series precision, defaulting to day; fromTs/toTs bound a
 * trailing window down to instants — required for minute — and must be given
 * together);
 * GET /api/projects/:p/usage/errors?offset&limit&from&to&fromTs&toTs&agentId&kind — one page
 * of the error detail table, for paging back past the first page the dashboard already
 * returns (both reads also take `utcOffsetMinutes`, the viewer's offset from UTC, whose
 * calendar day the table folds a day's repeats by);
 * DELETE /api/projects/:p/usage/errors?from&to&fromTs&toTs&agentId — empties that table for
 * the filter the panel is showing (owner only; `from`/`to` are required, unlike on the reads;
 * an admin's clear also takes the unattributed rows an admin's read shows);
 * GET /api/projects/:p/usage/model-totals — lifetime Token total per Model, unfiltered;
 * GET /api/projects/:p/usage/sessions/:sessionId — one Session's lifetime usage row.
 */
import type {
  UsageGroupBy,
  UsageGranularity,
  UsageQueries,
  UsageSessionResponse,
} from "./observability.js";
import { Hono } from "hono";
import type { Context } from "hono";
import type { AppEnv } from "@prismshadow/penguin-library-http/app-env";
import {
  badRequest,
  optionalDateParam,
  paginationQuery,
  requireValidId,
} from "@prismshadow/penguin-library-http/validate";
import type { Access } from "@prismshadow/penguin-library-project";
import { normalizeIsoInstant } from "./dates.js";

/**
 * The two categories an error record is filed under: `unexpected` is a 500 or an unforeseen
 * runtime exception, `expected` an HttpError / business 4xx. The panel separates them by
 * colour, and `GET /usage/errors` takes one of them as its `kind` filter.
 */
export type UsageErrorKind = "unexpected" | "expected";

/**
 * DELETE /api/projects/:projectId/usage/errors — empties the error table for the filter the
 * panel is showing (its date range, the trailing window when one is on, and Agent), Project
 * owner only.
 *
 * Scoped to the filter rather than the Project's whole history, so a clear takes exactly the
 * rows on screen — for an admin, the unattributed rows an admin's panel shows included; a
 * member's panel never shows them and a member's clear never takes them.
 *
 * `from` and `to` are both required (400 otherwise), where the reads treat them as optional:
 * an absent bound is unbounded on that side, which is the whole history rather than a filter.
 */
export interface UsageErrorsClearResponse {
  /** How many rows were deleted, so the caller can say what went instead of guessing. */
  deleted: number;
}

/** What this route group reaches — bound by the server's platform module. */
export interface UsageRouteDeps {
  access: Access;
  usageService: UsageQueries;
}

const GROUP_BYS: readonly UsageGroupBy[] = ["date", "agent", "model", "session"];

const GRANULARITIES: readonly UsageGranularity[] = ["minute", "hour", "day", "week", "month"];

/** The two categories `error_records.kind` is ever written with (ErrorRecorder's own vocabulary). */
const ERROR_KINDS: readonly UsageErrorKind[] = ["unexpected", "expected"];

/**
 * Parse an optional ISO-8601 timestamp parameter, normalized to the UTC ISO
 * form the rows record — string comparison against `usage_records.ts` and
 * `error_records.ts` only works with both sides in that one spelling.
 */
function optionalTsParam(value: string | undefined, label: string): string | undefined {
  if (value === undefined || value === "") return undefined;
  const normalized = normalizeIsoInstant(value);
  if (normalized === null) {
    throw badRequest(
      `${label} must be an ISO-8601 timestamp with at most millisecond precision within years 1973..2999.`,
    );
  }
  return normalized;
}

/** The widest offset from UTC a clock actually uses (UTC+14), which bounds `utcOffsetMinutes`. */
const UTC_OFFSET_MAX_MINUTES = 14 * 60;

/**
 * The optional viewer offset east of UTC, in minutes: whose calendar day the error table folds
 * a day's repeats by (see ErrorsRepo.recent). A signed whole number within the offsets clocks
 * use, and nothing else — a typo is a 400 rather than a quietly different day.
 */
function utcOffsetQuery(c: Context<AppEnv>): number | undefined {
  const raw = c.req.query("utcOffsetMinutes");
  if (raw === undefined || raw === "") return undefined;
  const minutes = /^-?\d{1,4}$/.test(raw) ? Number(raw) : Number.NaN;
  if (!(Math.abs(minutes) <= UTC_OFFSET_MAX_MINUTES)) {
    throw badRequest(
      `utcOffsetMinutes must be a whole number of minutes between -${UTC_OFFSET_MAX_MINUTES} and ${UTC_OFFSET_MAX_MINUTES}.`,
    );
  }
  return minutes;
}

/**
 * The optional trailing-window pair, normalized: both or neither, and in order. One parser
 * for the dashboard and the two error routes, so a window means the same thing to all three.
 */
function tsWindowQuery(c: Context<AppEnv>): { fromTs?: string; toTs?: string } {
  const fromTs = optionalTsParam(c.req.query("fromTs"), "fromTs");
  const toTs = optionalTsParam(c.req.query("toTs"), "toTs");
  if ((fromTs === undefined) !== (toTs === undefined)) {
    throw badRequest("fromTs and toTs must be given together.");
  }
  if (fromTs !== undefined && toTs !== undefined && fromTs > toTs) {
    throw badRequest("fromTs must not be after toTs.");
  }
  return {
    ...(fromTs !== undefined ? { fromTs } : {}),
    ...(toTs !== undefined ? { toTs } : {}),
  };
}

function daysQuery(c: Context<AppEnv>): number | undefined {
  const raw = c.req.query("days");
  if (raw === undefined) return undefined;
  if (!/^[1-9]\d*$/.test(raw)) {
    throw badRequest("days must be a positive integer.");
  }
  return Number(raw);
}

export function usageRoutes(deps: UsageRouteDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  app.get("/", async (c) => {
    // Defensive id validation.
    const projectId = requireValidId(c, "projectId");
    deps.access.requireProjectAccess(c.var.user.userId, projectId);
    const groupByRaw = c.req.query("groupBy") ?? "date";
    if (!(GROUP_BYS as readonly string[]).includes(groupByRaw)) {
      throw badRequest(`groupBy must be one of ${GROUP_BYS.join(" / ")}.`);
    }
    const granularityRaw = c.req.query("granularity") ?? "day";
    if (!(GRANULARITIES as readonly string[]).includes(granularityRaw)) {
      throw badRequest(`granularity must be one of ${GRANULARITIES.join(" / ")}.`);
    }
    const granularity = granularityRaw as UsageGranularity;
    const days = daysQuery(c);
    const from = optionalDateParam(c.req.query("from"), "from");
    const to = optionalDateParam(c.req.query("to"), "to");
    const window = tsWindowQuery(c);
    const utcOffsetMinutes = utcOffsetQuery(c);
    const agentId = c.req.query("agentId");
    const provider = c.req.query("provider");
    const modelId = c.req.query("modelId");
    return c.json(
      await deps.usageService.query(projectId, {
        groupBy: groupByRaw as UsageGroupBy,
        granularity,
        ...window,
        ...(utcOffsetMinutes !== undefined ? { utcOffsetMinutes } : {}),
        // Unattributed errors (login failures, process crashes, etc. with no Project
        // context) are visible only to admins: requireProjectAccess only guarantees
        // "is a member of this Project" — a regular member seeing another tenant's errors
        // would be a cross-tenant information leak.
        includeGlobalErrors: c.var.user.isAdmin,
        ...(days !== undefined ? { days } : {}),
        ...(from !== undefined ? { from } : {}),
        ...(to !== undefined ? { to } : {}),
        ...(agentId !== undefined && agentId !== "" ? { agentId } : {}),
        ...(provider !== undefined && provider !== "" ? { provider } : {}),
        ...(modelId !== undefined && modelId !== "" ? { modelId } : {}),
      }),
    );
  });

  // Lifetime Token total per Model, for the models page's per-card figure. Takes no filters at
  // all: the number answers "how much has this model been used", which has no range, and the
  // page showing it offers none. One grouped scan, so it stays a cheap second request rather
  // than a reason to widen the models response with telemetry.
  app.get("/model-totals", (c) => {
    const projectId = requireValidId(c, "projectId");
    deps.access.requireProjectAccess(c.var.user.userId, projectId);
    return c.json(deps.usageService.modelTotals(projectId));
  });

  // One Session's lifetime row, for the chat header's cost: the dashboard's `groupBy=session` row
  // for it, read through the session index. The header used to take it out of the Agent's whole
  // per-Session list, a response and a scan that grow with every conversation the Agent has had
  // and that it asked for on each conversation open. Membership is the check, as for the
  // dashboard, which lists every Session's row to any member.
  app.get("/sessions/:sessionId", async (c) => {
    const projectId = requireValidId(c, "projectId");
    const sessionId = requireValidId(c, "sessionId");
    deps.access.requireProjectAccess(c.var.user.userId, projectId);
    return c.json({
      usage: await deps.usageService.sessionUsage(projectId, sessionId),
    } satisfies UsageSessionResponse);
  });

  // One page of the error detail table, newest first. The dashboard response above already
  // carries the first page; this serves "show me earlier ones" without refetching the whole
  // aggregate. Takes the date/agent filter only — the model filter never applied to errors
  // (HTTP and process errors have no Model dimension), so accepting it here would imply a
  // narrowing the summary above does not do.
  app.get("/errors", (c) => {
    const projectId = requireValidId(c, "projectId");
    deps.access.requireProjectAccess(c.var.user.userId, projectId);
    const { offset, limit } = paginationQuery(c);
    const days = daysQuery(c);
    const from = optionalDateParam(c.req.query("from"), "from");
    const to = optionalDateParam(c.req.query("to"), "to");
    const window = tsWindowQuery(c);
    const utcOffsetMinutes = utcOffsetQuery(c);
    const agentId = c.req.query("agentId");
    const kindRaw = c.req.query("kind");
    // `kind` narrows to one of the two categories the panel's stats already separate. It is
    // validated against that closed set rather than passed through, so a typo asks for
    // nothing instead of silently matching no rows and reading as "no errors".
    if (
      kindRaw !== undefined &&
      kindRaw !== "" &&
      !(ERROR_KINDS as readonly string[]).includes(kindRaw)
    ) {
      throw badRequest(`kind must be one of ${ERROR_KINDS.join(" / ")}.`);
    }
    return c.json(
      deps.usageService.queryErrors(projectId, {
        offset,
        limit,
        // Same admin-only rule as the dashboard: a regular member seeing another tenant's
        // unattributed errors would be a cross-tenant leak.
        includeGlobalErrors: c.var.user.isAdmin,
        ...(days !== undefined ? { days } : {}),
        ...(from !== undefined ? { from } : {}),
        ...(to !== undefined ? { to } : {}),
        ...window,
        ...(utcOffsetMinutes !== undefined ? { utcOffsetMinutes } : {}),
        ...(agentId !== undefined && agentId !== "" ? { agentId } : {}),
        ...(kindRaw !== undefined && kindRaw !== "" ? { kind: kindRaw } : {}),
      }),
    );
  });

  // Empties the error table for the filter the panel is showing. Takes the same date, window
  // and agent filter as the two reads above and no other: a clear removes exactly the rows the
  // caller was looking at, never the Project's whole history behind a narrowed view — the date
  // range is required for that reason, where the reads leave it optional. `kind` is not
  // accepted — the panel has no control for it, so a clear can offer no narrowing its reader
  // could have seen on screen.
  app.delete("/errors", (c) => {
    const projectId = requireValidId(c, "projectId");
    // Owner only, the rule Agent deletion applies to error rows already (it cascade-deletes
    // them): membership is enough to READ the panel, but these rows are the Project's shared
    // history and one member emptying them takes them from everyone.
    deps.access.requireProjectOwner(c.var.user.userId, projectId);
    const from = optionalDateParam(c.req.query("from"), "from");
    const to = optionalDateParam(c.req.query("to"), "to");
    // Both bounds are required here, unlike on the two reads: a missing bound reads as
    // unbounded on that side, and an unbounded clear is the Project's entire history — for an
    // admin, every unattributed row in the instance along with it, rows that sit in every
    // other Project's admin panel. The panel already withholds the action while either date
    // input is blank (see clearableFilter); this is that same rule where it can be enforced,
    // rather than a promise only the caller who uses the UI keeps.
    if (from === undefined || to === undefined) {
      throw badRequest("from and to are both required.");
    }
    const window = tsWindowQuery(c);
    const agentId = c.req.query("agentId");
    // The same admin visibility the reads above carry, so a clear takes exactly the rows the
    // caller's panel showed. An admin's panel shows the unattributed rows (login failures,
    // process crashes) and so an admin's clear takes them; a member's never shows them, so a
    // clear can never become a way to remove a row its caller was not allowed to see.
    const deleted = deps.usageService.clearErrors(projectId, {
      includeGlobalErrors: c.var.user.isAdmin,
      from,
      to,
      ...window,
      ...(agentId !== undefined && agentId !== "" ? { agentId } : {}),
    });
    return c.json({ deleted } satisfies UsageErrorsClearResponse);
  });

  return app;
}
