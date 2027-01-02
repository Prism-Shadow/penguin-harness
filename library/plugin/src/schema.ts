/** Plugin module governance tables contributed to `DbModule.schemas`. */
import { Bind, Component } from "@prismshadow/penguin-core/kernel";
import { CreateTable, type DbSchema } from "@prismshadow/penguin-library-db";

export const PLUGIN_SCHEMA: DbSchema = [
  new CreateTable(`
CREATE TABLE IF NOT EXISTS plugin_module_requests (
  package      TEXT PRIMARY KEY,              -- npm package name, as a plugin table lists it
  plugin       TEXT NOT NULL,                 -- the library plugin's name, for display
  project_id   TEXT REFERENCES projects(project_id) ON DELETE SET NULL, -- whose table lists it, or will; NULL once that Project is gone, and for a preinstalled module (every Project's)
  agent_id     TEXT,                          -- the Agent whose install asked first; display only
  requested_by TEXT NOT NULL,                 -- user id; '' when no person was behind it (company mode's reconcile, a preinstall's one-time listing)
  requested_at TEXT NOT NULL,
  decision     TEXT,                          -- NULL pending | 'enabled' | 'declined'
  decided_by   TEXT,                          -- equals requested_by when nobody else had to decide
  decided_at   TEXT,
  via          TEXT                           -- how it was enabled: 'builtin' | 'admin' | 'approval'; NULL while pending or declined
);`),
  new CreateTable(`
CREATE TABLE IF NOT EXISTS plugin_module_preinstalls (
  package    TEXT NOT NULL,                   -- npm package name, as a plugin table lists it
  project_id TEXT NOT NULL,                   -- the Project directory's id; no foreign key: a directory the CLI made has no row yet
  listed_at  TEXT NOT NULL,                   -- when this server handled the pair
  PRIMARY KEY (package, project_id)
);`),
];

@Component({
  contributes: {
    "DbModule.schemas": [{ id: "plugin.schema" }],
  },
})
export class PluginSchema {
  @Bind("plugin.schema") readonly schema: DbSchema = PLUGIN_SCHEMA;
}
