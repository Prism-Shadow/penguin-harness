/**
 * sessions table repo:
 * Session index, approval mode, and auto-generated title; Session-level routes use this to look up project ownership.
 */
import type { ApprovalMode, SessionIndex } from "../session.js";
import { stricterMode } from "../approval-order.js";
import type { ThinkingLevelName } from "@prismshadow/penguin-core/interfaces";
import type { SandboxSettings } from "@prismshadow/penguin-core/plugin";
import { Component, Use } from "@prismshadow/penguin-core/kernel";
import type { Db } from "@prismshadow/penguin-library-db";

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
  /**
   * The mode the Session runs under. For a subagent's (`parentSessionId`) that is what the row
   * stores or its parent's mode, whichever is stricter: the repo reads it so, and stores only the
   * Session's own.
   */
  approvalMode: ApprovalMode;
  /**
   * The Session whose Agent spawned this one as a subagent; NULL on every other Session, and on a
   * subagent's row from before the column (SessionManager.withParent fills it in). Empty: a
   * subagent's whose parent could not be found, which asks. The Session's own id: its parent is
   * gone and a person has given it a mode since, so it goes by its own.
   */
  parentSessionId?: string | null;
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

/** How far up a subagent's parents are followed; a longer chain is no real one, and asks. */
const MAX_PARENTS = 8;

