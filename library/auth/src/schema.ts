/** Auth and account-data tables contributed to `DbModule.schemas` without depending on `Db`. */
import { Bind, Component } from "@prismshadow/penguin-core/kernel";
import {
  AddColumn,
  CreateIndex,
  CreateTable,
  type DbSchema,
} from "@prismshadow/penguin-library-db";

export const AUTH_SCHEMA: DbSchema = [
  new CreateTable(`
CREATE TABLE IF NOT EXISTS users (
  user_id             TEXT PRIMARY KEY,            -- semantic id doubles as login name: ^[a-z][a-z0-9_-]{1,31}$
  password_hash       TEXT NOT NULL,               -- scrypt$N$r$p$salt$hash(base64)
  is_admin            INTEGER NOT NULL DEFAULT 0,  -- 1 for the built-in admin (seeded at startup)
  password_is_initial INTEGER NOT NULL DEFAULT 0,  -- 1=initial password (seeded/admin-set); cleared once the user changes it
  display_name        TEXT,                        -- nickname shown in place of user_id (1-32 characters); NULL = never set, surfaces show the id
  avatar              TEXT,                        -- avatar as a data URL (image/png|jpeg|webp, <= 131072 characters); NULL = never set, surfaces draw the letter placeholder
  created_at          TEXT NOT NULL
);`),
  new AddColumn("ALTER TABLE users ADD COLUMN display_name TEXT;"),
  new AddColumn("ALTER TABLE users ADD COLUMN avatar TEXT;"),
  new CreateTable(`
CREATE TABLE IF NOT EXISTS auth_sessions (
  token_hash TEXT PRIMARY KEY,               -- sha256(token) hex; the cookie stores only the raw token
  user_id    TEXT NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,                  -- 30-day sliding renewal, topped up in place when <29 days remain
  via        TEXT                            -- 'password'|'desktop'|'setup'|'cli'|'remote'; NULL = legacy (password)
);`),
  new AddColumn("ALTER TABLE auth_sessions ADD COLUMN via TEXT;"),
  new CreateIndex(
    `CREATE INDEX IF NOT EXISTS idx_auth_sessions_expires ON auth_sessions(expires_at);`,
  ),
  new CreateIndex(`CREATE INDEX IF NOT EXISTS idx_auth_sessions_user ON auth_sessions(user_id);`),
  new CreateTable(`
CREATE TABLE IF NOT EXISTS user_drafts (
  user_id    TEXT NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  draft_key  TEXT NOT NULL,                   -- <kind>:<id> (api/types.ts DRAFT_KINDS)
  session_id TEXT,                            -- the Session the key names (session / a2ui kinds); NULL otherwise
  project_id TEXT,                            -- the Project the key names (chat / parked / org / channel kinds); NULL otherwise
  value_json TEXT NOT NULL,                   -- the draft as the Web App wrote it
  updated_at TEXT NOT NULL,                   -- last write (ISO); the oldest go first when the user's bound is exceeded
  PRIMARY KEY (user_id, draft_key)
);`),
  new CreateIndex(`CREATE INDEX IF NOT EXISTS idx_user_drafts_session ON user_drafts(session_id);`),
  new CreateIndex(`CREATE INDEX IF NOT EXISTS idx_user_drafts_project ON user_drafts(project_id);`),
  new CreateTable(`
CREATE TABLE IF NOT EXISTS user_background_images (
  user_id    TEXT PRIMARY KEY REFERENCES users(user_id) ON DELETE CASCADE,
  image      TEXT NOT NULL,                   -- data URL (image/png|jpeg|webp, <= BACKGROUND_IMAGE_MAX_CHARS characters)
  image_id   TEXT NOT NULL,                   -- content hash; mirrored into ui_prefs.backgroundImageId so a browser fetches the image only when it changed
  updated_at TEXT NOT NULL
);`),
  // User data: the font files a user brought for the app's text; bounded per user (FONTS_MAX_BYTES).
  new CreateTable(`
CREATE TABLE IF NOT EXISTS user_fonts (
  user_id  TEXT NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  font_id  TEXT NOT NULL,                     -- content hash: the same file twice is one row, and a file's address never changes what it serves
  name     TEXT NOT NULL,                     -- the family as the file names it, else the file's own name
  format   TEXT NOT NULL,                     -- 'ttf' | 'otf' | 'woff2', by the file's first bytes
  weight   INTEGER NOT NULL,                  -- 1..1000 (OS/2 usWeightClass)
  italic   INTEGER NOT NULL,                  -- 0 | 1
  variable INTEGER NOT NULL,                  -- 0 | 1: one file with every weight (fvar)
  added_at TEXT NOT NULL,
  bytes    BLOB NOT NULL,                     -- the file as it came (<= FONT_MAX_BYTES); last, so a list never reads past it
  PRIMARY KEY (user_id, font_id)
);`),
];

@Component({
  contributes: {
    "DbModule.schemas": [{ id: "auth.schema" }],
  },
})
export class AuthSchema {
  @Bind("auth.schema") readonly schema: DbSchema = AUTH_SCHEMA;
}
