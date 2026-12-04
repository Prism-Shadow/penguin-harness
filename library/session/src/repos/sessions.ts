/**
 * sessions table repo:
 * Session index, approval mode, and auto-generated title; Session-level routes use this to look up project ownership.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { HttpError } from "@prismshadow/penguin-library-http";
import type { ApprovalMode, SessionIndex } from "../session.js";
import type { ThinkingLevelName } from "@prismshadow/penguin-core/interfaces";
import type { SandboxSettings } from "@prismshadow/penguin-core/plugin";
import { Component, Use } from "@prismshadow/penguin-core/kernel";
import type { Db } from "@prismshadow/penguin-library-db";

export interface SessionProjectScope {
  readonly sessionId: string;
  readonly projectId: string;
}

const SESSION_PROJECT_SCOPE_KEY = Symbol.for("penguin-harness.session.project-scope");
const scopeHolder = globalThis as Record<
  symbol,
  AsyncLocalStorage<SessionProjectScope> | undefined
>;
const sessionProjectScope = (scopeHolder[SESSION_PROJECT_SCOPE_KEY] ??=
  new AsyncLocalStorage<SessionProjectScope>());

function missingScopedSession(): HttpError {
  return new HttpError(
    404,
    "session_not_found",
    "Session does not exist or you do not have access.",
  );
}

function parseComparableInstantMs(raw: string): number {
  const normalized = raw
    .trim()
    .replace(/^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)/, "$1T$2")
    .replace(/\s*([+-]\d{2})$/, "$1:00")
    .replace(/\s*([+-]\d{2})(\d{2})$/, "$1:$2");
  return Date.parse(normalized);
}

function advanceLastActive(existingRaw: string | null | undefined, at: string): string {
  const existing = existingRaw ?? "";
  if (existing === "") return at;
  const existingMs = parseComparableInstantMs(existing);
  const atMs = parseComparableInstantMs(at);
  if (Number.isFinite(existingMs) && Number.isFinite(atMs)) {
    return atMs >= existingMs ? at : existing;
  }
  if (Number.isFinite(atMs)) return at;
  return existing > at ? existing : at;
}

/** Runs `fn` restricting single-session `SessionsRepo` reads and writes for `sessionId` to `projectId`. */
export function withSessionProjectScope<T>(sessionId: string, projectId: string, fn: () => T): T {
  return sessionProjectScope.run({ sessionId, projectId }, fn);
}

export interface SessionRow {
  sessionId: string;
  projectId: string;
  agentId: string;
  /**
   * Provider group of the session's **current** model (pairs with `modelId` to form the model
   * reference). Moves with each in-session switch (`updateModel`); the Trace's latest
   * `session_meta` is the durable truth, and the runtime reconciles a row it disagrees with.
   */
  provider: string;
  /** Upstream model_id of the session's current model (sent as-is to MMSP; never concatenated). */
  modelId: string;
  workspace: string;
  approvalMode: ApprovalMode;
  /**
   * Thinking level pinned for THIS session (PATCH /api/sessions/:id); NULL = not pinned,
   * so runs that carry no level of their own follow the Agent config as before. Sessions
   * are never inserted with one — pinning is an explicit act inside a live conversation.
   */
  thinkingLevel?: ThinkingLevelName | null;
  /** Auto-generated session title; NULL = not yet generated (frontend shows "New Conversation"). */
  title: string | null;
  /**
   * When the user archived it, ISO; NULL = not archived by hand (omitting on insert defaults to
   * NULL). Archived or not is the listing rule's answer (runtime/session-sources.ts listCategory):
   * a background Session without `keptAt` is filed away too.
   */
  archivedAt?: string | null;
  /**
   * The "keep in sidebar" mark, ISO: written when the user unarchives the Session, cleared when
   * they archive it, never written by a run. It is what keeps a background Session (api /
   * schedule / cli) listed among the conversations; NULL = the listing rule decides.
   */
  keptAt?: string | null;
  /**
   * Creating client: "web" (created via the Web App), "cli" (created through the API by
   * the CLI, or adopted from a Trace a legacy CLI-direct run left behind), "org" (opened by
   * the organization runtime — a desk or a ticket session — or spawned as a sub-session of
   * one, which inherits the stamp at registration), "api" (created by an Agent API run — the
   * only rows the API may continue), "workbench" (created by the Workbench host); NULL = legacy row from before the column existed,
   * treated as web. Free text in SQLite, so a new value needs no migration.
   * Provenance that outlives its organization: development mode's list is the one reader
   * that filters on it (through the list's `excludeOrg`), and it hides "org" rows whether or
   * not the organization still exists. The schedule/subagent SOURCE is deliberately NOT a row field — core
   * session_meta in the Trace stays the single source of truth for it
   * (runtime/session-sources.ts); `client` is a separate, DB-only axis that meta never
   * records.
   */
  client?: "web" | "cli" | "org" | "api" | "workbench" | null;
  /** Cache: a Trace record exists (set at task start / adoption / subagent registration; backfilled by list hydration). */
  hasTrace?: boolean;
  /**
   * Last activity this server drove for the session, ISO: stamped once when a run starts
   * and once when it ends (see SessionManager.drive — a goal run is ONE drive over all its
   * rounds, so it stamps twice, not per round). Set to createdAt at insert, and only ever
   * moves forward (markDriven/touchLastActive clamp with MAX, so a backwards clock step
   * cannot regress it). Rows this server never drives — CLI-adopted Sessions, subagent
   * rows (their activity is driven through the parent's entry) — keep createdAt.
   */
  lastActiveAt: string;
  createdAt: string;
  /**
   * The Session's own sandbox policy, snapshotted from the server's settings at creation.
   * NULL = a row from before the column: it takes the settings at its next command.
   */
  sandbox?: SandboxSettings | null;
}

