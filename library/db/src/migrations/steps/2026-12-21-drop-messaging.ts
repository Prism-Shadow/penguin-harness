import type { Migration } from "../migration.js";

export const dropMessaging: Migration = {
  name: "2026-12-21-drop-messaging",
  // CONTRACT: drops the legacy built-in IM messaging tables now that IM connectivity is
  // provided by the standalone World plugin. A pushed platform rolled back to an older
  // predecessor mid-process would still prepare its messaging statements against these
  // tables, so it is left pending on the swap path and applied by the runtime's own open;
  // until then the tables just sit there unused.
  swapSafe: false,
  up(db) {
    db.exec(`
      DROP INDEX IF EXISTS idx_messaging_account;
      DROP INDEX IF EXISTS idx_messaging_by_account;
      DROP TABLE IF EXISTS messaging_bindings;
      DROP TABLE IF EXISTS messaging_conversations;
    `);
  },
  // Recreates the two tables and their lookup index exactly as they stood before removal —
  // EMPTY. LOSES every stored messaging binding (credentials, enabled intent, delivery flags,
  // last-chat memory, inbound watermark) and every per-(bot, chat) conversation state row.
  down(db) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS messaging_bindings (
        session_id       TEXT NOT NULL,
        channel          TEXT NOT NULL,
        account_id       TEXT NOT NULL,
        config_json      TEXT NOT NULL,
        enabled          INTEGER NOT NULL DEFAULT 0,
        line_per_message INTEGER NOT NULL DEFAULT 0,
        final_reply_only INTEGER NOT NULL DEFAULT 0,
        render_markdown  INTEGER NOT NULL DEFAULT 1,
        last_chat_id     TEXT,
        last_chat_is_direct INTEGER NOT NULL DEFAULT 1,
        last_inbound_message_id TEXT,
        created_at       TEXT NOT NULL,
        updated_at       TEXT NOT NULL,
        PRIMARY KEY (session_id, channel)
      );
      CREATE INDEX IF NOT EXISTS idx_messaging_by_account ON messaging_bindings(channel, account_id);
      CREATE TABLE IF NOT EXISTS messaging_conversations (
        channel    TEXT NOT NULL,
        account_id TEXT NOT NULL,
        chat_id    TEXT NOT NULL,
        state_json TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (channel, account_id, chat_id)
      );
    `);
  },
};
