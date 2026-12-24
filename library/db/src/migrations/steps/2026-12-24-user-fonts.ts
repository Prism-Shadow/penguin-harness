import type { Migration } from "../migration.js";

export const userFonts: Migration = {
  name: "2026-12-24-user-fonts",
  // Additive: one new table, nothing existing touched. A predecessor build never reads it; its
  // Web App shows the theme's own fonts, so a rollback survives it.
  swapSafe: true,
  up(db) {
    // Frozen copy of the DDL as of the fonts' files; do not re-derive from schema.ts.
    // IF NOT EXISTS because the declarative track may already have created it (RE-RUNNABLE in
    // index.ts).
    db.exec(`
      CREATE TABLE IF NOT EXISTS user_fonts ( -- user data: the font files a user brought for the app's text; bounded per user (FONTS_MAX_BYTES)
        user_id  TEXT NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
        font_id  TEXT NOT NULL,
        name     TEXT NOT NULL,
        format   TEXT NOT NULL,
        weight   INTEGER NOT NULL,
        italic   INTEGER NOT NULL,
        variable INTEGER NOT NULL,
        added_at TEXT NOT NULL,
        bytes    BLOB NOT NULL,
        PRIMARY KEY (user_id, font_id)
      );
    `);
  },
  // LOSES the font files the accounts hold: nothing else keeps them.
  down(db) {
    db.exec("DROP TABLE IF EXISTS user_fonts");
  },
};