/** A stored policy, or null when the column is empty or holds something unreadable. */
function parseSandbox(raw: unknown): SandboxSettings | null {
  if (typeof raw !== "string" || raw === "") return null;
  try {
    const value = JSON.parse(raw) as Partial<SandboxSettings> | null;
    const modes = ["read-only", "workspace-write", "danger-full-access"];
    if (value === null || typeof value !== "object" || !modes.includes(value.mode as string)) {
      return null;
    }
    return {
      mode: value.mode as SandboxSettings["mode"],
      ...(value.network === "none" || value.network === "local" ? { network: value.network } : {}),
      ...(Array.isArray(value.maskPaths)
        ? { maskPaths: value.maskPaths.filter((p): p is string => typeof p === "string") }
        : {}),
      ...(typeof value.writableTemp === "boolean" ? { writableTemp: value.writableTemp } : {}),
    };
  } catch {
    return null;
  }
}

function mapRow(r: Record<string, unknown>): SessionRow {
  return {
    sessionId: r.session_id as string,
    projectId: r.project_id as string,
    agentId: r.agent_id as string,
    provider: r.provider as string,
    modelId: r.model_id as string,
    workspace: r.workspace as string,
    approvalMode: r.approval_mode as ApprovalMode,
    thinkingLevel: (r.thinking_level as ThinkingLevelName | null) ?? null,
    title: (r.title as string | null) ?? null,
    archivedAt: (r.archived_at as string | null) ?? null,
    keptAt: (r.kept_at as string | null) ?? null,
    client: (r.client as "web" | "cli" | "org" | "api" | "workbench" | null) ?? null,
    hasTrace: (r.has_trace as number) === 1,
    // The open-time backfill leaves no NULLs; the coalesce only hardens against a row
    // somehow inserted as NULL (degrades to createdAt instead of surfacing undefined).
    lastActiveAt: (r.last_active_at as string | null) ?? (r.created_at as string),
    createdAt: r.created_at as string,
    sandbox: parseSandbox(r.sandbox),
  };
}

@Component()
export class SessionsRepo implements SessionIndex {
  @Use() private readonly db!: Db;

  private scopedProjectFor(sessionId: string): string | undefined {
    const scope = sessionProjectScope.getStore();
    return scope !== undefined && scope.sessionId === sessionId ? scope.projectId : undefined;
  }

  insert(row: SessionRow): void {
    this.runInsert("INSERT", row);
  }

  /** Idempotent insert: used when Trace directory discovery backfills a row (concurrent listing discovering the same Session no longer triggers a UNIQUE violation). */
  insertOrIgnore(row: SessionRow): void {
    this.runInsert("INSERT OR IGNORE", row);
  }

