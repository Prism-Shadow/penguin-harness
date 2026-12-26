/** Per-Agent public API settings and minted API key tables contributed to `DbModule.schemas`. */
import { Bind, Component } from "@prismshadow/penguin-core/kernel";
import {
  AddColumn,
  CreateIndex,
  CreateTable,
  type DbSchema,
} from "@prismshadow/penguin-library-db";

export const AGENT_API_SCHEMA: DbSchema = [
  new CreateTable(`
CREATE TABLE IF NOT EXISTS agent_api (
  project_id    TEXT NOT NULL,
  agent_id      TEXT NOT NULL,
  enabled       INTEGER NOT NULL DEFAULT 0,
  open          INTEGER NOT NULL DEFAULT 0,
  approval_mode TEXT NOT NULL DEFAULT 'allow-all',
  provider      TEXT,
  model_id      TEXT,
  thinking_level TEXT,
  workspace     TEXT,
  max_concurrent_runs INTEGER NOT NULL DEFAULT 4,
  updated_at    TEXT NOT NULL,
  PRIMARY KEY (project_id, agent_id)
);`),
  new AddColumn("ALTER TABLE agent_api ADD COLUMN provider TEXT;"),
  new AddColumn("ALTER TABLE agent_api ADD COLUMN model_id TEXT;"),
  new AddColumn("ALTER TABLE agent_api ADD COLUMN thinking_level TEXT;"),
  new AddColumn("ALTER TABLE agent_api ADD COLUMN workspace TEXT;"),
  new AddColumn("ALTER TABLE agent_api ADD COLUMN max_concurrent_runs INTEGER NOT NULL DEFAULT 4;"),
  new CreateTable(`
CREATE TABLE IF NOT EXISTS agent_api_keys (
  key_id       TEXT PRIMARY KEY,
  project_id   TEXT NOT NULL,
  agent_id     TEXT NOT NULL,
  token_hash   TEXT NOT NULL UNIQUE,
  prefix       TEXT NOT NULL,
  name         TEXT NOT NULL,
  created_by   TEXT NOT NULL REFERENCES users(user_id),
  created_at   TEXT NOT NULL,
  last_used_at TEXT
);`),
  new CreateIndex(
    `CREATE INDEX IF NOT EXISTS idx_agent_api_keys_agent ON agent_api_keys(project_id, agent_id);`,
  ),
];

@Component({
  contributes: {
    "DbModule.schemas": [{ id: "agent-api.schema" }],
  },
})
export class AgentApiSchema {
  @Bind("agent-api.schema") readonly schema: DbSchema = AGENT_API_SCHEMA;
}