function mapRow(r: Record<string, unknown>, approvalMode: ApprovalMode): SessionRow {
  return {
    sessionId: r.session_id as string,
    projectId: r.project_id as string,
    agentId: r.agent_id as string,
    provider: r.provider as string,
    modelId: r.model_id as string,
    workspace: r.workspace as string,
    approvalMode,
    parentSessionId: (r.parent_session_id as string | null) ?? null,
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

  /**
   * Rows as every reader gets them. The approval mode is resolved here and nowhere else, so no
   * caller can take a subagent's own column (`allow-all` unless someone made it stricter) for the
   * mode it runs under.
   */
  private read(rows: Record<string, unknown>[]): SessionRow[] {
    type Above = { approval_mode: ApprovalMode; parent_session_id: string | null };
    // The Sessions above, each looked up once: most are among the rows themselves.
    const known = new Map(rows.map((r) => [r.session_id as string, r as Above | undefined]));
    const above = (id: string): Above | undefined => {
      if (!known.has(id)) {
        const up = this.db
          .prepare("SELECT approval_mode, parent_session_id FROM sessions WHERE session_id = ?")
          .get(id);
        known.set(id, up as Above | undefined);
      }
      return known.get(id);
    };
    return rows.map((r) => {
      let mode = r.approval_mode as ApprovalMode;
      let id = r.session_id as string;
      let parent = (r.parent_session_id as string | null) ?? null;
      for (let hops = 0; parent !== null && parent !== id; hops++) {
        const up = hops < MAX_PARENTS ? above(parent) : undefined;
        // Nobody is left to say what this Session may do unasked.
        if (up === undefined) return mapRow(r, stricterMode(mode, "always-ask"));
        mode = stricterMode(mode, up.approval_mode);
        [id, parent] = [parent, up.parent_session_id];
      }
      return mapRow(r, mode);
    });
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
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const source = this.db
        .prepare(
          `UPDATE sessions SET fork_count = fork_count + 1 WHERE session_id = ?
           RETURNING title, fork_count`,
        )
        .get(sourceSessionId) as { title: string | null; fork_count: number } | undefined;
      if (!source) throw new Error(`Source Session not found: ${sourceSessionId}`);

      const forkTitle = source.title
        ? `${source.title} (${source.fork_count})`
        : `(${source.fork_count})`;
      const forkRow = { ...row, title: forkTitle };
      this.runInsert("INSERT", forkRow);
      this.db.exec("COMMIT");
      return forkRow;
    } catch (err) {
      try {
        this.db.exec("ROLLBACK");
      } catch {
        // A full disk has SQLite roll back by itself, and then there is nothing to roll back.
      }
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
        `${verb} INTO sessions (session_id, project_id, agent_id, provider, model_id, workspace, approval_mode, title, client, has_trace, last_active_at, created_at, sandbox, thinking_level, parent_session_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, COALESCE(?, ?), ?, ?, ?, ?)`,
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
        row.parentSessionId ?? null,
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
    this.db.prepare("UPDATE sessions SET has_trace = 1 WHERE session_id = ?").run(sessionId);
  }

  /**
   * A driven run touched this Session: flip the has_trace cache and stamp last_active_at in
   * ONE statement (drive's run start — one WAL commit instead of two).
   * `MAX(COALESCE(...))` keeps the stamp monotonic: a backwards clock step (NTP, resume
   * from suspend) leaves the stored value alone rather than regressing the row.
   */
  markDriven(sessionId: string, at: string): void {
    this.db
      .prepare(
        `UPDATE sessions SET has_trace = 1, last_active_at = MAX(COALESCE(last_active_at, ''), ?)
         WHERE session_id = ?`,
      )
      .run(at, sessionId);
  }

  /** Stamp last_active_at alone (drive's run end); monotonic like markDriven. */
  touchLastActive(sessionId: string, at: string): void {
    this.db
      .prepare(
        `UPDATE sessions SET last_active_at = MAX(COALESCE(last_active_at, ''), ?)
         WHERE session_id = ?`,
      )
      .run(at, sessionId);
  }

  findById(sessionId: string): SessionRow | null {
    const r = this.db.prepare("SELECT * FROM sessions WHERE session_id = ?").get(sessionId);
    return r ? this.read([r])[0]! : null;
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
    return this.read(rows);
  }

  listByProject(projectId: string): SessionRow[] {
    const rows = this.db.prepare("SELECT * FROM sessions WHERE project_id = ?").all(projectId);
    return this.read(rows);
  }

  /** The Session's original case and punctuation matter; the suffix is literal SQL data. */
  findBySuffix(projectId: string, suffix: string): SessionRow[] {
    const rows = this.db
      .prepare("SELECT * FROM sessions WHERE project_id = ? AND substr(session_id, -length(?)) = ?")
      .all(projectId, suffix, suffix);
    return this.read(rows);
  }

  /**
   * The Sessions that may have spawned `child`, the likeliest first: of its Project and Workspace,
   * and there when it was created. A run stamps its start and its end, so a Session that was in one
   * then was last active later; those lead, the newest first. A run cut off by a crash left only
   * its start, hence the day's slack, and a Session whose runs are not stamped (a subagent's, or
   * one adopted from its Trace) has only its creation; those follow.
   */
  possibleParents(
    child: SessionRow,
  ): Pick<SessionRow, "projectId" | "agentId" | "sessionId" | "createdAt">[] {
    const rows = this.db
      .prepare(
        `SELECT session_id, agent_id, created_at FROM sessions
         WHERE project_id = ? AND workspace = ? AND session_id <> ?
           AND julianday(created_at) <= julianday(?)
           AND (last_active_at IS NULL OR last_active_at = created_at
                OR julianday(last_active_at) >= julianday(?) - 1)
         ORDER BY julianday(last_active_at) >= julianday(?) DESC, created_at DESC`,
      )
      .all(
        child.projectId,
        child.workspace,
        child.sessionId,
        child.createdAt,
        child.createdAt,
        child.createdAt,
      ) as { session_id: string; agent_id: string; created_at: string }[];
    return rows.map((r) => ({
      projectId: child.projectId,
      agentId: r.agent_id,
      sessionId: r.session_id,
      createdAt: r.created_at,
    }));
  }

  /** Records a subagent's parent (see SessionRow.parentSessionId for the empty id and its own). */
  updateParent(sessionId: string, parentSessionId: string): void {
    this.db
      .prepare("UPDATE sessions SET parent_session_id = ? WHERE session_id = ?")
      .run(parentSessionId, sessionId);
  }

  updateApprovalMode(sessionId: string, mode: ApprovalMode): void {
    this.db
      .prepare("UPDATE sessions SET approval_mode = ? WHERE session_id = ?")
      .run(mode, sessionId);
  }

  /** Replace the Session's sandbox policy snapshot (applies from its next command). */
  updateSandbox(sessionId: string, sandbox: SandboxSettings): void {
    this.db
      .prepare("UPDATE sessions SET sandbox = ? WHERE session_id = ?")
      .run(JSON.stringify(sandbox), sessionId);
  }

  /** Pin the session's thinking level (runs without one of their own then use it). */
  updateThinkingLevel(sessionId: string, level: ThinkingLevelName): void {
    this.db
      .prepare("UPDATE sessions SET thinking_level = ? WHERE session_id = ?")
      .run(level, sessionId);
  }

  updateTitle(sessionId: string, title: string): void {
    this.db.prepare("UPDATE sessions SET title = ? WHERE session_id = ?").run(title, sessionId);
  }

  /** The session's current model after an in-session switch (or a reconcile against its Trace). */
  updateModel(sessionId: string, provider: string, modelId: string): void {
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
    const set =
      listing === "archived"
        ? "archived_at = ?, kept_at = NULL"
        : "archived_at = NULL, kept_at = ?";
    for (let i = 0; i < sessionIds.length; i += 400) {
      const chunk = sessionIds.slice(i, i + 400);
      this.db
        .prepare(
          `UPDATE sessions SET ${set} WHERE session_id IN (${chunk.map(() => "?").join(", ")})`,
        )
        .run(at, ...chunk);
    }
  }

  /** Self-healing: after rebuilding a broken Session with no Trace, update the primary key to the new id. */
  replaceId(oldSessionId: string, newSessionId: string): void {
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
    this.db.prepare("DELETE FROM sessions WHERE session_id = ?").run(sessionId);
  }
}
