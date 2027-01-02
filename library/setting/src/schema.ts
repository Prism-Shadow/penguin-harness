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
