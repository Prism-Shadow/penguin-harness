import type { Migration } from "../migration.js";

export const queuedMessages: Migration = {
  name: "2026-12-22-queued-messages",
  // Additive: one new table, nothing existing touched. A predecessor build never reads it and
  // keeps its queues in memory as it did before, so a rollback survives it.
  swapSafe: true,
  up(db) {
    // Frozen copy of the DDL as of the queues' rows; do not re-derive from schema.ts.
    // IF NOT EXISTS because the declarative track may already have created it (RE-RUNNABLE in
    // index.ts).
    db.exec(`
      CREATE TABLE IF NOT EXISTS queued_messages ( -- user data: what a person sent and no run has recorded yet; the runtime's queues are the live copy, these rows are what a stopped server leaves of them
        seq        INTEGER PRIMARY KEY AUTOINCREMENT,
        id         TEXT NOT NULL UNIQUE, -- the recall handle, as task_state names it
        session_id TEXT NOT NULL REFERENCES sessions(session_id) ON DELETE CASCADE ON UPDATE CASCADE,
        sender     TEXT REFERENCES users(user_id) ON DELETE CASCADE, -- who sent it and takes it back; NULL when nobody signed in did
        recall     TEXT NOT NULL,        -- JSON RecallStore { text, images, audio?, files }: the message as the composer sent it; the files' bytes are in the Session scratchpad
        taken_at   TEXT,                 -- when a run was given it; NULL while it waits. The Trace says whether that run recorded it
        sent_at    TEXT NOT NULL         -- the timestamp of the message's own record, which the Trace keeps
      );
      CREATE INDEX IF NOT EXISTS idx_queued_messages_session ON queued_messages(session_id);
    `);
  },
  // LOSES the messages that wait in a queue or came back from a stopped server and were not
  // taken into a composer yet: nothing else holds them.
  down(db) {
    db.exec("DROP TABLE IF EXISTS queued_messages");
  },
};
