import type { DatabaseSync } from "node:sqlite";
import type { Migration } from "../migration.js";
import { SCOPE_TABLES_DDL } from "../../schema-scope.js";

const has = (db: DatabaseSync, table: string): boolean =>
  db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(table) !==
  undefined;
const hasRows = (db: DatabaseSync, table: string): boolean =>
  has(db, table) && db.prepare(`SELECT 1 FROM ${table} LIMIT 1`).get() !== undefined;

/** [legacyTable, targetTable, columns (with 'scope_id' mapped from d.target_id), insertOrIgnore] */
const DIRECT_BACKFILLS: ReadonlyArray<readonly [string, string, readonly string[], boolean]> = [
  [
    "agent_api",
    "scope_agent_api",
    [
      "scope_id",
      "agent_id",
      "enabled",
      "open",
      "approval_mode",
      "provider",
      "model_id",
      "thinking_level",
      "workspace",
      "max_concurrent_runs",
      "updated_at",
    ],
    true,
  ],
  [
    "agent_api_keys",
    "scope_agent_api_keys",
    [
      "key_id",
      "scope_id",
      "agent_id",
      "token_hash",
      "prefix",
      "name",
      "created_by",
      "created_at",
      "last_used_at",
    ],
    true,
  ],
  [
    "usage_records",
    "scope_usage_records",
    [
      "ts",
      "date",
      "scope_id",
      "agent_id",
      "session_id",
      "origin_session_id",
      "provider",
      "model_id",
      "cache_read",
      "cache_write",
      "output",
      "total",
      "status",
      "purpose",
    ],
    false,
  ],
  [
    "schedule_state",
    "scope_schedule_state",
    [
      "scope_id",
      "agent_id",
      "name",
      "creator_user_id",
      "start_at_ms",
      "def_hash",
      "last_slot_ms",
      "last_fired_at",
      "fired_once",
      "missed",
      "invalid_reason",
    ],
    true,
  ],
  [
    "trace_files",
    "scope_trace_files",
    ["scope_id", "agent_id", "session_id", "file_index", "date", "size_bytes", "page_stats"],
    true,
  ],
  [
    "trace_sessions",
    "scope_trace_sessions",
    [
      "session_id",
      "scope_id",
      "agent_id",
      "source",
      "workspace",
      "title",
      "provider",
      "model_id",
      "first_ts",
      "meta_read",
    ],
    true,
  ],
  [
    "sessions",
    "scope_sessions",
    [
      "session_id",
      "scope_id",
      "agent_id",
      "provider",
      "model_id",
      "workspace",
      "approval_mode",
      "thinking_level",
      "title",
      "archived_at",
      "kept_at",
      "client",
      "has_trace",
      "fork_count",
      "sandbox",
      "last_active_at",
      "created_at",
    ],
    true,
  ],
  [
    "org_sessions",
    "scope_org_sessions",
    ["session_id", "scope_id", "org_id", "agent_id", "current", "trigger_hop"],
    true,
  ],
  [
    "org_ticket_sessions",
    "scope_org_ticket_sessions",
    ["scope_id", "org_id", "ticket_id", "session_id", "agent_id", "trigger_hop"],
    true,
  ],
  [
    "org_calendar_state",
    "scope_org_calendar_state",
    [
      "scope_id",
      "org_id",
      "agent_id",
      "name",
      "start_at_ms",
      "def_hash",
      "last_slot_ms",
      "last_fired_at",
      "fired_once",
      "missed",
      "invalid_reason",
      "last_outcome",
    ],
    true,
  ],
  [
    "org_ticket_state",
    "scope_org_ticket_state",
    ["scope_id", "org_id", "ticket_id", "status", "owner", "blocked", "blocked_by"],
    true,
  ],
  [
    "org_channel_state",
    "scope_org_channel_state",
    ["scope_id", "org_id", "channel_id", "date", "offset_bytes"],
    true,
  ],
  [
    "org_channel_reads",
    "scope_org_channel_reads",
    ["scope_id", "org_id", "channel_id", "user_id", "last_read_id"],
    true,
  ],
  [
    "org_budget_state",
    "scope_org_budget_state",
    ["scope_id", "org_id", "agent_id", "period", "warned_at", "paused_at"],
    true,
  ],
  [
    "org_desk_notices",
    "scope_org_desk_notices",
    ["scope_id", "org_id", "agent_id", "ticket_id", "change", "at"],
    false,
  ],
];

const ALL_TARGET_TABLES = [
  ...DIRECT_BACKFILLS.map(([, target]) => target),
  "scope_user_drafts",
  "scope_error_records",
];

export const scopeTables: Migration = {
  name: "2026-12-03-scope-tables",
  swapSafe: true,
  up(db) {
    const populated = new Set(ALL_TARGET_TABLES.filter((t) => hasRows(db, t)));
    db.exec(SCOPE_TABLES_DDL);

    for (const [legacy, target, cols, orIgnore] of DIRECT_BACKFILLS) {
      if (populated.has(target) || !has(db, legacy)) continue;
      const selectCols = cols
        .map((c) => (c === "scope_id" ? "d.target_id" : `src.${c}`))
        .join(", ");
      db.exec(`
        INSERT ${orIgnore ? "OR IGNORE " : ""}INTO ${target} (${cols.join(", ")})
        SELECT ${selectCols}
        FROM ${legacy} src JOIN scope_dentries d ON d.kind = 'project' AND d.slug = src.project_id;
      `);
    }

    if (!populated.has("scope_user_drafts") && has(db, "user_drafts")) {
      db.exec(`
        INSERT OR IGNORE INTO scope_user_drafts (user_id, draft_key, session_id, scope_id, value_json, updated_at)
        SELECT u.user_id, u.draft_key, u.session_id, d.target_id, u.value_json, u.updated_at
        FROM user_drafts u
        LEFT JOIN sessions s ON s.session_id = u.session_id
        LEFT JOIN scope_dentries d ON d.kind = 'project' AND d.slug = COALESCE(u.project_id, s.project_id);
      `);
    }

    if (!populated.has("scope_error_records") && has(db, "error_records")) {
      db.exec(`
        INSERT INTO scope_error_records (
          ts, date, scope_id, agent_id, session_id, source, kind, code, status, message
        )
        SELECT e.ts, e.date, d.target_id, e.agent_id, e.session_id, e.source, e.kind, e.code, e.status, e.message
        FROM error_records e
        LEFT JOIN scope_dentries d ON d.kind = 'project' AND d.slug = e.project_id
        WHERE e.project_id IS NULL OR d.target_id IS NOT NULL;
      `);
    }
  },
  down(db) {
    db.exec(
      [...ALL_TARGET_TABLES]
        .reverse()
        .map((t) => `DROP TABLE IF EXISTS ${t};`)
        .join("\n"),
    );
  },
};
