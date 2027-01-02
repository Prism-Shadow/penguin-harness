/** Workspace-domain tables contributed to `DbModule.schemas` without depending on `Db`. */
import { Bind, Component } from "@prismshadow/penguin-core/kernel";
import { CreateIndex, CreateTable, type DbSchema } from "@prismshadow/penguin-library-db";

export const WORKSPACE_SCHEMA: DbSchema = [
  new CreateTable(`
CREATE TABLE IF NOT EXISTS user_drafts (
  user_id    TEXT NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  draft_key  TEXT NOT NULL,                   -- <kind>:<id> (drafts.ts DRAFT_KINDS)
  session_id TEXT,                            -- the Session the key names (session / a2ui kinds); NULL otherwise
  project_id TEXT,                            -- the Project the key names (chat / parked / org / channel kinds); NULL otherwise
  value_json TEXT NOT NULL,                   -- the draft as the Web App wrote it
  updated_at TEXT NOT NULL,                   -- last write (ISO); the oldest go first when the user's bound is exceeded
  PRIMARY KEY (user_id, draft_key)
);`),
  new CreateIndex(`CREATE INDEX IF NOT EXISTS idx_user_drafts_session ON user_drafts(session_id);`),
  new CreateIndex(`CREATE INDEX IF NOT EXISTS idx_user_drafts_project ON user_drafts(project_id);`),
];

@Component({
  contributes: {
    "DbModule.schemas": [{ id: "workspace.schema" }],
  },
})
export class WorkspaceSchema {
  @Bind("workspace.schema") readonly schema: DbSchema = WORKSPACE_SCHEMA;
}