  /**
   * Allocate the source Session's next persistent fork number and insert its fork atomically.
   * Keeping both writes in one transaction prevents concurrent requests from sharing a number,
   * while retaining `fork_count` on the source means deleting an older fork never reuses it.
   */
  insertFork(sourceSessionId: string, row: SessionRow): SessionRow {
    const scopedProject = this.scopedProjectFor(sourceSessionId);
    const expectedProject = scopedProject ?? row.projectId;
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const source = this.db
        .prepare(
          `UPDATE sessions SET fork_count = fork_count + 1 WHERE session_id = ? AND project_id = ?
           RETURNING title, fork_count`,
        )
        .get(sourceSessionId, expectedProject) as
        { title: string | null; fork_count: number } | undefined;
      if (!source) {
        throw scopedProject !== undefined
          ? missingScopedSession()
          : new Error(`Source Session not found: ${sourceSessionId}`);
      }

      const forkTitle = source.title
        ? `${source.title} (${source.fork_count})`
        : `(${source.fork_count})`;
      const forkRow = { ...row, title: forkTitle };
      this.runInsert("INSERT", forkRow);
      this.db.exec("COMMIT");
      return forkRow;
    } catch (err) {
      this.db.exec("ROLLBACK");
      throw err;
    }
  }

  /**
   * The two inserts' shared column list and binding order (they differ only in conflict
   * handling). `last_active_at` defaults **in SQL** (`COALESCE(?, ?)` over the row's own
   * created_at, bound twice — SQLite forbids referencing a sibling column inside VALUES,
   * and a column added by ALTER TABLE cannot be given a DEFAULT): the column is nullable
   * for legacy reasons, so this is the one place that can guarantee it is never written
   * NULL, whatever a caller passes.
   */
  private runInsert(verb: "INSERT" | "INSERT OR IGNORE", row: SessionRow): void {
    this.db
      .prepare(
        `${verb} INTO sessions (session_id, project_id, agent_id, provider, model_id, workspace, approval_mode, title, client, has_trace, last_active_at, created_at, sandbox, thinking_level)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, COALESCE(?, ?), ?, ?, ?)`,
      )
      .run(
        row.sessionId,
        row.projectId,
        row.agentId,
        row.provider,
        row.modelId,
        row.workspace,
        row.approvalMode,
        row.title,
        row.client ?? null,
        row.hasTrace ? 1 : 0,
        row.lastActiveAt ?? null,
        row.createdAt,
        row.createdAt,
        row.sandbox ? JSON.stringify(row.sandbox) : null,
        row.thinkingLevel ?? null,
      );
  }

  /**
   * Stamp `client = "org"` on the rows an organization's files name, leaving the ones
   * already stamped alone. The reconcile pass calls it with every session the desk ledger
   * and the tickets' `sessions` fields claim, so a row opened before the marker existed
   * carries the organization's provenance from the next pass on — and keeps it when the
   * organization is deleted or company mode is switched off, which is exactly when the
   * organization caches can no longer answer for it. Chunked because the id list is
   * unbounded while SQLite's parameter count is not.
   */
  markOrgClient(sessionIds: readonly string[]): void {
    const stmt = (n: number): string =>
      `UPDATE sessions SET client = 'org' WHERE session_id IN (${Array.from({ length: n }, () => "?").join(", ")}) AND client IS NOT 'org'`;
    for (let i = 0; i < sessionIds.length; i += 400) {
      const chunk = sessionIds.slice(i, i + 400);
      this.db.prepare(stmt(chunk.length)).run(...chunk);
    }
  }

  /** Flip the has_trace cache once a Trace record exists (discovery hydration); idempotent. */
  markHasTrace(sessionId: string): void {
    const projectId = this.scopedProjectFor(sessionId);
    if (projectId !== undefined) {
      this.db
        .prepare("UPDATE sessions SET has_trace = 1 WHERE session_id = ? AND project_id = ?")
        .run(sessionId, projectId);
      return;
    }
    this.db.prepare("UPDATE sessions SET has_trace = 1 WHERE session_id = ?").run(sessionId);
  }

  /**
   * A driven run touched this Session: flip the has_trace cache and advance last_active_at
   * monotonically by parsed instant (canonicalizing imported non-UTC offsets so a later UTC stamp
   * always advances the row, and recording the owning project so a late run completion after
   * deletion never touches a replacement row in another project).
   */
  markDriven(sessionId: string, at: string): void {
    const scopedProject = this.scopedProjectFor(sessionId);
    const current = (
      scopedProject !== undefined
        ? this.db
            .prepare(
              "SELECT project_id, last_active_at FROM sessions WHERE session_id = ? AND project_id = ?",
            )
            .get(sessionId, scopedProject)
        : this.db
            .prepare("SELECT project_id, last_active_at FROM sessions WHERE session_id = ?")
            .get(sessionId)
    ) as { project_id: string; last_active_at: string | null } | undefined;
    if (!current) return;
    const next = advanceLastActive(current.last_active_at, at);
    this.db
      .prepare(
        "UPDATE sessions SET has_trace = 1, last_active_at = ? WHERE session_id = ? AND project_id = ?",
      )
      .run(next, sessionId, current.project_id);
  }

  /** Stamp last_active_at alone (drive's run end); monotonic and project-bound like markDriven. */
  touchLastActive(sessionId: string, at: string): void {
    const expectedProject = this.scopedProjectFor(sessionId);
    const current = (
      expectedProject !== undefined
        ? this.db
            .prepare(
              "SELECT project_id, last_active_at FROM sessions WHERE session_id = ? AND project_id = ?",
            )
            .get(sessionId, expectedProject)
        : this.db
            .prepare("SELECT project_id, last_active_at FROM sessions WHERE session_id = ?")
            .get(sessionId)
    ) as { project_id: string; last_active_at: string | null } | undefined;
    if (!current) return;
    const next = advanceLastActive(current.last_active_at, at);
    this.db
      .prepare("UPDATE sessions SET last_active_at = ? WHERE session_id = ? AND project_id = ?")
      .run(next, sessionId, current.project_id);
  }

  findById(sessionId: string): SessionRow | null {
    const projectId = this.scopedProjectFor(sessionId);
    const r =
      projectId !== undefined
        ? this.db
            .prepare("SELECT * FROM sessions WHERE session_id = ? AND project_id = ?")
            .get(sessionId, projectId)
        : this.db.prepare("SELECT * FROM sessions WHERE session_id = ?").get(sessionId);
    return r ? mapRow(r) : null;
  }

  /**
   * An Agent's rows, newest first (the list order the sidebar shows; served by
   * idx_sessions_agent_created). Never filtered by `client` — every row is listed
   * whichever client created it.
   */
  listByAgent(projectId: string, agentId: string): SessionRow[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM sessions WHERE project_id = ? AND agent_id = ?
         ORDER BY created_at DESC, session_id DESC`,
      )
      .all(projectId, agentId);
    return rows.map(mapRow);
  }

  listByProject(projectId: string): SessionRow[] {
    const rows = this.db.prepare("SELECT * FROM sessions WHERE project_id = ?").all(projectId);
    return rows.map(mapRow);
  }

  /** The Session's original case and punctuation matter; the suffix is literal SQL data. */
  findBySuffix(projectId: string, suffix: string): SessionRow[] {
    return this.db
      .prepare("SELECT * FROM sessions WHERE project_id = ? AND substr(session_id, -length(?)) = ?")
      .all(projectId, suffix, suffix)
      .map(mapRow);
  }

  updateApprovalMode(sessionId: string, mode: ApprovalMode): void {
    const projectId = this.scopedProjectFor(sessionId);
    if (projectId !== undefined) {
      const res = this.db
        .prepare("UPDATE sessions SET approval_mode = ? WHERE session_id = ? AND project_id = ?")
        .run(mode, sessionId, projectId);
      if (Number(res.changes) === 0) throw missingScopedSession();
      return;
    }
    this.db
      .prepare("UPDATE sessions SET approval_mode = ? WHERE session_id = ?")
      .run(mode, sessionId);
  }

  /** Replace the Session's sandbox policy snapshot (applies from its next command). */
  updateSandbox(sessionId: string, sandbox: SandboxSettings): void {
    const raw = JSON.stringify(sandbox);
    const projectId = this.scopedProjectFor(sessionId);
    if (projectId !== undefined) {
      const res = this.db
        .prepare("UPDATE sessions SET sandbox = ? WHERE session_id = ? AND project_id = ?")
        .run(raw, sessionId, projectId);
      if (Number(res.changes) === 0) throw missingScopedSession();
      return;
    }
    this.db.prepare("UPDATE sessions SET sandbox = ? WHERE session_id = ?").run(raw, sessionId);
  }

  /** Pin the session's thinking level (runs without one of their own then use it). */
  updateThinkingLevel(sessionId: string, level: ThinkingLevelName): void {
    const projectId = this.scopedProjectFor(sessionId);
    if (projectId !== undefined) {
      const res = this.db
        .prepare("UPDATE sessions SET thinking_level = ? WHERE session_id = ? AND project_id = ?")
        .run(level, sessionId, projectId);
      if (Number(res.changes) === 0) throw missingScopedSession();
      return;
    }
    this.db
      .prepare("UPDATE sessions SET thinking_level = ? WHERE session_id = ?")
      .run(level, sessionId);
  }

  updateTitle(sessionId: string, title: string): void {
    const projectId = this.scopedProjectFor(sessionId);
    if (projectId !== undefined) {
      const res = this.db
        .prepare("UPDATE sessions SET title = ? WHERE session_id = ? AND project_id = ?")
        .run(title, sessionId, projectId);
      if (Number(res.changes) === 0) throw missingScopedSession();
      return;
    }
    this.db.prepare("UPDATE sessions SET title = ? WHERE session_id = ?").run(title, sessionId);
  }

  /** The session's current model after an in-session switch (or a reconcile against its Trace). */
  updateModel(sessionId: string, provider: string, modelId: string): void {
    const projectId = this.scopedProjectFor(sessionId);
    if (projectId !== undefined) {
      const res = this.db
        .prepare(
          "UPDATE sessions SET provider = ?, model_id = ? WHERE session_id = ? AND project_id = ?",
        )
        .run(provider, modelId, sessionId, projectId);
      if (Number(res.changes) === 0) throw missingScopedSession();
      return;
    }
    this.db
      .prepare("UPDATE sessions SET provider = ?, model_id = ? WHERE session_id = ?")
      .run(provider, modelId, sessionId);
  }

  /**
   * Writes only if the title is still NULL. Subagent-session registration and Trace
   * directory discovery backfill can race on the same row, and both are insert-only:
   * whichever inserts first determines the title. Discovery backfill can only supply NULL,
   * so this method fills the title back in without overwriting an existing one (including
   * a user rename or an already-generated title).
   */
  updateTitleIfNull(sessionId: string, title: string): void {
    const projectId = this.scopedProjectFor(sessionId);
    if (projectId !== undefined) {
      this.db
        .prepare(
          "UPDATE sessions SET title = ? WHERE session_id = ? AND project_id = ? AND title IS NULL",
        )
        .run(title, sessionId, projectId);
      return;
    }
    this.db
      .prepare("UPDATE sessions SET title = ? WHERE session_id = ? AND title IS NULL")
      .run(title, sessionId);
  }

  /**
   * Writes the user's listing decision on these Sessions: `archived` stamps `archived_at` and
   * clears the keep mark, `kept` clears `archived_at` and stamps the keep mark — at most one of
   * the two is ever set. Chunked like markOrgClient, since a batch names up to 500 ids.
   */
  setListing(sessionIds: readonly string[], listing: "archived" | "kept", at: string): void {
    const scope = sessionProjectScope.getStore();
    const set =
      listing === "archived"
        ? "archived_at = ?, kept_at = NULL"
        : "archived_at = NULL, kept_at = ?";
    let changed = 0;
    for (let i = 0; i < sessionIds.length; i += 400) {
      const chunk = sessionIds.slice(i, i + 400);
      if (scope !== undefined && chunk.includes(scope.sessionId)) {
        changed += Number(
          this.db
            .prepare(
              `UPDATE sessions SET ${set} WHERE session_id IN (${chunk.map(() => "?").join(", ")}) AND (session_id != ? OR project_id = ?)`,
            )
            .run(at, ...chunk, scope.sessionId, scope.projectId).changes,
        );
      } else {
        this.db
          .prepare(
            `UPDATE sessions SET ${set} WHERE session_id IN (${chunk.map(() => "?").join(", ")})`,
          )
          .run(at, ...chunk);
      }
    }
    if (
      scope !== undefined &&
      sessionIds.length === 1 &&
      sessionIds[0] === scope.sessionId &&
      changed === 0
    ) {
      throw missingScopedSession();
    }
  }

  /** Self-healing: after rebuilding a broken Session with no Trace, update the primary key to the new id. */
  replaceId(oldSessionId: string, newSessionId: string): void {
    const projectId = this.scopedProjectFor(oldSessionId);
    if (projectId !== undefined) {
      const res = this.db
        .prepare("UPDATE sessions SET session_id = ? WHERE session_id = ? AND project_id = ?")
        .run(newSessionId, oldSessionId, projectId);
      if (Number(res.changes) === 0) throw missingScopedSession();
      return;
    }
    this.db
      .prepare("UPDATE sessions SET session_id = ? WHERE session_id = ?")
      .run(newSessionId, oldSessionId);
  }

  deleteByAgent(projectId: string, agentId: string): void {
    this.db
      .prepare("DELETE FROM sessions WHERE project_id = ? AND agent_id = ?")
      .run(projectId, agentId);
  }

  deleteByProject(projectId: string): void {
    this.db.prepare("DELETE FROM sessions WHERE project_id = ?").run(projectId);
  }

  deleteById(sessionId: string): void {
    const projectId = this.scopedProjectFor(sessionId);
    if (projectId !== undefined) {
      this.db
        .prepare("DELETE FROM sessions WHERE session_id = ? AND project_id = ?")
        .run(sessionId, projectId);
      return;
    }
    this.db.prepare("DELETE FROM sessions WHERE session_id = ?").run(sessionId);
  }
}
