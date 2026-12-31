/** Usage telemetry and server error capture tables contributed to `DbModule.schemas`. */
import { Bind, Component } from "@prismshadow/penguin-core/kernel";
import {
  AddColumn,
  CreateIndex,
  CreateTable,
  DropIndex,
  type DbSchema,
} from "@prismshadow/penguin-library-db";

export const OBSERVABILITY_SCHEMA: DbSchema = [
  new CreateTable(`
CREATE TABLE IF NOT EXISTS usage_records (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  ts                TEXT NOT NULL,
  date              TEXT NOT NULL,            -- local date yyyy-mm-dd (aggregation key; same convention as Trace date directories)
  project_id        TEXT NOT NULL,
  agent_id          TEXT NOT NULL,
  session_id        TEXT NOT NULL,            -- top-level Session (child-session usage counts toward its main Session)
  origin_session_id TEXT,                     -- immediate source child Session (last of the origin chain); NULL=main session
  provider          TEXT NOT NULL,            -- provider group: paired with model_id as the attribution key; always GROUP BY provider, model_id
  model_id          TEXT NOT NULL,            -- upstream model id (paired with provider; same model_id across providers aggregates separately)
  cache_read        INTEGER NOT NULL,
  cache_write       INTEGER NOT NULL,
  output            INTEGER NOT NULL,
  total             INTEGER NOT NULL,         -- from token_usage.request (one row per Request)
  status            TEXT NOT NULL DEFAULT 'completed', -- request outcome: completed=success (with tokens); others=failure (0 tokens, for success rate)
  purpose           TEXT,
  modalities        TEXT
);`),
  new AddColumn("ALTER TABLE usage_records ADD COLUMN purpose TEXT;"),
  new AddColumn("ALTER TABLE usage_records ADD COLUMN modalities TEXT;"),
  new CreateIndex(
    `CREATE INDEX IF NOT EXISTS idx_usage_project_date ON usage_records(project_id, date);`,
  ),
  new CreateIndex(
    `CREATE INDEX IF NOT EXISTS idx_usage_session_ts ON usage_records(session_id, ts);`,
  ),
  new DropIndex("DROP INDEX IF EXISTS idx_usage_session;"),
  new CreateTable(`
CREATE TABLE IF NOT EXISTS error_records (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  ts         TEXT NOT NULL,
  date       TEXT NOT NULL,            -- local date yyyy-mm-dd (same convention as usage_records)
  project_id TEXT,                     -- nullable: sign-in/registration and process-level errors have no Project context
  agent_id   TEXT,
  session_id TEXT,
  source     TEXT NOT NULL,
  kind       TEXT NOT NULL,            -- expected (HttpError, business 4xx) | unexpected (500/runtime)
  code       TEXT NOT NULL,
  status     INTEGER,                  -- HTTP status code; NULL for non-HTTP sources
  message    TEXT NOT NULL             -- truncated to 500 chars (no stack stored: stacks go to logs only)
);`),
  new CreateIndex(
    `CREATE INDEX IF NOT EXISTS idx_error_project_date ON error_records(project_id, date);`,
  ),
];

@Component({
  contributes: {
    "DbModule.schemas": [{ id: "observability.schema" }],
  },
})
export class ObservabilitySchema {
  @Bind("observability.schema") readonly schema: DbSchema = OBSERVABILITY_SCHEMA;
}
