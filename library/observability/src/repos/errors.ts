/**
 * error_records table repo: one row per error the server catches.
 *
 * Key difference from usage_records: **all attribution columns are nullable** — errors
 * from the login/register endpoints have no Project, and process-level catch-alls
 * (uncaughtException) don't even have a request. These **unattributed errors are visible
 * only to admins** (`ErrorFilter.includeGlobal`, defaults to false): they represent other
 * users' login failures, misdirected Session access, and process crashes (the message may
 * contain internal paths and variable values), so surfacing them in any regular member's
 * statistics center would be a cross-tenant information leak — regular members see only
 * their own Project's errors. Admins still see the category that most needs visibility.
 *
 * **Row cap** (MAX_ROWS): errors often come in storms (an API scan producing a wall of
 * 404s, a tool failing repeatedly in a loop), and an uncapped table would blow up disk
 * usage. So the insert path enforces the cap: check capacity every PRUNE_EVERY inserts
 * (insertion sits on the error-handling path, so we avoid COUNT on every call), and when
 * over the limit, evict the oldest rows in ascending id order. The excess is computed via
 * an **exact COUNT**, not an approximation like `id <= MAX(id) - :max` — after
 * deleteByProject removes rows, id and row count diverge, and the approximation would
 * wrongly delete still-valid data within the cap. The first line of defense is
 * ErrorRecorder's short-window deduplication.
 */
import { Component, Use } from "@prismshadow/penguin-core/kernel";
import type { Db } from "@prismshadow/penguin-library-db";
import type { ErrorLog } from "../observability.js";

/** Row cap: once exceeded, oldest rows are evicted in ascending id order (see file header). */
export const MAX_ROWS = 20000;

/** Check capacity every N inserts (see file header: insertion sits on the error-handling path, so we avoid COUNT on every call). */
export const PRUNE_EVERY = 200;

/** Capacity parameters (default to the two constants above; tests inject small values to exercise the eviction path). */
export interface ErrorsRepoLimits {
  maxRows?: number;
  pruneEvery?: number;
}

export interface ErrorRecordInsert {
  ts: string;
  date: string;
  projectId: string | null;
  agentId: string | null;
  sessionId: string | null;
  source: string;
  /** expected (HttpError, business 4xx) | unexpected (500 / unforeseen runtime error). */
  kind: string;
  code: string;
  status: number | null;
  message: string;
  /** Unexpected errors only: the truncated stack (see ErrorRecorder's STACK_MAX_LINES / STACK_MAX). */
  stack?: string | null;
  /** The Task: the timestamp of its input message, the prompt's own Trace timestamp. */
  taskId?: string | null;
  /** The request (telemetry's request key): only while the telemetry switch was on. */
  requestId?: string | null;
}

/** Generic filter: date range + agent (errors have no Model dimension, so no model filter). */
export interface ErrorFilter {
  from?: string;
  to?: string;
  /**
   * Instant bounds (UTC ISO strings, the spelling `ts` is written in) narrowing the date
   * range to a trailing window — the last hour, the last 24 hours. Both or neither.
   */
  fromTs?: string;
  toTs?: string;
  agentId?: string;
  /** One error category (`unexpected` / `expected`); absent counts both, which is what the panel shows. */
  kind?: string;
  /** One Session's errors (what an Agent reads about itself). */
  sessionId?: string;
  /** One request's errors — the key a telemetry sample carries. */
  requestId?: string;
  /** Whether to include unattributed errors (`project_id IS NULL`): admins only, defaults to false (see file header). */
  includeGlobal?: boolean;
}

/** Total error count and how many are unexpected (stats for the statistics center's error panel). */
export interface ErrorSummary {
  total: number;
  unexpected: number;
}

/** Occurrence count for one source · code pair (the error panel's "most common" metric). */
export interface ErrorCodeCount {
  source: string;
  code: string;
  kind: string;
  count: number;
}

/**
 * One row of the error panel's table: the records of one calendar day that share a source,
 * code, kind and message (see ErrorsRepo.recent).
 */
export interface ErrorItem {
  /** The latest of the records this row stands for. */
  ts: string;
  source: string;
  code: string;
  kind: string;
  message: string;
  /** How many records this row stands for. */
  count: number;
  /** The earliest of them (equal to `ts` for a single record). */
  firstTs: string;
  agentId: string | null;
  sessionId: string | null;
  taskId: string | null;
  requestId: string | null;
  status: number | null;
  stack: string | null;
}

/**
 * The calendar day a record falls on in the table: the viewer's, from their offset east of UTC
 * applied to `ts`, or — with no offset given — the `date` column, which is the server's own.
 * The offset is bound rather than spliced in, as the modifier `date()` takes.
 */
