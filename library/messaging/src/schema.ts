/** Messaging channel bindings and conversation state tables contributed to `DbModule.schemas`. */
import { Bind, Component } from "@prismshadow/penguin-core/kernel";
import {
  AddColumn,
  CreateIndex,
  CreateTable,
  DropIndex,
  type DbSchema,
} from "@prismshadow/penguin-library-db";

export const MESSAGING_SCHEMA: DbSchema = [
  new CreateTable(`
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
);`),
  new AddColumn(
    "ALTER TABLE messaging_bindings ADD COLUMN line_per_message INTEGER NOT NULL DEFAULT 0;",
  ),
  new AddColumn(
    "ALTER TABLE messaging_bindings ADD COLUMN final_reply_only INTEGER NOT NULL DEFAULT 0;",
  ),
  new AddColumn(
    "ALTER TABLE messaging_bindings ADD COLUMN render_markdown INTEGER NOT NULL DEFAULT 1;",
  ),
  new AddColumn("ALTER TABLE messaging_bindings ADD COLUMN last_inbound_message_id TEXT;"),
  new CreateIndex(
    `CREATE INDEX IF NOT EXISTS idx_messaging_by_account ON messaging_bindings(channel, account_id);`,
  ),
  new DropIndex("DROP INDEX IF EXISTS idx_messaging_account;"),
  new CreateTable(`
CREATE TABLE IF NOT EXISTS messaging_conversations (
  channel    TEXT NOT NULL,
  account_id TEXT NOT NULL,
  chat_id    TEXT NOT NULL,
  state_json TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (channel, account_id, chat_id)
);`),
];

@Component({
  contributes: {
    "DbModule.schemas": [{ id: "messaging.schema" }],
  },
})
export class MessagingSchema {
  @Bind("messaging.schema") readonly schema: DbSchema = MESSAGING_SCHEMA;
}
