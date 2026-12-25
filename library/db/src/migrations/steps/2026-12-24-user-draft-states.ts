import type { Migration } from "../migration.js";

export const userDraftStates: Migration = {
  name: "2026-12-24-user-draft-states",
  // Additive: two new tables, nothing existing touched. A predecessor build never reads them: it
  // finds every draft in user_drafts, the parked ones as the list it knows (account-drafts.ts).
  swapSafe: true,
  up(db) {
    // Frozen copy of the DDL as of the drafts' states; do not re-derive from schema.ts.
    // IF NOT EXISTS because the declarative track may already have created it (RE-RUNNABLE in
    // index.ts).
    db.exec(`
      CREATE TABLE IF NOT EXISTS user_parked_drafts ( -- the draft conversations of the sidebar, one row each; user_drafts holds a copy of them as the list an earlier build reads
        user_id    TEXT NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
        draft_key  TEXT NOT NULL,                   -- parked:<projectId>:<draftId>
        session_id TEXT,                            -- always NULL: the columns are those of user_drafts
        project_id TEXT NOT NULL,
        value_json TEXT NOT NULL,                   -- { savedAt, draft } as the Web App wrote it
        updated_at TEXT NOT NULL,                   -- last write (ISO); counts towards the user's bound
        PRIMARY KEY (user_id, draft_key)
      );
      CREATE TABLE IF NOT EXISTS user_draft_states ( -- which state each draft is in, so that a save replaces only what its page has seen; apart from user_drafts, whose rows an earlier build writes whole
        user_id    TEXT NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
        draft_key  TEXT NOT NULL,
        chain      TEXT NOT NULL,                   -- a random name for a row of states of which each was written by one who knew the one before
        number     INTEGER NOT NULL,                -- counts the states of the chain
        mark       TEXT NOT NULL,                   -- a digest of the stored value, '' for an emptied draft: another build has written since when it does not fit
        words      TEXT NOT NULL,                   -- a digest of the last words it had
        over       TEXT,                            -- the chain whose words were written over by a page that did not know them
        tries_json TEXT NOT NULL,                   -- { browser: { name, number, messages } }: its last save that was taken, and the messages it sent
        updated_at TEXT NOT NULL,
        PRIMARY KEY (user_id, draft_key)
      );
    `);
  },
  // Loses no words: user_drafts has them all. Which device had seen what is forgotten.
  down(db) {
    db.exec("DROP TABLE IF EXISTS user_draft_states; DROP TABLE IF EXISTS user_parked_drafts;");
  },
};