function dayOf(utcOffsetMinutes: number | undefined): {
  sql: string;
  params: Record<string, string>;
} {
  if (utcOffsetMinutes === undefined) return { sql: "date", params: {} };
  const sign = utcOffsetMinutes >= 0 ? "+" : "-";
  return {
    sql: "date(ts, :dayShift)",
    params: { dayShift: `${sign}${Math.abs(utcOffsetMinutes)} minutes` },
  };
}

@Component()
export class ErrorsRepo implements ErrorLog {
  private readonly maxRows: number = MAX_ROWS;
  private readonly pruneEvery: number = PRUNE_EVERY;
  /** Insert count since the last capacity check (see file header: avoids COUNT on every call). */
  private sinceCheck = 0;

  @Use() private readonly db!: Db;

  insert(r: ErrorRecordInsert): void {
    this.db
      .prepare(
        `INSERT INTO error_records
           (ts, date, project_id, agent_id, session_id, source, kind, code, status, message,
            stack, task_id, request_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        r.ts,
        r.date,
        r.projectId,
        r.agentId,
        r.sessionId,
        r.source,
        r.kind,
        r.code,
        r.status,
        r.message,
        r.stack ?? null,
        r.taskId ?? null,
        r.requestId ?? null,
      );
    if (++this.sinceCheck >= this.pruneEvery) {
      this.sinceCheck = 0;
      this.pruneOverflow();
    }
  }

  /** Capacity enforcement (see file header): compute the exact excess via COUNT, then delete the oldest rows in ascending id order. */
  private pruneOverflow(): void {
    const row = this.db.prepare("SELECT COUNT(*) AS n FROM error_records").get()!;
    const excess = (row.n as number) - this.maxRows;
    if (excess <= 0) return;
    this.db
      .prepare(
        `DELETE FROM error_records WHERE id IN (
           SELECT id FROM error_records ORDER BY id ASC LIMIT :excess
         )`,
      )
      .run({ excess });
  }

  /** WHERE fragment and named params: this Project (admins additionally get unattributed errors), plus optional date/agent filter. */
  private conds(
    projectId: string,
    f: ErrorFilter,
  ): { where: string; params: Record<string, string> } {
    // Unattributed errors (login failures, process crashes, ...) are visible only to admins; otherwise it's a cross-tenant leak — see file header.
    const conds = [
      f.includeGlobal === true ? "(project_id = :pid OR project_id IS NULL)" : "project_id = :pid",
    ];
    const params: Record<string, string> = { pid: projectId };
    if (f.from !== undefined) {
      conds.push("date >= :from");
      params.from = f.from;
    }
    if (f.to !== undefined) {
      conds.push("date <= :to");
      params.to = f.to;
    }
    if (f.fromTs !== undefined) {
      conds.push("ts >= :fromTs");
      params.fromTs = f.fromTs;
    }
    if (f.toTs !== undefined) {
      conds.push("ts <= :toTs");
      params.toTs = f.toTs;
    }
    if (f.agentId !== undefined) {
      // Filtering by Agent naturally leaves only that Agent's errors (HTTP / process-level errors have no agent_id).
      conds.push("agent_id = :agentId");
      params.agentId = f.agentId;
    }
    if (f.kind !== undefined) {
      conds.push("kind = :kind");
      params.kind = f.kind;
    }
    if (f.sessionId !== undefined) {
      conds.push("session_id = :sessionId");
      params.sessionId = f.sessionId;
    }
    if (f.requestId !== undefined) {
      conds.push("request_id = :requestId");
      params.requestId = f.requestId;
    }
    return { where: conds.join(" AND "), params };
  }

  /** Total count + how many are unexpected. */
  summary(projectId: string, f: ErrorFilter = {}): ErrorSummary {
    const { where, params } = this.conds(projectId, f);
    const row = this.db
      .prepare(
        `SELECT COUNT(*) AS total,
                COALESCE(SUM(CASE WHEN kind = 'unexpected' THEN 1 ELSE 0 END), 0) AS unexpected
         FROM error_records WHERE ${where}`,
      )
      .get(params)!;
    return { total: row.total as number, unexpected: row.unexpected as number };
  }

  /** The most frequent source · code (ties broken by code's lexicographic order); null if there are no errors. */
  topCode(projectId: string, f: ErrorFilter = {}): ErrorCodeCount | null {
    const { where, params } = this.conds(projectId, f);
    const row = this.db
      .prepare(
        `SELECT source, code, kind, COUNT(*) AS count
         FROM error_records WHERE ${where}
         GROUP BY source, code, kind
         ORDER BY count DESC, code ASC
         LIMIT 1`,
      )
      .get(params);
    if (!row) return null;
    return {
      source: row.source as string,
      code: row.code as string,
      kind: row.kind as string,
      count: row.count as number,
    };
  }

  /**
   * One page of the table, newest first: the records of one calendar day that share a source,
   * code, kind and message fold into a single row, with how many there were and the first and
   * last time among them.
   *
   * A failure that comes back all day — a connection that drops and recovers every few
   * minutes, a send that fails whenever it is asked — reads as one line saying how often,
   * rather than a page of the same line; `summary` and `topCode` still count records, which is
   * what measures how often. The day is `utcOffsetMinutes`'s (see dayOf), so the boundary falls
   * at the viewer's midnight. Rows are ordered by their newest record, and a page is `limit`
   * rows, not records.
   */
  recent(
    projectId: string,
    f: ErrorFilter = {},
    limit = 20,
    offset = 0,
    utcOffsetMinutes?: number,
  ): ErrorItem[] {
    const { where, params } = this.conds(projectId, f);
    const day = dayOf(utcOffsetMinutes);
    // A folded row carries the attribution and context of its newest record (the one its
    // `ts` names): the group picks that record's id, and the outer join reads its columns.
    const rows = this.db
      .prepare(
        `SELECT g.ts, g.first_ts, g.count, g.source, g.code, g.kind, g.message,
                e.agent_id, e.session_id, e.task_id, e.request_id, e.status, e.stack
         FROM (
           SELECT MAX(id) AS last_id, MAX(ts) AS ts, MIN(ts) AS first_ts, COUNT(*) AS count,
                  source, code, kind, message
           FROM error_records WHERE ${where}
           GROUP BY ${day.sql}, source, code, kind, message
           ORDER BY MAX(id) DESC LIMIT :limit OFFSET :offset
         ) g
         JOIN error_records e ON e.id = g.last_id
         ORDER BY g.last_id DESC`,
      )
      .all({ ...params, ...day.params, limit, offset });
    return rows.map((r) => ({
      ts: r.ts as string,
      source: r.source as string,
      code: r.code as string,
      kind: r.kind as string,
      message: r.message as string,
      count: r.count as number,
      firstTs: r.first_ts as string,
      agentId: (r.agent_id as string | null) ?? null,
      sessionId: (r.session_id as string | null) ?? null,
      taskId: (r.task_id as string | null) ?? null,
      requestId: (r.request_id as string | null) ?? null,
      status: (r.status as number | null) ?? null,
      stack: (r.stack as string | null) ?? null,
    }));
  }

  /** How many rows `recent` pages through for the same filter and day — what a pager counts. */
  rowCount(projectId: string, f: ErrorFilter = {}, utcOffsetMinutes?: number): number {
    const { where, params } = this.conds(projectId, f);
    const day = dayOf(utcOffsetMinutes);
    const row = this.db
      .prepare(
        `SELECT COUNT(*) AS n FROM (
           SELECT 1 FROM error_records WHERE ${where}
           GROUP BY ${day.sql}, source, code, kind, message
         )`,
      )
      .get({ ...params, ...day.params })!;
    return row.n as number;
  }

  /**
   * Deletes the rows a matching read would have returned, and answers how many went.
   *
   * The WHERE comes from the same `conds` the SELECTs use, `includeGlobal` included, so the
   * delete reaches exactly the rows the caller's own reads reach and never one more: narrowing
   * a filter narrows both halves together, and there is no second expression to drift. The
   * caller passes the `includeGlobal` it reads with — an admin's clear takes the unattributed
   * rows an admin's panel shows, and a member's clear, like a member's read, never sees them.
   * Unattributed rows sit in every Project's admin view, so clearing them from one Project's
   * panel clears them from every other's too: that is the one person who can see them anywhere
   * emptying instance-wide noise, not one tenant reaching into another. deleteByProject and
   * deleteByAgent keep leaving them alone — a cascade is not a person deciding to clear.
   */
  deleteFiltered(projectId: string, f: ErrorFilter = {}): number {
    const { where, params } = this.conds(projectId, f);
    const res = this.db.prepare(`DELETE FROM error_records WHERE ${where}`).run(params);
    return Number(res.changes);
  }

  /** Cascading cleanup on Agent deletion (unattributed errors carry no agent_id and are unaffected). */
  deleteByAgent(projectId: string, agentId: string): void {
    this.db
      .prepare("DELETE FROM error_records WHERE project_id = ? AND agent_id = ?")
      .run(projectId, agentId);
  }

  /** Cascading cleanup on Project deletion (unattributed errors belong to no Project and are unaffected). */
  deleteByProject(projectId: string): void {
    this.db.prepare("DELETE FROM error_records WHERE project_id = ?").run(projectId);
  }
}
