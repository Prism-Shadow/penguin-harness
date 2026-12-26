/** Company-mode derived caches and channel read-cursor tables contributed to `DbModule.schemas`. */
import { Bind, Component } from "@prismshadow/penguin-core/kernel";
import { CreateIndex, CreateTable, type DbSchema } from "@prismshadow/penguin-library-db";

export const ORGANIZATION_SCHEMA: DbSchema = [
  new CreateTable(`
CREATE TABLE IF NOT EXISTS org_sessions (
  session_id  TEXT PRIMARY KEY,
  project_id  TEXT NOT NULL,
  org_id      TEXT NOT NULL,
  agent_id    TEXT NOT NULL,
  current     INTEGER NOT NULL DEFAULT 1,
  trigger_hop INTEGER NOT NULL DEFAULT 0
);`),
  new CreateIndex(
    `CREATE INDEX IF NOT EXISTS idx_org_sessions_org ON org_sessions(project_id, org_id);`,
  ),
  new CreateTable(`
CREATE TABLE IF NOT EXISTS org_ticket_sessions (
  project_id  TEXT NOT NULL,
  org_id      TEXT NOT NULL,
  ticket_id   TEXT NOT NULL,
  session_id  TEXT NOT NULL,
  agent_id    TEXT NOT NULL,
  trigger_hop INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (project_id, org_id, ticket_id, session_id)
);`),
  new CreateIndex(
    `CREATE INDEX IF NOT EXISTS idx_org_ticket_sessions_session ON org_ticket_sessions(session_id);`,
  ),
  new CreateTable(`
CREATE TABLE IF NOT EXISTS org_calendar_state (
  project_id     TEXT NOT NULL,
  org_id         TEXT NOT NULL,
  agent_id       TEXT NOT NULL,
  name           TEXT NOT NULL,
  start_at_ms    INTEGER NOT NULL,
  def_hash       TEXT NOT NULL,
  last_slot_ms   INTEGER,
  last_fired_at  TEXT,
  fired_once     INTEGER NOT NULL DEFAULT 0,
  missed         INTEGER NOT NULL DEFAULT 0,
  invalid_reason TEXT,
  last_outcome   TEXT,
  PRIMARY KEY (project_id, org_id, agent_id, name)
);`),
  new CreateTable(`
CREATE TABLE IF NOT EXISTS org_ticket_state (
  project_id  TEXT NOT NULL,
  org_id      TEXT NOT NULL,
  ticket_id   TEXT NOT NULL,
  status      TEXT NOT NULL,
  owner       TEXT NOT NULL DEFAULT '',
  blocked     TEXT NOT NULL DEFAULT '',
  blocked_by  TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (project_id, org_id, ticket_id)
);`),
  new CreateTable(`
CREATE TABLE IF NOT EXISTS org_channel_state (
  project_id   TEXT NOT NULL,
  org_id       TEXT NOT NULL,
  channel_id   TEXT NOT NULL,
  date         TEXT NOT NULL,
  offset_bytes INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (project_id, org_id, channel_id, date)
);`),
  new CreateTable(`
CREATE TABLE IF NOT EXISTS org_channel_reads (
  project_id   TEXT NOT NULL,
  org_id       TEXT NOT NULL,
  channel_id   TEXT NOT NULL,
  user_id      TEXT NOT NULL,
  last_read_id TEXT NOT NULL,
  PRIMARY KEY (project_id, org_id, channel_id, user_id)
);`),
  new CreateTable(`
CREATE TABLE IF NOT EXISTS org_budget_state (
  project_id TEXT NOT NULL,
  org_id     TEXT NOT NULL,
  agent_id   TEXT NOT NULL,
  period     TEXT NOT NULL,
  warned_at  TEXT,
  paused_at  TEXT,
  PRIMARY KEY (project_id, org_id, agent_id, period)
);`),
  new CreateTable(`
CREATE TABLE IF NOT EXISTS org_desk_notices (
  seq        INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id TEXT NOT NULL,
  org_id     TEXT NOT NULL,
  agent_id   TEXT NOT NULL,
  ticket_id  TEXT NOT NULL,
  change     TEXT NOT NULL,
  at         TEXT NOT NULL
);`),
  new CreateIndex(
    `CREATE INDEX IF NOT EXISTS idx_org_desk_notices_agent ON org_desk_notices(project_id, org_id, agent_id);`,
  ),
];

@Component({
  contributes: {
    "DbModule.schemas": [{ id: "organization.schema" }],
  },
})
export class OrganizationSchema {
  @Bind("organization.schema") readonly schema: DbSchema = ORGANIZATION_SCHEMA;
}
