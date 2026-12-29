/** Derived Trace shard and session metadata cache tables contributed to `DbModule.schemas`. */
import { Bind, Component } from "@prismshadow/penguin-core/kernel";
import {
  AddColumn,
  CreateIndex,
  CreateTable,
  type DbSchema,
} from "@prismshadow/penguin-library-db";

export const TRACE_SCHEMA: DbSchema = [
  new CreateTable(`
CREATE TABLE IF NOT EXISTS trace_files (
  project_id TEXT NOT NULL,
  agent_id   TEXT NOT NULL,
  session_id TEXT NOT NULL,
  file_index INTEGER NOT NULL,               -- shard index NNN of <session_id>_NNN.jsonl
  date       TEXT NOT NULL,                  -- date directory name (local yyyy-mm-dd)
  size_bytes INTEGER NOT NULL,               -- last observed size
  page_stats TEXT,                           -- cached message-window scan state at this shard's END
  marks      TEXT,                           -- cached places a history read can start from inside this shard (trace-marks.ts JSON); NULL = none yet, checked against the file when used
  PRIMARY KEY (project_id, agent_id, session_id, file_index)
);`),
  new AddColumn("ALTER TABLE trace_files ADD COLUMN page_stats TEXT;"),
  new AddColumn("ALTER TABLE trace_files ADD COLUMN marks TEXT;"),
  new CreateIndex(
    `CREATE INDEX IF NOT EXISTS idx_trace_files_agent_date ON trace_files(project_id, agent_id, date);`,
  ),
  new CreateIndex(`CREATE INDEX IF NOT EXISTS idx_trace_files_session ON trace_files(session_id);`),
  new CreateTable(`
CREATE TABLE IF NOT EXISTS trace_sessions (
  session_id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  agent_id   TEXT NOT NULL,
  source     TEXT,
  workspace  TEXT NOT NULL DEFAULT '',
  title      TEXT,
  provider   TEXT,
  model_id   TEXT,
  first_ts   TEXT,
  meta_read  INTEGER NOT NULL DEFAULT 0
);`),
  new CreateIndex(
    `CREATE INDEX IF NOT EXISTS idx_trace_sessions_agent ON trace_sessions(project_id, agent_id);`,
  ),
];

@Component({
  contributes: {
    "DbModule.schemas": [{ id: "trace.schema" }],
  },
})
export class TraceSchema {
  @Bind("trace.schema") readonly schema: DbSchema = TRACE_SCHEMA;
}
