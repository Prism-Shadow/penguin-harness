/**
 * The absolute paths web.db stores, rewritten when the layout migration moves a folder of the
 * data root (core's state/layout-migration/, PRFC-0034): by prefix only, so a path under the old
 * folder gets the same place under the new one and a user's path outside the data root is left
 * exactly as it was. All of it in one transaction:
 *
 *   sessions.workspace         a Session's Workspace (temporary ones live inside the Project)
 *   sessions.sandbox           the Session's sandbox snapshot: its `maskPaths`
 *   agent_api.workspace        the Workspace an Agent API run is given
 *   trace_sessions.workspace   the Trace cache's copy of a Session's Workspace, kept in line
 *                              with `sessions` (re-reading the Traces would bring the old paths
 *                              back: Traces are never rewritten)
 *   server_settings            the sandbox settings (`plugin-config:sandbox`): their `maskPaths`
 *   user_drafts.value_json     a draft's `workspace`
 *
 * A table or column an older schema lacks is skipped: the platform may run this over a web.db
 * its runtime opened before the table existed.
 *
 * This is web.db's half of the registry of recorded absolute paths (core's `state/root-paths/`
 * holds the files' half), here beside the schema so every reader shares it: the layout migration
 * (packages/server's `layout/`), the restore from a backup (PRFC-0049, packages/server's
 * `restore/`), which rewrites the same columns from another computer's spelling through
 * {@link rewriteWebDbPathsWith}, and the backup plugin, which lists the Workspaces they name. A
 * new column that records an absolute path is added here once. It is not removed with the layout
 * migration at 1.0.
 */
import type { DatabaseSync } from "node:sqlite";
// Core's `./backup` subpath, not its barrel: a plugin that bundles this file takes a few modules.
import { movedPath, type PathMove } from "@prismshadow/penguin-core/backup";

function hasColumn(db: DatabaseSync, table: string, column: string): boolean {
  const rows = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
  return rows.some((row) => row.name === column);
}

/** A recorded path's new place, or null when it did not move. */
type MapPath = (recorded: string) => string | null;

/** Rewrites a text column holding one path. */
function rewriteColumn(db: DatabaseSync, table: string, column: string, map: MapPath): void {
  if (!hasColumn(db, table, column)) return;
  const update = db.prepare(`UPDATE ${table} SET ${column} = ? WHERE rowid = ?`);
  const rows = db
    .prepare(`SELECT rowid AS id, ${column} AS value FROM ${table} WHERE ${column} IS NOT NULL`)
    .all() as { id: number; value: unknown }[];
  for (const row of rows) {
    if (typeof row.value !== "string") continue;
    const next = map(row.value);
    if (next !== null) update.run(next, row.id);
  }
}

/** Rewrites a JSON text column through `edit`, which answers the document changed or null. */
function rewriteJsonColumn(
  db: DatabaseSync,
  table: string,
  column: string,
  where: string,
  edit: (doc: Record<string, unknown>) => Record<string, unknown> | null,
): void {
  if (!hasColumn(db, table, column)) return;
  const update = db.prepare(`UPDATE ${table} SET ${column} = ? WHERE rowid = ?`);
  const rows = db
    .prepare(`SELECT rowid AS id, ${column} AS value FROM ${table} WHERE ${where}`)
    .all() as { id: number; value: unknown }[];
  for (const row of rows) {
    if (typeof row.value !== "string") continue;
    let doc: unknown;
    try {
      doc = JSON.parse(row.value);
    } catch {
      continue;
    }
    if (doc === null || typeof doc !== "object" || Array.isArray(doc)) continue;
    const next = edit(doc as Record<string, unknown>);
    if (next !== null) update.run(JSON.stringify(next), row.id);
  }
}

/** The document with its `maskPaths` moved, or null when none of them moved. */
function movedMasks(map: MapPath) {
  return (doc: Record<string, unknown>): Record<string, unknown> | null => {
    const masks = doc.maskPaths;
    if (!Array.isArray(masks)) return null;
    let changed = false;
    const next = masks.map((p: unknown) => {
      const moved = typeof p === "string" ? map(p) : null;
      if (moved === null) return p;
      changed = true;
      return moved;
    });
    return changed ? { ...doc, maskPaths: next } : null;
  };
}

/** The document with its `workspace` moved, or null when it did not move. */
function movedWorkspace(map: MapPath) {
  return (doc: Record<string, unknown>): Record<string, unknown> | null => {
    const moved = typeof doc.workspace === "string" ? map(doc.workspace) : null;
    return moved === null ? null : { ...doc, workspace: moved };
  };
}

/**
 * Rewrites every path web.db stores through `map`, inside the caller's transaction: the restore
 * runs it with the rest of its database work.
 */
export function rewriteWebDbPathsWith(db: DatabaseSync, map: MapPath): void {
  rewriteColumn(db, "sessions", "workspace", map);
  rewriteColumn(db, "agent_api", "workspace", map);
  rewriteColumn(db, "trace_sessions", "workspace", map);
  rewriteJsonColumn(db, "sessions", "sandbox", "sandbox IS NOT NULL", movedMasks(map));
  rewriteJsonColumn(
    db,
    "server_settings",
    "value",
    "key = 'plugin-config:sandbox'",
    movedMasks(map),
  );
  rewriteJsonColumn(db, "user_drafts", "value_json", "1 = 1", movedWorkspace(map));
}

/**
 * The Workspaces web.db records — Sessions', the Agent API's, drafts' — read without changing
 * anything (the backup lists the ones outside its data root). The sandbox's masked paths are not
 * Workspaces and are left out here; the rewrite above still moves them.
 */
export function recordedWebDbWorkspaces(db: DatabaseSync): string[] {
  const seen = new Set<string>();
  const column = (table: string, col: string) => {
    if (!hasColumn(db, table, col)) return;
    for (const row of db
      .prepare(`SELECT DISTINCT ${col} AS value FROM ${table} WHERE ${col} IS NOT NULL`)
      .all() as { value: unknown }[]) {
      if (typeof row.value === "string" && row.value !== "") seen.add(row.value);
    }
  };
  column("sessions", "workspace");
  column("agent_api", "workspace");
  column("trace_sessions", "workspace");
  if (hasColumn(db, "user_drafts", "value_json")) {
    for (const row of db.prepare("SELECT value_json AS value FROM user_drafts").all() as {
      value: unknown;
    }[]) {
      try {
        const doc = typeof row.value === "string" ? (JSON.parse(row.value) as unknown) : null;
        const ws = (doc as { workspace?: unknown } | null)?.workspace;
        if (typeof ws === "string" && ws !== "") seen.add(ws);
      } catch {
        // Not a document: it names no Workspace.
      }
    }
  }
  return [...seen];
}

/** Rewrites every path web.db stores under a move's `from`, in one transaction. */
export function rewriteWebDbPaths(db: DatabaseSync, moves: readonly PathMove[]): void {
  if (moves.length === 0) return;
  db.exec("BEGIN IMMEDIATE");
  try {
    rewriteWebDbPathsWith(db, (p) => movedPath(p, moves));
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}
