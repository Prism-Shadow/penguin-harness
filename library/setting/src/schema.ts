/** Settings and server bookkeeping tables contributed to `DbModule.schemas`. */
import { Bind, Component } from "@prismshadow/penguin-core/kernel";
import { CreateTable, type DbSchema } from "@prismshadow/penguin-library-db";

export const SETTINGS_SCHEMA: DbSchema = [
  new CreateTable(`
CREATE TABLE IF NOT EXISTS ui_prefs (
  user_id    TEXT PRIMARY KEY REFERENCES users(user_id) ON DELETE CASCADE,
  prefs_json TEXT NOT NULL                    -- {theme?, lastProjectId?, ...} free-form JSON
);`),
  new CreateTable(`
CREATE TABLE IF NOT EXISTS user_background_images (
  user_id    TEXT PRIMARY KEY REFERENCES users(user_id) ON DELETE CASCADE,
  image      TEXT NOT NULL,                   -- data URL (image/png|jpeg|webp, <= BACKGROUND_IMAGE_MAX_CHARS characters)
  image_id   TEXT NOT NULL,                   -- content hash; mirrored into ui_prefs.backgroundImageId so a browser fetches the image only when it changed
  updated_at TEXT NOT NULL
);`),
  new CreateTable(`
CREATE TABLE IF NOT EXISTS server_settings (
  key   TEXT PRIMARY KEY,                     -- setting name, e.g. 'proxy_for_app'
  value TEXT NOT NULL                         -- JSON-encoded value; an absent row means the setting's built-in default
);`),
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
  new CreateTable(`
CREATE TABLE IF NOT EXISTS project_data_migrations (
  name        TEXT NOT NULL,                  -- the migration, e.g. '2026-11-26-rsi-workbench'
  project_id  TEXT NOT NULL,                  -- the Project directory's id; no foreign key: a directory the CLI made has no row yet
  begun_at    TEXT NOT NULL,                  -- when this server first started it for the Project
  finished_at TEXT,                           -- NULL until it is done
  PRIMARY KEY (name, project_id)
);`),
];

@Component({
  contributes: {
    "DbModule.schemas": [{ id: "setting.schema" }],
  },
})
export class SettingsSchema {
  @Bind("setting.schema") readonly schema: DbSchema = SETTINGS_SCHEMA;
}
